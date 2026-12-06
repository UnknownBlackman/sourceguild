import { ContributionKind } from '@prisma/client';
import type { MergedPr, PrFile } from '../github/github.service';

/** Verification and XP rules for merged PRs. Pure functions; tuned here. */
export const SCORING = {
  BASE_XP: { CODE: 20, DOCS: 10, TESTS: 15 } as Record<ContributionKind, number>,
  /** Project tier → XP weight. */
  TIER_WEIGHT: { 1: 1.5, 2: 1.0, 3: 0.7 } as Record<number, number>,
  /** At most this many PRs per user, per repo, per UTC day earn XP. */
  DAILY_CAP_PER_REPO: 5,
  /** Below this many changed lines (excluding lockfiles and generated files), a PR doesn't count. */
  MIN_CHANGED_LINES: 2,
  /** Docs-only PRs must change at least this many lines, which filters out typo farming. */
  MIN_DOCS_LINES: 10,
};

const DOCS = /(^|\/)(docs?|documentation)\/|\.(md|mdx|rst|txt|adoc)$|(^|\/)(README|CHANGELOG|CONTRIBUTING|LICENSE)[^/]*$/i;
const TESTS =
  /(^|\/)(tests?|__tests__|spec|specs)\/|\.(test|spec)\.[a-z0-9]+$|_test\.(go|py|rs)$|(^|\/)test_[^/]+\.py$|\.t\.sol$/i;
const IGNORED =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|go\.sum|poetry\.lock|Gemfile\.lock|composer\.lock|foundry\.lock)$|\.min\.(js|css)$|(^|\/)(dist|build|vendor|node_modules)\//i;

export interface Verdict {
  ok: boolean;
  reason?: string;
}

/** Lines changed, excluding lockfiles and generated/vendored files when the file list is known. */
export function changedLines(pr: Pick<MergedPr, 'additions' | 'deletions'>, files?: PrFile[]): number {
  if (!files?.length) return pr.additions + pr.deletions;
  return files.filter((f) => !IGNORED.test(f.path)).reduce((n, f) => n + f.additions + f.deletions, 0);
}

export function classify(files?: PrFile[]): ContributionKind {
  const relevant = (files ?? []).filter((f) => !IGNORED.test(f.path));
  if (!relevant.length) return ContributionKind.CODE;
  if (relevant.every((f) => DOCS.test(f.path))) return ContributionKind.DOCS;
  if (relevant.every((f) => TESTS.test(f.path) || DOCS.test(f.path))) return ContributionKind.TESTS;
  return ContributionKind.CODE;
}

/** Rules that don't need the database. */
export function verify(
  pr: MergedPr,
  ctx: { defaultBranch: string | null; soloMaintainer: boolean; files?: PrFile[] },
): Verdict {
  if (ctx.defaultBranch && pr.baseRef !== ctx.defaultBranch) return { ok: false, reason: 'not merged into the default branch' };
  if (pr.authorIsBot) return { ok: false, reason: 'bot author' };
  if (!pr.authorId) return { ok: false, reason: 'unknown author' };
  if (!ctx.soloMaintainer && pr.mergedById === pr.authorId) return { ok: false, reason: 'self-merged' };

  const lines = changedLines(pr, ctx.files);
  if (lines < SCORING.MIN_CHANGED_LINES) return { ok: false, reason: 'too small' };
  if (classify(ctx.files) === ContributionKind.DOCS && lines < SCORING.MIN_DOCS_LINES) {
    return { ok: false, reason: 'trivial docs change' };
  }
  return { ok: true };
}

/** Log-scaled: 10 lines → 1.0, 100 → 1.5, 1000+ → 2.0; tiny PRs → 0.5. */
export function sizeFactor(lines: number): number {
  return Math.min(2, Math.max(0.5, 0.5 + 0.5 * Math.log10(Math.max(lines, 1))));
}

export function score(kind: ContributionKind, projectTier: number, lines: number): number {
  const weight = SCORING.TIER_WEIGHT[projectTier] ?? 1;
  return Math.max(1, Math.round(SCORING.BASE_XP[kind] * weight * sizeFactor(lines)));
}
