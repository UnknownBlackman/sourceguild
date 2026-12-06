import { GitHubRateLimitError, GitHubService } from './github.service';

const SERVER = 'server-token';

function service() {
  return new GitHubService({ get: (k: string) => (k === 'GITHUB_TOKEN' ? SERVER : undefined) } as any);
}

function respond(status: number, headers: Record<string, string>, body: unknown = {}) {
  global.fetch = jest.fn().mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }),
  ) as any;
}

const inSeconds = (s: number) => String(Math.floor(Date.now() / 1000) + s);

describe('GitHubService rate limits', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('keeps going while the shared token has budget', async () => {
    const gh = service();
    respond(200, { 'x-ratelimit-remaining': '4000', 'x-ratelimit-reset': inSeconds(3000) }, []);
    await gh.prFiles('a/b', 1, SERVER);
    expect(gh.serverTokenPausedUntil).toBeNull();
  });

  it('pauses workers when the shared token runs low, keeping a reserve for people', async () => {
    const gh = service();
    respond(200, { 'x-ratelimit-remaining': String(GitHubService.RESERVE - 1), 'x-ratelimit-reset': inSeconds(900) }, []);
    await gh.prFiles('a/b', 1, SERVER); // the request itself still succeeds
    const until = gh.serverTokenPausedUntil!;
    expect(until).toBeInstanceOf(Date);
    expect(until.getTime()).toBeGreaterThan(Date.now() + 800_000);
  });

  it('throws GitHubRateLimitError on a primary rate limit', async () => {
    const gh = service();
    respond(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': inSeconds(600) }, { message: 'API rate limit exceeded' });
    const err = await gh.prFiles('a/b', 1, SERVER).catch((e) => e);
    expect(err).toBeInstanceOf(GitHubRateLimitError);
    expect(err.resetAt.getTime()).toBeGreaterThan(Date.now() + 500_000);
    expect(gh.serverTokenPausedUntil).not.toBeNull();
  });

  it('honours Retry-After on secondary limits', async () => {
    const gh = service();
    respond(403, { 'retry-after': '120' }, { message: 'You have exceeded a secondary rate limit' });
    const err = await gh.prFiles('a/b', 1, SERVER).catch((e) => e);
    expect(err).toBeInstanceOf(GitHubRateLimitError);
    expect(err.resetAt.getTime() - Date.now()).toBeGreaterThan(100_000);
    expect(err.resetAt.getTime() - Date.now()).toBeLessThan(130_000);
  });

  it('treats GraphQL RATE_LIMITED errors as rate limits', async () => {
    const gh = service();
    respond(200, { 'x-ratelimit-reset': inSeconds(300) }, { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] });
    await expect(gh.getRepo('a/b', SERVER)).rejects.toBeInstanceOf(GitHubRateLimitError);
  });

  it("doesn't pause workers for an App installation token's limits", async () => {
    const gh = service();
    respond(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': inSeconds(600) }, { message: 'API rate limit exceeded' });
    await expect(gh.prFiles('a/b', 1, 'installation-token')).rejects.toBeInstanceOf(GitHubRateLimitError);
    expect(gh.serverTokenPausedUntil).toBeNull();
  });

  it('still reports ordinary errors as before', async () => {
    const gh = service();
    respond(404, { 'x-ratelimit-remaining': '4000' }, { message: 'Not Found' });
    const err = await gh.prFiles('a/b', 1, SERVER).catch((e) => e);
    expect(err).not.toBeInstanceOf(GitHubRateLimitError);
    expect(err.githubStatus).toBe(404);
  });
});
