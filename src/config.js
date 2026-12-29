export const CONFIG = {
  // Logical world size (scaled to fit viewport while filling the screen)
  worldWidth: 1280,
  worldHeight: 720,
  horizonY: 165, // Top sky band height

  // Night duration to reach Dawn (seconds)
  nightDuration: 180,

  // Player tuning
  player: {
    radius: 15,
    speed: 225,
    walkSpeedMult: 0.6,
    accel: 1450,
    decel: 1700,
    dashSpeed: 540,
    dashDuration: 0.16,
    dashCooldown: 1.15,
    bounds: {
      left: 34,
      right: 34,
      top: 34,
      bottom: 30,
    },
    maxHp: 100,
    maxWarmth: 100,
    maxThirst: 100,
    maxStamina: 100,
    maxNavSupply: 100,
    maxWood: 8,
    staminaDrainMovePerSec: 6.5,
    staminaGainIdlePerSec: 22.0,
    dashStaminaCost: 28,
    navSupplyDrainPerSec: 1.35,
    torchCooldown: 0.36,
    torchDuration: 0.18,
    torchRange: 72,
    torchArc: Math.PI * 0.85,
    torchDamage: 26,
    torchKnockback: 290,
    invulnDuration: 0.65,
    thirstDrainPerSec: 1.55,
    warmthDrainColdPerSec: 6.2,
    warmthGainFirePerSec: 22.0,
    coldDamagePerSec: 8.5,
    thirstDamagePerSec: 6.5,
  },

  // Campfire tuning
  fire: {
    radius: 24,
    maxFuel: 100,
    initialFuel: 78,
    burnRatePerSec: 2.35,
    woodFuelBonus: 26,
    minLightRadius: 72,
    maxLightRadius: 255,
    feedDistance: 72,
  },

  // Pickups & world spawning
  world: {
    maxWoodPickups: 7,
    maxWaterPickups: 4,
    maxBerryPickups: 2,
    woodSpawnInterval: 4.5,
    waterSpawnInterval: 9.0,
    berrySpawnInterval: 18.0,
    obstacleCount: 16,
  },

  // Enemies
  enemies: {
    scorpion: {
      radius: 13,
      hp: 40,
      speed: 104,
      damage: 14,
      attackCooldown: 1.0,
      score: 40,
    },
    jackal: {
      radius: 17,
      hp: 65,
      speed: 138,
      damage: 20,
      attackCooldown: 1.15,
      score: 75,
    },
    snake: {
      radius: 11,
      hp: 30,
      speed: 122,
      damage: 12,
      attackCooldown: 0.9,
      score: 55,
    },
  },

  // Storage keys
  bestScoreKey: "desert_night_best_score_v1",
  progressKey: "desert_night_progress_v1",

  // Palette
  colors: {
    sandBase: "#3b2c25",
    sandLight: "#533c30",
    sandDark: "#241916",
    duskSkyTop: "#131833",
    duskSkyBottom: "#3d2d3e",
    midSkyTop: "#050711",
    midSkyBottom: "#141a33",
    dawnSkyTop: "#2c3c6b",
    dawnSkyBottom: "#d87d4a",
    ember: "#ffae42",
    emberHot: "#fff0b3",
    water: "#4fc3f7",
    berry: "#e05a7a",
    wood: "#9b6b43",
    cactus: "#2f5d43",
    rock: "#4c4344",
  },
};

export function getPhaseInfo(progress) {
  if (progress < 0.33) return { name: "DUSK", enemyRate: 5.5, jackalChance: 0.15, coldMult: 0.85 };
  if (progress < 0.66) return { name: "MIDNIGHT", enemyRate: 4.1, jackalChance: 0.35, coldMult: 1.1 };
  if (progress < 1.0) return { name: "WITCHING HOUR", enemyRate: 3.1, jackalChance: 0.5, coldMult: 1.35 };
  return { name: "ENDLESS NIGHT", enemyRate: 2.5, jackalChance: 0.58, coldMult: 1.45 };
}
