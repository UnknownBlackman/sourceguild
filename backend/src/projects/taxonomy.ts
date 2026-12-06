/** Parsing for Electric Capital's crypto ecosystems taxonomy export (used by prisma/seed-projects.ts). */

export interface OwnerCandidate {
  owner: string;
  repos: Set<string>; // lowercase "owner/name"
  ecosystems: Set<string>;
}

/** Groups `open-dev-data export` JSONL lines by GitHub owner, optionally keeping only some ecosystems. */
export function groupByOwner(lines: string[], ecosystems: Set<string> | null): Map<string, OwnerCandidate> {
  const owners = new Map<string, OwnerCandidate>();
  for (const line of lines) {
    if (!line.trim()) continue;
    let row: { eco_name?: string; repo_url?: string };
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    const eco = row.eco_name?.trim();
    if (!eco || (ecosystems && !ecosystems.has(eco.toLowerCase()))) continue;
    const m = row.repo_url?.match(/^https?:\/\/github\.com\/([A-Za-z0-9-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
    if (!m) continue;
    const owner = m[1].toLowerCase();
    const entry = owners.get(owner) ?? { owner, repos: new Set<string>(), ecosystems: new Set<string>() };
    entry.repos.add(`${owner}/${m[2].toLowerCase()}`);
    entry.ecosystems.add(eco.toLowerCase());
    owners.set(owner, entry);
  }
  return owners;
}
