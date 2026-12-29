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

  // Starfield with varied warmth & size
  const stars = [];
  const starPalette = ["#fff8e4", "#dce8ff", "#ffe5c4", "#ffffff"];
  for (let i = 0; i < 120; i++) {
    stars.push({
      x: rand(0, w),
      y: rand(6, CONFIG.horizonY - 6),
      r: Math.random() < 0.14 ? rand(1.6, 2.4) : rand(0.55, 1.45),
      phase: rand(0, Math.PI * 2),
      speed: rand(0.6, 2.2),
      color: starPalette[Math.floor(Math.random() * starPalette.length)],
    });
  }

  // Distant mountain silhouette peaks (reused by renderer)
  const mountains = [];
  const peakCount = 11;
  for (let i = 0; i <= peakCount; i++) {
    const px = (i / peakCount) * w;
    const isMajor = i % 2 === 1;
    const py = CONFIG.horizonY - (isMajor ? rand(38, 72) : rand(14, 34));
    mountains.push({ x: px, y: py });
  }

  // Constellations displayed in the sky for star-navigation discovery
  const constellations = [
    {
      name: "NORTH ARROW",
      color: "#ffe28a",
      cx: w * 0.28,
      cy: 64,
      stars: [
        { x: -34, y: 12 },
        { x: -8, y: -2 },
        { x: 18, y: -16 },
        { x: 8, y: -2 },
        { x: 26, y: 4 },
      ],
      links: [
        [0, 1],
        [1, 2],
        [2, 3],
        [2, 4],
      ],
    },
    {
      name: "OASIS CROSS",
      color: "#7ad7ff",
      cx: w * 0.56,
      cy: 56,
      stars: [
        { x: 0, y: -24 },
        { x: 0, y: 0 },
        { x: 0, y: 24 },
        { x: -24, y: 0 },
        { x: 24, y: 0 },
      ],
      links: [
        [0, 1],
        [1, 2],
        [3, 1],
        [1, 4],
      ],
    },
    {
      name: "DUNE CROWN",
      color: "#f7a8d4",
      cx: w * 0.78,
      cy: 68,
      stars: [
        { x: -32, y: 14 },
        { x: -16, y: -12 },
        { x: 0, y: 4 },
        { x: 16, y: -12 },
        { x: 32, y: 14 },
      ],
      links: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
      ],
    },
  ];

  // Misleading decoy star patterns shown in Level 3
  const decoyConstellations = [
    {
      cx: w * 0.41,
      cy: 86,
      stars: [
        { x: -24, y: -12 },
        { x: 0, y: 10 },
        { x: 22, y: -8 },
        { x: 10, y: 18 },
      ],
      links: [
        [0, 1],
        [1, 2],
        [1, 3],
      ],
    },
    {
      cx: w * 0.68,
      cy: 90,
      stars: [
        { x: -20, y: 12 },
        { x: -4, y: -14 },
        { x: 14, y: 6 },
        { x: 28, y: -10 },
      ],
      links: [
        [0, 1],
        [1, 2],
        [2, 3],
      ],
    },
  ];

  // Wind-blown sand wisps drifting across the desert
  const windWisps = [];
  for (let i = 0; i < 14; i++) {
    windWisps.push({
      x: rand(0, w),
      y: rand(CONFIG.horizonY + 28, h - 24),
      len: rand(70, 175),
      speed: rand(22, 56),
      alpha: rand(0.035, 0.095),
      thickness: rand(1.2, 2.8),
      phase: rand(0, Math.PI * 2),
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

  // Dangerous terrain: swirling quicksand patches away from the campfire
  const quicksand = [];
  let qAttempts = 0;
  while (quicksand.length < 3 && qAttempts < 80) {
    qAttempts++;
    const x = rand(120, w - 120);
    const y = rand(CONFIG.horizonY + 80, h - 75);
    const radius = rand(38, 52);
    if (dist(x, y, cx, cy) < 175) continue;
    if (obstacles.some((o) => dist(x, y, o.x, o.y) < radius + o.radius + 14)) continue;
    if (quicksand.some((q) => dist(x, y, q.x, q.y) < radius + q.radius + 60)) continue;
    quicksand.push({ x, y, radius, phase: rand(0, Math.PI * 2) });
  }

  // Interactive ancient navigation stones hidden across the arena
  const navStones = [];
  let sAttempts = 0;
  while (navStones.length < 2 && sAttempts < 80) {
    sAttempts++;
    const x = rand(120, w - 120);
    const y = rand(CONFIG.horizonY + 80, h - 80);
    if (dist(x, y, cx, cy) < 190) continue;
    if (obstacles.some((o) => dist(x, y, o.x, o.y) < o.radius + 36)) continue;
    if (quicksand.some((q) => dist(x, y, q.x, q.y) < q.radius + 28)) continue;
    if (navStones.some((s) => dist(x, y, s.x, s.y) < 160)) continue;
    navStones.push({ x, y, radius: 18, activated: false });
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
    mountains,
    constellations,
    decoyConstellations,
    windWisps,
    ripples,
    obstacles,
    quicksand,
    navStones,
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
