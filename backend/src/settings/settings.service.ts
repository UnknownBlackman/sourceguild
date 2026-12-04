import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface IntSetting {
  description: string;
  default: number;
  min: number;
  max: number;
}

/** Every admin-editable setting, with its default and allowed range. Unknown keys are rejected. */
export const SETTINGS = {
  'proofs.batchIntervalHours': {
    description: 'Hours between anchoring contribution proofs on-chain',
    default: 168,
    min: 24,
    max: 24 * 90,
  },
  'pass.syncIntervalHours': {
    description: 'Hours between Guild Pass sync runs (platform pays gas)',
    default: 24,
    min: 1,
    max: 24 * 30,
  },
  'pass.xpStaleDays': {
    description: "Re-sync a pass whose tier hasn't changed once its on-chain XP is this many days old",
    default: 30,
    min: 1,
    max: 365,
  },
  'xp.historyYears': {
    description: 'How far back the one-time checks look for merged PRs',
    default: 2,
    min: 1,
    max: 10,
  },
  'xp.historicalCapPerRepo': {
    description: 'Most XP a user can get per repo from PRs found by the one-time checks',
    default: 500,
    min: 0,
    max: 1_000_000,
  },
} satisfies Record<string, IntSetting>;

export type SettingKey = keyof typeof SETTINGS;

const CACHE_MS = 30_000;

/**
 * Runtime settings stored in `platform_settings`. Workers read them on each tick, so admin
 * changes apply without a restart (within the cache window).
 */
@Injectable()
export class SettingsService {
  private cache = new Map<SettingKey, { value: number; at: number }>();

  constructor(private prisma: PrismaService) {}

  static isKey(key: string): key is SettingKey {
    return Object.prototype.hasOwnProperty.call(SETTINGS, key);
  }

  async get(key: SettingKey): Promise<number> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

    const row = await this.prisma.platformSetting.findUnique({ where: { key } });
    const value = this.coerce(key, row?.value);
    this.cache.set(key, { value, at: Date.now() });
    return value;
  }

  async list() {
    const rows = await this.prisma.platformSetting.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return (Object.keys(SETTINGS) as SettingKey[]).map((key) => {
      const row = byKey.get(key);
      return {
        key,
        ...SETTINGS[key],
        value: this.coerce(key, row?.value),
        isDefault: !row,
        updatedAt: row?.updatedAt ?? null,
        updatedById: row?.updatedById ?? null,
      };
    });
  }

  async set(key: string, value: unknown, adminId: string) {
    if (!SettingsService.isKey(key)) throw new BadRequestException(`Unknown setting: ${key}`);
    const def = SETTINGS[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < def.min || value > def.max) {
      throw new BadRequestException(`${key} must be an integer from ${def.min} to ${def.max}`);
    }

    await this.prisma.platformSetting.upsert({
      where: { key },
      update: { value, updatedById: adminId },
      create: { key, value, updatedById: adminId },
    });
    this.cache.delete(key);
    return (await this.list()).find((s) => s.key === key);
  }

  /** Back to the default (removes the override). */
  async reset(key: string) {
    if (!SettingsService.isKey(key)) throw new BadRequestException(`Unknown setting: ${key}`);
    await this.prisma.platformSetting.deleteMany({ where: { key } });
    this.cache.delete(key);
    return (await this.list()).find((s) => s.key === key);
  }

  /** Stored values outside the current range (e.g. after bounds change) fall back to the default. */
  private coerce(key: SettingKey, raw: unknown): number {
    const def = SETTINGS[key];
    return typeof raw === 'number' && Number.isInteger(raw) && raw >= def.min && raw <= def.max ? raw : def.default;
  }
}
