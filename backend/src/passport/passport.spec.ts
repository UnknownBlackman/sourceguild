import { badgeSvg } from './badge-svg';
import { PassportService } from './passport.service';

describe('badgeSvg', () => {
  it('renders label and message, sized to the text', () => {
    const svg = badgeSvg('sourceguild', 'Tier II · 1,240 XP');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="\d+" height="20"/);
    expect(svg).toContain('>sourceguild</text>');
    expect(svg).toContain('>Tier II · 1,240 XP</text>');
    const short = Number(badgeSvg('a', 'b').match(/width="(\d+)"/)![1]);
    const long = Number(svg.match(/width="(\d+)"/)![1]);
    expect(long).toBeGreaterThan(short);
  });

  it('escapes text', () => {
    const svg = badgeSvg('<x>', 'a & "b"');
    expect(svg).toContain('&lt;x&gt;');
    expect(svg).toContain('a &amp; &quot;b&quot;');
    expect(svg).not.toContain('<x>');
  });
});

describe('PassportService', () => {
  function setup(user: any = { id: 'u1' }, rep: any = { points: 1240, level: 5 }) {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue(user), findFirst: jest.fn().mockResolvedValue(user) },
      reputation: { findUnique: jest.fn().mockResolvedValue(rep), count: jest.fn().mockResolvedValue(2) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const guildPass: any = { passOfUser: jest.fn().mockResolvedValue(null) };
    return { service: new PassportService(prisma, guildPass), prisma };
  }

  it('looks up wallet addresses exactly, lowercased', async () => {
    const { service, prisma } = setup();
    await service.findUser('0xABCDEF0123456789abcdef0123456789ABCDEF01');
    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { walletAddress: '0xabcdef0123456789abcdef0123456789abcdef01' } }),
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('looks up GitHub logins case-insensitively and rejects invalid handles', async () => {
    const { service, prisma } = setup();
    await service.findUser('Alice-Dev');
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { githubLogin: { equals: 'Alice-Dev', mode: 'insensitive' } } }),
    );
    expect(await service.findUser('../etc/passwd')).toBeNull();
    expect(await service.findUser('a'.repeat(40))).toBeNull();
  });

  it('builds the passport with rank, tier and next level', async () => {
    const { service } = setup();
    const p = await service.get('alice');
    expect(p).toMatchObject({ xp: 1240, level: 5, rank: 3, tier: { tier: 2 }, levelFloor: 1000, nextLevelAt: 1500 });
  });

  it('has no rank without XP', async () => {
    const { service } = setup({ id: 'u1' }, null);
    expect(await service.get('alice')).toMatchObject({ xp: 0, level: 1, rank: null, tier: { tier: 1 } });
  });

  it('serves a muted badge for unknown users', async () => {
    const { service } = setup(null);
    expect(await service.badge('nobody')).toContain('not found');
    const known = setup();
    expect(await known.service.badge('alice')).toContain('Tier II · 1,240 XP');
  });
});
