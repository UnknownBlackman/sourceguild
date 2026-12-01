import { createHmac } from 'crypto';
import { GitHubService } from './github.service';

describe('GitHubService', () => {
  describe('parsePrUrl', () => {
    it.each([
      ['https://github.com/Acme/Vault/pull/42', { owner: 'acme', repo: 'vault', number: 42 }],
      ['https://github.com/acme/vault/pull/42/files', { owner: 'acme', repo: 'vault', number: 42 }],
      ['https://www.github.com/acme/my.repo-x/pull/7?diff=split#r1', { owner: 'acme', repo: 'my.repo-x', number: 7 }],
      ['  https://github.com/acme/vault/pull/42  ', { owner: 'acme', repo: 'vault', number: 42 }],
    ])('parses %s', (url, expected) => {
      expect(GitHubService.parsePrUrl(url)).toEqual(expected);
    });

    it.each([
      'https://github.com/acme/vault/issues/42',
      'https://github.com/acme/vault/pull/abc',
      'https://evil.com/acme/vault/pull/42',
      'https://github.com.evil.com/acme/vault/pull/42',
      'https://github.com/acme/vault/pull/42evil',
      '',
      null,
    ])('rejects %s', (url) => {
      expect(GitHubService.parsePrUrl(url as any)).toBeNull();
    });
  });

  describe('verifyWebhookSignature', () => {
    const secret = 'shh';
    const service = new GitHubService({ get: (k: string) => (k === 'GITHUB_WEBHOOK_SECRET' ? secret : undefined) } as any);
    const body = Buffer.from('{"action":"closed"}');
    const sign = (b: Buffer, s = secret) => 'sha256=' + createHmac('sha256', s).update(b).digest('hex');

    it('accepts a correct signature', () => {
      expect(service.verifyWebhookSignature(body, sign(body))).toBe(true);
    });

    it('rejects tampered bodies, wrong secrets and missing headers', () => {
      expect(service.verifyWebhookSignature(Buffer.from('{"action":"opened"}'), sign(body))).toBe(false);
      expect(service.verifyWebhookSignature(body, sign(body, 'other'))).toBe(false);
      expect(service.verifyWebhookSignature(body, undefined)).toBe(false);
      expect(service.verifyWebhookSignature(undefined, sign(body))).toBe(false);
      expect(service.verifyWebhookSignature(body, 'sha1=abc')).toBe(false);
    });

    it('rejects everything when no secret is configured', () => {
      const open = new GitHubService({ get: () => undefined } as any);
      expect(open.verifyWebhookSignature(body, sign(body))).toBe(false);
    });
  });

  it('only admin/maintain/write can merge', () => {
    expect(['admin', 'maintain', 'write'].every(GitHubService.canMerge)).toBe(true);
    expect(['triage', 'read', 'none'].some(GitHubService.canMerge)).toBe(false);
  });
});
