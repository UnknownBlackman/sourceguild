import { GitHubService, GitHubOwnerInfo, GitHubRepoInfo } from '../github/github.service';
import { defaultTracked, upsertProject } from './project-upsert';
import { groupByOwner } from './taxonomy';

const now = Date.now();

function ghRepo(over: Partial<GitHubRepoInfo> = {}): GitHubRepoInfo {
  return {
    githubId: 1,
    name: 'vault',
    fullName: 'Acme/vault',
    description: null,
    url: 'https://github.com/Acme/vault',
    language: 'Solidity',
    stars: 10,
    forks: 1,
    isArchived: false,
    isFork: false,
    pushedAt: new Date(now - 30 * 24 * 3_600_000),
    defaultBranch: 'main',
    ...over,
  };
}

const owner: GitHubOwnerInfo = {
  login: 'Acme',
  type: 'Organization',
  name: 'Acme Labs',
  description: 'DeFi tools',
  website: 'https://acme.xyz',
  avatarUrl: 'https://avatars/acme',
  repos: [],
};

function prismaMock(existingOrg: any = null, existingRepos: Record<number, string> = {}) {
  return {
    organization: {
      findUnique: jest.fn().mockResolvedValue(existingOrg),
      create: jest.fn(({ data }) => Promise.resolve({ id: 'org-1', ...data })),
      update: jest.fn(({ data }) => Promise.resolve({ ...existingOrg, ...data })),
    },
    repository: {
      findUnique: jest.fn(({ where }) => Promise.resolve(existingRepos[where.githubId] ? { id: existingRepos[where.githubId] } : null)),
      create: jest.fn(),
      update: jest.fn(),
    },
  } as any;
}

describe('GitHubService.parseRepoTarget', () => {
  it.each([
    ['https://github.com/foundry-rs', { owner: 'foundry-rs', repo: undefined }],
    ['https://github.com/OpenZeppelin/openzeppelin-contracts/', { owner: 'OpenZeppelin', repo: 'openzeppelin-contracts' }],
    ['github.com/uniswap/v4-core/tree/main', { owner: 'uniswap', repo: 'v4-core' }],
    ['ethereum/go-ethereum.git', { owner: 'ethereum', repo: 'go-ethereum' }],
    ['ethereum', { owner: 'ethereum', repo: undefined }],
  ])('parses %s', (input, expected) => {
    expect(GitHubService.parseRepoTarget(input)).toEqual(expected);
  });

  it.each(['', 'https://gitlab.com/a/b', 'not a repo', 'a/b/c d'])('rejects %p', (input) => {
    expect(GitHubService.parseRepoTarget(input)).toBeNull();
  });
});

describe('defaultTracked', () => {
  it('tracks active, non-fork, non-archived repos', () => {
    expect(defaultTracked(ghRepo(), now)).toBe(true);
    expect(defaultTracked(ghRepo({ isFork: true }), now)).toBe(false);
    expect(defaultTracked(ghRepo({ isArchived: true }), now)).toBe(false);
    expect(defaultTracked(ghRepo({ pushedAt: new Date(now - 400 * 24 * 3_600_000) }), now)).toBe(false);
    expect(defaultTracked(ghRepo({ pushedAt: null }), now)).toBe(false);
  });
});

describe('upsertProject', () => {
  it('creates new projects unlisted, with normalised tags', async () => {
    const prisma = prismaMock();
    const r = await upsertProject(prisma, owner, [ghRepo(), ghRepo({ githubId: 2, name: 'old', fullName: 'Acme/old', isArchived: true })], {
      tier: 1,
      ecosystems: ['Ethereum', ' DeFi ', 'ethereum'],
    });
    expect(r).toMatchObject({ created: 2, isNew: true });
    expect(prisma.organization.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ name: 'Acme Labs', slug: 'acme', listed: false, tier: 1, ecosystems: ['ethereum', 'defi'] }),
    });
    expect(prisma.repository.create.mock.calls.map((c: any) => [c[0].data.fullName, c[0].data.tracked])).toEqual([
      ['Acme/vault', true],
      ['Acme/old', false],
    ]);
  });

  it('keeps admin choices on existing projects and repos, and merges ecosystems', async () => {
    const prisma = prismaMock({ id: 'org-1', slug: 'acme', listed: true, tier: 1, ecosystems: ['ethereum'], chains: [] }, { 1: 'repo-1' });
    const r = await upsertProject(prisma, owner, [ghRepo({ stars: 99 })], { ecosystems: ['base'], tier: 3 });
    expect(r).toMatchObject({ created: 0, isNew: false });
    const orgData = prisma.organization.update.mock.calls[0][0].data;
    expect(orgData).toMatchObject({ ecosystems: ['ethereum', 'base'] });
    expect(orgData).not.toHaveProperty('listed');
    expect(orgData).not.toHaveProperty('tier');
    const repoData = prisma.repository.update.mock.calls[0][0].data;
    expect(repoData).toMatchObject({ stars: 99 });
    expect(repoData).not.toHaveProperty('tracked');
  });

  it('tracks only the given repos when trackOnly is set', async () => {
    const prisma = prismaMock();
    await upsertProject(prisma, owner, [ghRepo(), ghRepo({ githubId: 2, fullName: 'Acme/b' })], { trackOnly: new Set([2]) });
    expect(prisma.repository.create.mock.calls.map((c: any) => c[0].data.tracked)).toEqual([false, true]);
  });
});

describe('groupByOwner (taxonomy export)', () => {
  const lines = [
    '{"eco_name":"Ethereum","branch":[],"repo_url":"https://github.com/ethereum/go-ethereum","tags":[]}',
    '{"eco_name":"Ethereum","branch":["L2"],"repo_url":"https://github.com/Ethereum/solidity","tags":[]}',
    '{"eco_name":"Base","branch":[],"repo_url":"https://github.com/ethereum/go-ethereum","tags":[]}',
    '{"eco_name":"Solana","branch":[],"repo_url":"https://github.com/solana-labs/solana","tags":[]}',
    '{"eco_name":"Ethereum","repo_url":"https://gitlab.com/x/y"}',
    'not json',
    '',
  ];

  it('groups repos and ecosystems by lowercase owner', () => {
    const owners = groupByOwner(lines, null);
    expect([...owners.keys()].sort()).toEqual(['ethereum', 'solana-labs']);
    const eth = owners.get('ethereum')!;
    expect([...eth.repos].sort()).toEqual(['ethereum/go-ethereum', 'ethereum/solidity']);
    expect([...eth.ecosystems].sort()).toEqual(['base', 'ethereum']);
  });

  it('filters by ecosystem', () => {
    const owners = groupByOwner(lines, new Set(['solana']));
    expect([...owners.keys()]).toEqual(['solana-labs']);
  });
});
