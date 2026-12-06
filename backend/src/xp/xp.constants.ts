/** XP needed to reach each level: index i is the threshold for level i + 1. */
export const LEVELS = [0, 100, 300, 600, 1000, 1500, 2500, 4000, 6000, 10000];

/**
 * Guild Pass tiers by level band. Labels are placeholders until final names are chosen;
 * the contract's SVG table mirrors these.
 */
export const TIERS = [
  { tier: 1, label: 'Tier I', minLevel: 1 },
  { tier: 2, label: 'Tier II', minLevel: 4 },
  { tier: 3, label: 'Tier III', minLevel: 6 },
  { tier: 4, label: 'Tier IV', minLevel: 8 },
  { tier: 5, label: 'Tier V', minLevel: 10 },
] as const;

export const BOUNTY_XP = { BASE: 100, PER_100_USD: 10 };

export const BADGES = [
  { id: 'first_bounty', name: 'First Bounty', description: 'Complete your first bounty', icon: '🎉', bounties: 1 },
  { id: 'contributor', name: 'Contributor', description: 'Complete 5 bounties', icon: '⭐', bounties: 5 },
  { id: 'veteran', name: 'Veteran', description: 'Complete 10 bounties', icon: '🏆', bounties: 10 },
  { id: 'expert', name: 'Expert', description: 'Complete 25 bounties', icon: '💎', bounties: 25 },
];

export function levelFor(xp: number): number {
  for (let i = LEVELS.length - 1; i >= 0; i--) {
    if (xp >= LEVELS[i]) return i + 1;
  }
  return 1;
}

export function tierFor(level: number) {
  return [...TIERS].reverse().find((t) => level >= t.minLevel) ?? TIERS[0];
}

/** XP for completing a bounty that paid `earned` (USD stablecoin) to the contributor. */
export function bountyXp(earned: number): number {
  return BOUNTY_XP.BASE + Math.floor(Math.max(0, earned) / 100) * BOUNTY_XP.PER_100_USD;
}

/** Badges earned for a number of completed bounties, keeping any already held. */
export function badgesFor(completedBounties: number, current: string[]): string[] {
  const badges = [...current];
  for (const b of BADGES) {
    if (completedBounties >= b.bounties && !badges.includes(b.id)) badges.push(b.id);
  }
  return badges;
}
