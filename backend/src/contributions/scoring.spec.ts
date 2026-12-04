import { ContributionKind } from '@prisma/client';
import type { MergedPr } from '../github/github.service';
import { changedLines, classify, score, sizeFactor, verify } from './scoring';

const AUTHOR = 1;
const MAINTAINER = 2;

function pr(over: Partial<MergedPr> = {}): MergedPr {
  return {
    githubPrId: 100,
    number: 7,
    url: 'https://github.com/acme/vault/pull/7',
    title: 'Fix rounding',
    mergedAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
    additions: 30,
    deletions: 5,
    baseRef: 'main',
    mergeCommitSha: 'abc',
    authorId: AUTHOR,
    authorLogin: 'alice',
    authorIsBot: false,
    mergedById: MAINTAINER,
    ...over,
  };
}

const ctx = { defaultBranch: 'main', soloMaintainer: false };

describe('classify', () => {
  it('detects docs-only, tests-only and code PRs', () => {
    expect(classify([{ path: 'docs/guide.md', additions: 5, deletions: 0 }, { path: 'README.md', additions: 1, deletions: 0 }])).toBe(
      ContributionKind.DOCS,
    );
    expect(classify([{ path: 'test/Vault.t.sol', additions: 40, deletions: 0 }])).toBe(ContributionKind.TESTS);
    expect(classify([{ path: 'src/__tests__/a.test.ts', additions: 4, deletions: 0 }, { path: 'CHANGELOG.md', additions: 1, deletions: 0 }])).toBe(
      ContributionKind.TESTS,
    );
    expect(classify([{ path: 'src/Vault.sol', additions: 4, deletions: 0 }, { path: 'test/Vault.t.sol', additions: 9, deletions: 0 }])).toBe(
      ContributionKind.CODE,
    );
  });

  it('treats unknown file lists as code and ignores lockfiles', () => {
    expect(classify(undefined)).toBe(ContributionKind.CODE);
    expect(classify([{ path: 'docs/a.md', additions: 20, deletions: 0 }, { path: 'package-lock.json', additions: 900, deletions: 0 }])).toBe(
      ContributionKind.DOCS,
    );
  });
});

describe('changedLines', () => {
  it('excludes lockfiles and build output when files are known', () => {
    const files = [
      { path: 'src/a.ts', additions: 10, deletions: 2 },
      { path: 'pnpm-lock.yaml', additions: 4000, deletions: 3000 },
      { path: 'dist/a.js', additions: 500, deletions: 0 },
    ];
    expect(changedLines({ additions: 7512, deletions: 3002 }, files)).toBe(12);
    expect(changedLines({ additions: 3, deletions: 1 })).toBe(4);
  });
});

describe('verify', () => {
  it('accepts a normal maintainer-merged PR', () => {
    expect(verify(pr(), ctx)).toEqual({ ok: true });
  });

  it.each([
    ['not merged into the default branch', pr({ baseRef: 'dev' }), ctx],
    ['bot author', pr({ authorIsBot: true }), ctx],
    ['unknown author', pr({ authorId: null }), ctx],
    ['self-merged', pr({ mergedById: AUTHOR }), ctx],
    ['too small', pr({ additions: 1, deletions: 0 }), ctx],
    ['trivial docs change', pr({ additions: 1, deletions: 1 }), { ...ctx, files: [{ path: 'README.md', additions: 1, deletions: 1 }] }],
    ['too small', pr(), { ...ctx, files: [{ path: 'yarn.lock', additions: 30, deletions: 5 }] }],
  ])('rejects: %s', (reason, p, c) => {
    expect(verify(p, c)).toEqual({ ok: false, reason });
  });

  it('allows self-merges on solo-maintainer projects', () => {
    expect(verify(pr({ mergedById: AUTHOR }), { ...ctx, soloMaintainer: true })).toEqual({ ok: true });
  });
});

describe('score', () => {
  it('scales by size on a log curve, clamped to 0.5–2', () => {
    expect(sizeFactor(1)).toBe(0.5);
    expect(sizeFactor(10)).toBeCloseTo(1);
    expect(sizeFactor(100)).toBeCloseTo(1.5);
    expect(sizeFactor(1_000_000)).toBe(2);
  });

  it('applies the kind base and project tier weight', () => {
    expect(score(ContributionKind.CODE, 2, 10)).toBe(20);
    expect(score(ContributionKind.CODE, 1, 10)).toBe(30);
    expect(score(ContributionKind.DOCS, 3, 10)).toBe(7);
    expect(score(ContributionKind.TESTS, 2, 100)).toBe(23);
    expect(score(ContributionKind.CODE, 2, 100_000)).toBe(40);
  });
});
