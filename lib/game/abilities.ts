import type { AbilityId, AbilityLevels, AbilityOffer } from "./types";

export const ABILITY_LABELS: Record<AbilityId, string> = {
  damage: "High-Cal Rounds",
  rapid: "Hot Trigger",
  vitality: "Heavy Plates",
  speed: "Strafe Drive",
};

export const ABILITY_MAX_LEVELS: Record<AbilityId, number> = {
  damage: 3,
  rapid: 3,
  vitality: 3,
  speed: 3,
};

export const BASE_STATS = {
  health: 100,
  damage: 34,
  fireCooldownMs: 340,
  bulletSpeed: 34,
  moveSpeed: 9,
  bulletLifetimeMs: 1600,
};

export function createEmptyAbilityLevels(): AbilityLevels {
  return {
    damage: 0,
    rapid: 0,
    vitality: 0,
    speed: 0,
  };
}

export function getAbilityDescription(id: AbilityId, level: number): string {
  switch (id) {
    case "damage":
      return `Boost bullet damage by ${[0, 6, 12, 18][level]} total.`;
    case "rapid":
      return `Reduce weapon cooldown by ${[0, 30, 60, 90][level]}ms total.`;
    case "vitality":
      return `Raise max health by ${[0, 15, 30, 45][level]} total.`;
    case "speed":
      return `Raise move speed by ${[0, 0.75, 1.5, 2.25][level].toFixed(2)} total.`;
  }
}

export function calculatePlayerStats(levels: AbilityLevels) {
  return {
    maxHealth: BASE_STATS.health + levels.vitality * 15,
    damage: BASE_STATS.damage + levels.damage * 6,
    fireCooldownMs: Math.max(140, BASE_STATS.fireCooldownMs - levels.rapid * 30),
    bulletSpeed: BASE_STATS.bulletSpeed,
    moveSpeed: BASE_STATS.moveSpeed + levels.speed * 0.75,
    bulletLifetimeMs: BASE_STATS.bulletLifetimeMs,
  };
}

export function buildAbilityOffer(id: AbilityId, currentLevel: number): AbilityOffer {
  const nextLevel = currentLevel + 1;
  return {
    id,
    label: ABILITY_LABELS[id],
    level: nextLevel,
    maxLevel: ABILITY_MAX_LEVELS[id],
    description: getAbilityDescription(id, nextLevel),
  };
}

export function getAvailableAbilityIds(levels: AbilityLevels): AbilityId[] {
  return (Object.keys(levels) as AbilityId[]).filter(
    (id) => levels[id] < ABILITY_MAX_LEVELS[id],
  );
}

export function rollAbilityOffers(levels: AbilityLevels, rng: () => number): AbilityOffer[] {
  const pool = [...getAvailableAbilityIds(levels)];
  const offers: AbilityOffer[] = [];

  while (pool.length > 0 && offers.length < 3) {
    const index = Math.floor(rng() * pool.length);
    const [id] = pool.splice(index, 1);
    offers.push(buildAbilityOffer(id, levels[id]));
  }

  return offers;
}
