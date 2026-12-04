import { BadRequestException } from '@nestjs/common';
import { SETTINGS, SettingsService } from './settings.service';

function setup(rows: Record<string, unknown> = {}) {
  const store = new Map<string, any>(
    Object.entries(rows).map(([key, value]) => [key, { key, value, updatedAt: new Date(), updatedById: 'a' }]),
  );
  const prisma: any = {
    platformSetting: {
      findUnique: jest.fn(({ where }) => Promise.resolve(store.get(where.key) ?? null)),
      findMany: jest.fn(() => Promise.resolve([...store.values()])),
      upsert: jest.fn(({ where, create }) => {
        store.set(where.key, { ...create, updatedAt: new Date() });
        return Promise.resolve(store.get(where.key));
      }),
      deleteMany: jest.fn(({ where }) => {
        store.delete(where.key);
        return Promise.resolve({ count: 1 });
      }),
    },
  };
  return { service: new SettingsService(prisma), prisma };
}

describe('SettingsService', () => {
  it('returns defaults when nothing is stored', async () => {
    const { service } = setup();
    expect(await service.get('proofs.batchIntervalHours')).toBe(168);
    expect(await service.get('xp.historyYears')).toBe(2);
  });

  it('returns a stored override', async () => {
    const { service } = setup({ 'proofs.batchIntervalHours': 72 });
    expect(await service.get('proofs.batchIntervalHours')).toBe(72);
  });

  it('falls back to the default when a stored value is out of range', async () => {
    const { service } = setup({ 'proofs.batchIntervalHours': 1, 'pass.syncIntervalHours': 'x' });
    expect(await service.get('proofs.batchIntervalHours')).toBe(168);
    expect(await service.get('pass.syncIntervalHours')).toBe(24);
  });

  it('enforces the minimum proof batch interval of 24h', async () => {
    const { service } = setup();
    await expect(service.set('proofs.batchIntervalHours', 6, 'admin')).rejects.toThrow(BadRequestException);
    await expect(service.set('proofs.batchIntervalHours', 24.5, 'admin')).rejects.toThrow(BadRequestException);
    await expect(service.set('proofs.batchIntervalHours', '48', 'admin')).rejects.toThrow(BadRequestException);
  });

  it('rejects unknown keys', async () => {
    const { service } = setup();
    await expect(service.set('nope', 1, 'admin')).rejects.toThrow(BadRequestException);
    await expect(service.reset('toString')).rejects.toThrow(BadRequestException);
  });

  it('saves a change and serves it immediately despite the cache', async () => {
    const { service } = setup();
    expect(await service.get('pass.syncIntervalHours')).toBe(24);

    const saved = await service.set('pass.syncIntervalHours', 12, 'admin-1');
    expect(saved).toMatchObject({ value: 12, isDefault: false, updatedById: 'admin-1' });
    expect(await service.get('pass.syncIntervalHours')).toBe(12);

    await service.reset('pass.syncIntervalHours');
    expect(await service.get('pass.syncIntervalHours')).toBe(24);
  });

  it('lists every setting with its bounds', async () => {
    const list = await setup({ 'xp.historyYears': 3 }).service.list();
    expect(list.map((s) => s.key)).toEqual(Object.keys(SETTINGS));
    expect(list.find((s) => s.key === 'xp.historyYears')).toMatchObject({ value: 3, default: 2, min: 1, isDefault: false });
  });
});
