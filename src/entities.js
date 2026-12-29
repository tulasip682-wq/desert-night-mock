import { CONFIG } from "./config.js";
import { clamp, lerp } from "./utils.js";

export function createPlayer(x, y) {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    radius: CONFIG.player.radius,
    facing: 0,
    hp: CONFIG.player.maxHp,
    warmth: CONFIG.player.maxWarmth,
    thirst: CONFIG.player.maxThirst,
    stamina: CONFIG.player.maxStamina,
    navSupply: CONFIG.player.maxNavSupply,
    wood: 1,
    torchCooldown: 0,
    torchTimer: 0,
    torchAngle: 0,
    dashCooldown: 0,
    dashTimer: 0,
    dashDirX: 1,
    dashDirY: 0,
    invulnTimer: 0,
    walkPhase: 0,
    stepTimer: 0,
    cloakSway: 0,
    hitIds: new Set(),
  };
}

export function createCampfire(x, y) {
  return {
    x,
    y,
    radius: CONFIG.fire.radius,
    fuel: CONFIG.fire.initialFuel,
    flicker: 0,
    emberTimer: 0,
  };
}

export function getFireLightRadius(fire, time = 0) {
  const ratio = clamp(fire.fuel / CONFIG.fire.maxFuel, 0, 1);
  if (ratio <= 0) return 0;
  const base = lerp(CONFIG.fire.minLightRadius, CONFIG.fire.maxLightRadius, ratio);
  const pulse = Math.sin(time * 7.3) * 4 + Math.sin(time * 13.1) * 2.5;
  return Math.max(0, base + pulse);
}

export function createPickup(type, x, y) {
  return {
    id: Math.random().toString(36).slice(2, 9),
    type, // 'wood' | 'water' | 'berry'
    x,
    y,
    radius: type === "wood" ? 13 : 12,
    bobPhase: Math.random() * Math.PI * 2,
    life: type === "berry" ? 32 : 45,
  };
}

export function createEnemy(type, x, y) {
  const cfg = CONFIG.enemies[type];
  return {
    id: Math.random().toString(36).slice(2, 9),
    type, // 'scorpion' | 'jackal'
    x,
    y,
    vx: 0,
    vy: 0,
    radius: cfg.radius,
    hp: cfg.hp,
    maxHp: cfg.hp,
    speed: cfg.speed,
    damage: cfg.damage,
    attackCooldown: 0,
    hitFlash: 0,
    facing: 0,
    wobble: Math.random() * Math.PI * 2,
    retreatTimer: 0,
  };
}

export function createParticle(x, y, vx, vy, size, color, life, gravity = 0) {
  return { x, y, vx, vy, size, color, life, maxLife: life, gravity };
}

export function createFloatingText(x, y, text, color = "#ffe7b5") {
  return { x, y, text, color, life: 0.9, maxLife: 0.9 };
}
