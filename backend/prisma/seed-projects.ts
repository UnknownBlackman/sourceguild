/**
 * Seeds the admin import queue from Electric Capital's open-source crypto ecosystems taxonomy
 * (https://github.com/electric-capital/crypto-ecosystems).
 *
 * 1. Export the taxonomy (one JSON object per line):
 *      uvx open-dev-data export -e Ethereum ethereum.jsonl
 *    or everything:  uvx open-dev-data export all.jsonl
 * 2. Run (needs DATABASE_URL and GITHUB_TOKEN):
 *      npx ts-node prisma/seed-projects.ts --file ethereum.jsonl --limit 200 --min-stars 200 --dry-run
 *
 * Projects are grouped by GitHub owner, ranked by how many repos the taxonomy lists for them,
 * checked against GitHub (stars, recent pushes) and written UNLISTED. An admin reviews and
 * lists them in Admin → Projects → Import queue. Only repos the taxonomy lists start tracked.
 *
 * Options:
 *   --file <path>          taxonomy export (.jsonl)                         (required)
 *   --ecosystems a,b       only these top-level ecosystems (eco_name)       (default: all in file)
 *   --limit <n>            owners to check on GitHub                        (default: 200)
 *   --min-stars <n>        total stars across the owner's tracked repos     (default: 100)
 *   --active-days <n>      a tracked repo must have been pushed within      (default: 365)
 *   --tier <1|2|3>         tier for new projects                            (default: 2)
 *   --dry-run              print what would be imported; write nothing
 */
import { createReadStream } from 'fs';
import { createInterface } from 'readline';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { GitHubService } from '../src/github/github.service';
import { upsertProject } from '../src/projects/project-upsert';
import { groupByOwner } from '../src/projects/taxonomy';

interface Args {
  file: string;
  ecosystems: Set<string> | null;
  limit: number;
  minStars: number;
  activeDays: number;
  tier: number;
  dryRun: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const file = get('file');
  if (!file) throw new Error('--file <taxonomy export .jsonl> is required');
  const eco = get('ecosystems');
  return {
    file,
    ecosystems: eco ? new Set(eco.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)) : null,
    limit: Number(get('limit') ?? 200),
    minStars: Number(get('min-stars') ?? 100),
    activeDays: Number(get('active-days') ?? 365),
    tier: Number(get('tier') ?? 2),
    dryRun: argv.includes('--dry-run'),
  };
}

async function readLines(path: string): Promise<string[]> {
  const lines: string[] = [];
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) lines.push(line);
  return lines;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const github = new GitHubService(new ConfigService());
  const token = await github.readToken();
  const prisma = new PrismaClient();

  try {
    const owners = groupByOwner(await readLines(args.file), args.ecosystems);
    const known = new Set(
      (await prisma.organization.findMany({ select: { slug: true } })).map((o) => o.slug.toLowerCase()),
    );
    const candidates = [...owners.values()]
      .filter((o) => !known.has(o.owner))
      .sort((a, b) => b.repos.size - a.repos.size)
      .slice(0, args.limit);
    console.log(`${owners.size} owners in the export; checking ${candidates.length} new ones on GitHub…`);

    const activeSince = Date.now() - args.activeDays * 24 * 3_600_000;
    let imported = 0;
    for (const [i, c] of candidates.entries()) {
      try {
        const owner = await github.getOwner(c.owner, token);
        if (!owner) {
          console.log(`  skip ${c.owner}: not found`);
          continue;
        }
        const listed = owner.repos.filter((r) => c.repos.has(r.fullName.toLowerCase()) && !r.isArchived);
        const active = listed.filter((r) => r.pushedAt && r.pushedAt.getTime() >= activeSince);
        const stars = active.reduce((n, r) => n + r.stars, 0);
        if (!active.length || stars < args.minStars) {
          console.log(`  skip ${c.owner}: ${active.length} active repos, ${stars} stars`);
          continue;
        }

        const summary = `${owner.login} — ${active.length} repos, ${stars}★, ${[...c.ecosystems].join(', ')}`;
        if (args.dryRun) {
          console.log(`  would import ${summary}`);
        } else {
          await upsertProject(prisma, owner, owner.repos, {
            tier: args.tier,
            ecosystems: [...c.ecosystems],
            trackOnly: new Set(active.map((r) => r.githubId)),
          });
          console.log(`  [${i + 1}/${candidates.length}] queued ${summary}`);
        }
        imported++;
      } catch (e: any) {
        console.log(`  error ${c.owner}: ${e?.message}`);
        if (/rate limit/i.test(e?.message ?? '')) await sleep(60_000);
      }
      await sleep(250); // stay well inside GitHub's secondary rate limits
    }
    console.log(
      `${args.dryRun ? 'Would queue' : 'Queued'} ${imported} projects (unlisted). Review them in Admin → Projects → Import queue.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e?.message ?? e);
    process.exit(1);
  });
}
