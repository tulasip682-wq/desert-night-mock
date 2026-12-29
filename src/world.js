import { CONFIG } from "./config.js";
import { dist, rand } from "./utils.js";
import { createPickup } from "./entities.js";

/**
 * Generates decorative desert sky elements, dunes, obstacles, and handles
 * safe resource spawning within the playable sand arena.
 */
export function createWorld() {
  const w = CONFIG.worldWidth;
  const h = CONFIG.worldHeight;
  const cx = w * 0.5;
  const cy = h * 0.56;

  // Starfield
  const stars = [];
  for (let i = 0; i < 85; i++) {
    stars.push({
      x: rand(0, w),
      y: rand(8, CONFIG.horizonY - 12),
      r: rand(0.6, 2.0),
      phase: rand(0, Math.PI * 2),
      speed: rand(0.8, 2.4),
    });
  }

  // Sand ripples
  const ripples = [];
  for (let i = 0; i < 38; i++) {
    ripples.push({
      x: rand(40, w - 40),
      y: rand(CONFIG.horizonY + 25, h - 25),
      width: rand(45, 110),
      curve: rand(4, 12),
      alpha: rand(0.06, 0.14),
    });
  }

  // Cacti and rocks scattered around the arena (keeping campfire clear)
  const obstacles = [];
  let attempts = 0;
  while (obstacles.length < CONFIG.world.obstacleCount && attempts < 200) {
    attempts++;
    const x = rand(80, w - 80);
    const y = rand(CONFIG.horizonY + 55, h - 55);
    const isCactus = Math.random() < 0.55;
    const radius = isCactus ? rand(14, 19) : rand(16, 25);

    if (dist(x, y, cx, cy) < 155) continue;
    if (obstacles.some((o) => dist(x, y, o.x, o.y) < radius + o.radius + 36)) continue;

    obstacles.push({
      type: isCactus ? "cactus" : "rock",
      x,
      y,
      radius,
      variant: Math.floor(Math.random() * 3),
    });
  }

  // Initial pickups so the player immediately sees goals
  const pickups = [];
  for (let i = 0; i < 4; i++) {
    const pos = findSafeSpawn(cx, cy, obstacles, 130, 340);
    if (pos) pickups.push(createPickup("wood", pos.x, pos.y));
  }
  for (let i = 0; i < 2; i++) {
    const pos = findSafeSpawn(cx, cy, obstacles, 150, 360);
    if (pos) pickups.push(createPickup("water", pos.x, pos.y));
  }

  return {
    centerX: cx,
    centerY: cy,
    stars,
    ripples,
    obstacles,
    pickups,
    footprints: [],
    shootingStar: null,
    shootingStarTimer: rand(6, 14),
  };
}

export function findSafeSpawn(cx, cy, obstacles, minFireDist = 115, maxFireDist = 480) {
  const w = CONFIG.worldWidth;
  const h = CONFIG.worldHeight;
  for (let i = 0; i < 40; i++) {
    const angle = rand(0, Math.PI * 2);
    const r = rand(minFireDist, maxFireDist);
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r * 0.62;
    if (x < 50 || x > w - 50) continue;
    if (y < CONFIG.horizonY + 38 || y > h - 40) continue;
    if (obstacles.some((o) => dist(x, y, o.x, o.y) < o.radius + 26)) continue;
    return { x, y };
  }
  return null;
}

export function getEnemyEdgeSpawn() {
  const w = CONFIG.worldWidth;
  const h = CONFIG.worldHeight;
  const side = Math.floor(Math.random() * 3); // left, right, bottom
  if (side === 0) return { x: -25, y: rand(CONFIG.horizonY + 45, h - 35) };
  if (side === 1) return { x: w + 25, y: rand(CONFIG.horizonY + 45, h - 35) };
  return { x: rand(60, w - 60), y: h + 25 };
}
