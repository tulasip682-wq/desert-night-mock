import { CONFIG, getPhaseInfo } from "./config.js";
import {
  angleBetween,
  clamp,
  dist,
  normalizeAngle,
  rand,
  resolveCircleCollision,
} from "./utils.js";
import {
  createCampfire,
  createEnemy,
  createFloatingText,
  createParticle,
  createPickup,
  createPlayer,
  getFireLightRadius,
} from "./entities.js";
import { createWorld, findSafeSpawn, getEnemyEdgeSpawn } from "./world.js";

/**
 * Core game state machine and simulation loop for Desert Night.
 */
export class DesertNightGame {
  constructor(renderer, input, audio, uiCallbacks) {
    this.renderer = renderer;
    this.input = input;
    this.audio = audio;
    this.ui = uiCallbacks;

    this.mode = "menu"; // 'menu' | 'playing' | 'paused' | 'gameover' | 'victory'
    this.endless = false;
    this.rafId = null;
    this.lastTs = 0;

    this.bestScore = this._loadBestScore();
    const progress = this._loadProgress();
    this.unlockedLevel = progress.unlockedLevel;
    this.completedLevels = new Set(progress.completedLevels);
    this.level = 1;
    this.resetWorld();
  }

  _loadProgress() {
    try {
      const raw = localStorage.getItem(CONFIG.progressKey);
      if (!raw) return { unlockedLevel: 1, completedLevels: [] };
      const parsed = JSON.parse(raw);
      return {
        unlockedLevel: clamp(Number(parsed.unlockedLevel) || 1, 1, 7),
        completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels : [],
      };
    } catch {
      return { unlockedLevel: 1, completedLevels: [] };
    }
  }

  _saveProgress() {
    try {
      localStorage.setItem(
        CONFIG.progressKey,
        JSON.stringify({
          unlockedLevel: this.unlockedLevel,
          completedLevels: Array.from(this.completedLevels),
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  _markLevelComplete(lvl) {
    this.completedLevels.add(lvl);
    this.unlockedLevel = Math.max(this.unlockedLevel, Math.min(7, lvl + 1));
    this._saveProgress();
  }

  _loadBestScore() {
    try {
      return Number(localStorage.getItem(CONFIG.bestScoreKey)) || 0;
    } catch {
      return 0;
    }
  }

  _saveBestScore(score) {
    if (score > this.bestScore) {
      this.bestScore = score;
      try {
        localStorage.setItem(CONFIG.bestScoreKey, String(score));
      } catch {
        // Ignore storage errors
      }
    }
  }

  resetWorld() {
    this.world = createWorld();
    this.fire = createCampfire(this.world.centerX, this.world.centerY);
    this.player = createPlayer(this.world.centerX - 68, this.world.centerY + 18);
    this.enemies = [];
    this.particles = [];
    this.floatingTexts = [];
    this.navTarget = null;
    this.destination = null;

    // Constellation navigation state
    this.activeConstellationIndex = 0;
    this.constellationsFound = 0;
    this.alignment = 0.5; // 0 = off-course, 1 = aligned
    this.alignmentState = "neutral";
    this.constellationTarget = this._spawnConstellationTarget(0);

    this.time = 0;
    this.score = 0;
    this.kills = 0;
    this.resourcesCollected = 0;
    this.hitsTaken = 0;
    this.alignedTime = 0;
    this.shake = 0;
    this.hurtFlash = 0;
    this.endless = false;

    this.woodTimer = CONFIG.world.woodSpawnInterval;
    this.waterTimer = CONFIG.world.waterSpawnInterval;
    this.berryTimer = CONFIG.world.berrySpawnInterval;
    this.enemyTimer = this.level === 4 ? 1.5 : this.level === 3 ? 1.9 : this.level === 2 ? 2.4 : 3.5;

    // Periodic sandstorm hazard state (intensifies per level)
    this.sandstorm = {
      active: false,
      timer: this.level === 4 ? 6 : this.level === 3 ? 10 : this.level === 2 ? 14 : 24,
      duration: 0,
      dirX: 1,
      intensity: 0,
    };

    this._emitHud();
  }

  startLevel(lvl) {
    const target = clamp(Number(lvl) || 1, 1, 7);
    if (target > this.unlockedLevel) return;
    this.audio.unlock();
    this.level = target;
    this.resetWorld();
    this.mode = "playing";
    this.ui.onModeChange(this.mode, this._getSummary());
  }

  start() {
    this.startLevel(this.level);
  }

  startNextLevel() {
    if (this.level >= 7) return;
    const next = this.level + 1;
    if (next > this.unlockedLevel) return;
    this.startLevel(next);
    const titles = {
      2: "LEVEL 2: SHIFTING DUNES",
      3: "LEVEL 3: VEIL OF DECOYS",
      4: "LEVEL 4: TEMPEST FINALE",
      5: "LEVEL 5: ANCIENT RUIN",
      6: "LEVEL 6: PREDATOR OASIS",
      7: "LEVEL 7: THE LAST STAR",
    };
    this.floatingTexts.push(createFloatingText(this.player.x, this.player.y - 34, titles[this.level] || "NEXT LEVEL", "#ffd97d"));
  }

  continueEndless() {
    this.audio.unlock();
    this.endless = true;
    this.mode = "playing";
    this.floatingTexts.push(createFloatingText(this.player.x, this.player.y - 34, "ENDLESS NIGHT", "#ffd97d"));
    this.ui.onModeChange(this.mode, this._getSummary());
  }

  returnToMenu() {
    this.mode = "menu";
    this.resetWorld();
    this.ui.onModeChange(this.mode, this._getSummary());
  }

  togglePause() {
    if (this.mode === "playing") {
      this.mode = "paused";
      this.ui.onModeChange(this.mode, this._getSummary());
    } else if (this.mode === "paused") {
      this.mode = "playing";
      this.lastTs = performance.now();
      this.ui.onModeChange(this.mode, this._getSummary());
    }
  }

  startLoop() {
    this.lastTs = performance.now();
    const tick = (ts) => {
      const rawDt = (ts - this.lastTs) / 1000;
      this.lastTs = ts;
      const dt = Math.min(rawDt, 0.05); // clamp dt for tab-switch safety

      if (this.input.consumeMute()) {
        const muted = this.audio.toggleMute();
        this.ui.onMuteChange(muted);
      }

      if (this.input.consumePause()) {
        this.togglePause();
      }

      if (this.mode === "playing") {
        this.update(dt);
      } else if (this.mode === "menu") {
        // Gentle living campfire & twinkling sky behind menu
        this.time += dt * 0.5;
        this._updateCampfireParticles(dt);
        this._updateParticles(dt);
      }

      this.renderer.render(this);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }

  update(dt) {
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 28);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.4);

    const progress = clamp(this.time / CONFIG.nightDuration, 0, 1);
    const phase = getPhaseInfo(this.endless ? 1.1 : progress);

    // Check Dawn victory
    if (!this.endless && this.time >= CONFIG.nightDuration) {
      this.score += 500;
      this._saveBestScore(this.score);
      this._markLevelComplete(this.level);
      this.mode = "victory";
      this.audio.playDawn();
      this.ui.onModeChange(this.mode, this._getSummary());
      return;
    }

    this._updateShootingStar(dt);
    this._updateSandstorm(dt);
    this._updateCampfire(dt);
    this._updatePlayer(dt, phase);
    this._updateSpawners(dt, phase);
    this._updatePickups(dt);
    this._updateEnemies(dt);
    this._updateParticles(dt);
    this._updateFloatingTexts(dt);
    this._updateConstellationNavigation(dt);
    this._updateNavTarget();

    // Passive survival score scaled by level difficulty
    const scoreMult = this.level === 4 ? 1.8 : this.level === 3 ? 1.5 : this.level === 2 ? 1.25 : 1.0;
    this.score += dt * 4 * scoreMult;

    this._emitHud();
  }

  _updateShootingStar(dt) {
    const w = this.world;
    if (w.shootingStar) {
      w.shootingStar.x += w.shootingStar.vx * dt;
      w.shootingStar.y += w.shootingStar.vy * dt;
      w.shootingStar.life -= dt * 1.4;
      if (w.shootingStar.life <= 0) w.shootingStar = null;
    } else {
      w.shootingStarTimer -= dt;
      if (w.shootingStarTimer <= 0) {
        w.shootingStar = {
          x: rand(120, CONFIG.worldWidth - 320),
          y: rand(18, 70),
          vx: rand(260, 380),
          vy: rand(65, 110),
          life: 1,
        };
        w.shootingStarTimer = rand(8, 18);
      }
    }
  }

  _updateSandstorm(dt) {
    const ss = this.sandstorm;
    if (ss.active) {
      ss.duration -= dt;
      ss.intensity = Math.min(1, ss.intensity + dt * 0.9);
      // Spawn swirling sand particles during storm
      if (Math.random() < 0.75) {
        this.particles.push(
          createParticle(
            ss.dirX > 0 ? -10 : CONFIG.worldWidth + 10,
            rand(CONFIG.horizonY, CONFIG.worldHeight),
            ss.dirX * rand(280, 440),
            rand(-25, 35),
            rand(1.8, 3.8),
            "#d9b082",
            rand(0.9, 1.8)
          )
        );
      }
      if (ss.duration <= 0) {
        ss.active = false;
        ss.timer = this.level === 4 ? rand(14, 22) : rand(28, 42);
      }
    } else {
      ss.intensity = Math.max(0, ss.intensity - dt * 0.7);
      ss.timer -= dt;
      if (ss.timer <= 0) {
        ss.active = true;
        ss.duration = this.level === 4 ? rand(9, 12) : rand(6.5, 9.5);
        ss.dirX = Math.random() < 0.5 ? 1 : -1;
        this.floatingTexts.push(createFloatingText(this.world.centerX, CONFIG.horizonY + 60, "SANDSTORM!", "#e8c08e"));
      }
    }
  }

  _getLevelGoal() {
    return this.level >= 7 ? 9 : this.level === 6 ? 8 : this.level === 5 ? 7 : this.level === 4 ? 6 : this.level === 3 ? 5 : this.level === 2 ? 4 : this.world.constellations.length;
  }

  _updateCampfire(dt) {
    const levelMult = this.level >= 7 ? 1.85 : this.level === 6 ? 1.7 : this.level === 5 ? 1.6 : this.level === 4 ? 1.55 : this.level === 3 ? 1.38 : this.level === 2 ? 1.2 : 1.0;
    this.fire.fuel = Math.max(0, this.fire.fuel - CONFIG.fire.burnRatePerSec * levelMult * dt);
    this._updateCampfireParticles(dt);
  }

  _updateCampfireParticles(dt) {
    const ratio = clamp(this.fire.fuel / CONFIG.fire.maxFuel, 0, 1);
    if (ratio <= 0) return;

    this.fire.emberTimer -= dt;
    if (this.fire.emberTimer <= 0) {
      this.fire.emberTimer = rand(0.08, 0.22) / Math.max(0.35, ratio);
      this.particles.push(
        createParticle(
          this.fire.x + rand(-10, 10),
          this.fire.y - rand(6, 18),
          rand(-18, 18),
          rand(-55, -28),
          rand(1.5, 3.2),
          Math.random() < 0.5 ? CONFIG.colors.ember : CONFIG.colors.emberHot,
          rand(0.6, 1.3),
          -8
        )
      );
    }
  }

  _updatePlayer(dt, phase) {
    const p = this.player;
    p.torchCooldown = Math.max(0, p.torchCooldown - dt);
    p.torchTimer = Math.max(0, p.torchTimer - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);

    const move = this.input.getMoveVector();

    // Facing direction (pointer aim when active, otherwise movement)
    if (this.input.pointer.active) {
      p.facing = angleBetween(p.x, p.y, this.input.pointer.x, this.input.pointer.y);
    } else if (move.x !== 0 || move.y !== 0) {
      p.facing = Math.atan2(move.y, move.x);
    }

    // Dash (requires sufficient stamina)
    if (
      this.input.consumeDash() &&
      p.dashCooldown <= 0 &&
      p.stamina >= CONFIG.player.dashStaminaCost &&
      (move.x !== 0 || move.y !== 0)
    ) {
      p.stamina = Math.max(0, p.stamina - CONFIG.player.dashStaminaCost);
      p.dashTimer = CONFIG.player.dashDuration;
      p.dashCooldown = CONFIG.player.dashCooldown;
      p.invulnTimer = Math.max(p.invulnTimer, CONFIG.player.dashDuration + 0.08);
      p.dashDirX = move.x;
      p.dashDirY = move.y;
      this.audio.playDash();
      for (let i = 0; i < 8; i++) {
        this.particles.push(
          createParticle(p.x, p.y + 8, rand(-50, 50), rand(-30, 20), rand(2, 4.5), "#c9a27e", rand(0.25, 0.5))
        );
      }
    }

    // Interactive ancient navigation stones (grant starlight boost once per stone)
    if (this.world.navStones) {
      for (const stone of this.world.navStones) {
        if (stone.activated) continue;
        if (dist(p.x, p.y, stone.x, stone.y) < p.radius + stone.radius + 10) {
          stone.activated = true;
          p.navSupply = Math.min(CONFIG.player.maxNavSupply, p.navSupply + 35);
          p.warmth = Math.min(CONFIG.player.maxWarmth, p.warmth + 20);
          this.score += 120;
          this.alignment = 1;
          this.alignmentState = "aligned";
          this.audio.playDawn();
          this.floatingTexts.push(createFloatingText(stone.x, stone.y - 26, "✦ NAV STONE +35", "#9be7ff"));
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            this.particles.push(
              createParticle(stone.x, stone.y, Math.cos(a) * rand(35, 90), Math.sin(a) * rand(35, 90), rand(2, 3.8), "#9be7ff", rand(0.4, 0.8))
            );
          }
        }
      }
    }

    // Check dangerous terrain (quicksand)
    const inQuicksand = this.world.quicksand.some((q) => dist(p.x, p.y, q.x, q.y) < q.radius);
    if (inQuicksand) {
      p.stamina = Math.max(0, p.stamina - 10 * dt);
    }

    if (p.dashTimer > 0) {
      p.vx = p.dashDirX * CONFIG.player.dashSpeed;
      p.vy = p.dashDirY * CONFIG.player.dashSpeed;
    } else {
      let speedMult = this.input.isWalkModifierHeld() ? CONFIG.player.walkSpeedMult : 1;
      if (inQuicksand) speedMult *= 0.52;
      const targetVx = move.x * CONFIG.player.speed * speedMult;
      const targetVy = move.y * CONFIG.player.speed * speedMult;
      const rate = move.x !== 0 || move.y !== 0 ? CONFIG.player.accel : CONFIG.player.decel;
      const dvx = targetVx - p.vx;
      const dvy = targetVy - p.vy;
      const dLen = Math.hypot(dvx, dvy);
      const maxDelta = rate * dt;
      if (dLen <= maxDelta || dLen === 0) {
        p.vx = targetVx;
        p.vy = targetVy;
      } else {
        p.vx += (dvx / dLen) * maxDelta;
        p.vy += (dvy / dLen) * maxDelta;
      }
    }

    // Sandstorm wind push (stronger in Level 4)
    const windStrength = this.level === 4 ? 76 : 52;
    const windPush = this.sandstorm.intensity * this.sandstorm.dirX * windStrength;
    p.x += (p.vx + windPush) * dt;
    p.y += p.vy * dt;

    // Keep inside playable arena boundaries and clear outward velocity on contact
    const b = CONFIG.player.bounds;
    const minX = b.left;
    const maxX = CONFIG.worldWidth - b.right;
    const minY = CONFIG.horizonY + b.top;
    const maxY = CONFIG.worldHeight - b.bottom;
    if (p.x < minX) {
      p.x = minX;
      if (p.vx < 0) p.vx = 0;
    } else if (p.x > maxX) {
      p.x = maxX;
      if (p.vx > 0) p.vx = 0;
    }
    if (p.y < minY) {
      p.y = minY;
      if (p.vy < 0) p.vy = 0;
    } else if (p.y > maxY) {
      p.y = maxY;
      if (p.vy > 0) p.vy = 0;
    }

    // Collisions with campfire & environmental obstacles
    resolveCircleCollision(p, this.fire.x, this.fire.y, this.fire.radius);
    for (const obs of this.world.obstacles) {
      const hit = resolveCircleCollision(p, obs.x, obs.y, obs.radius);
      // Interactive cactus prickle hazard on direct bump (with invulnerability cooldown)
      if (hit && obs.type === "cactus" && p.invulnTimer <= 0 && p.dashTimer <= 0) {
        p.hp = Math.max(0, p.hp - 5);
        this.hitsTaken += 1;
        p.invulnTimer = 0.55;
        this.shake = Math.max(this.shake, 3.5);
        this.hurtFlash = 0.55;
        this.audio.playPlayerHurt();
        this.floatingTexts.push(createFloatingText(p.x, p.y - 24, "-5 PRICKLE", "#ff9e7d"));
        const pushAng = angleBetween(obs.x, obs.y, p.x, p.y);
        p.vx = Math.cos(pushAng) * 140;
        p.vy = Math.sin(pushAng) * 140;
      }
    }

    // Walk animation & footprints
    const speed = Math.hypot(p.vx, p.vy);
    p.cloakSway += dt * (speed > 20 ? 9.5 : 2.6);
    if (speed > 20) {
      p.walkPhase += dt * 11;
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) {
        p.stepTimer = 0.19;
        this.world.footprints.push({ x: p.x, y: p.y + 11, angle: p.facing, life: 1 });
        if (this.world.footprints.length > 36) this.world.footprints.shift();
      }
    }
    for (const fp of this.world.footprints) fp.life = Math.max(0, fp.life - dt * 0.18);
    this.world.footprints = this.world.footprints.filter((fp) => fp.life > 0);

    // Stoke campfire (press E or auto-stoke when very close)
    const distToFire = dist(p.x, p.y, this.fire.x, this.fire.y);
    const wantsStoke = this.input.consumeStoke();
    if (p.wood > 0 && (wantsStoke && distToFire < CONFIG.fire.feedDistance + 30 || distToFire < CONFIG.fire.feedDistance - 12)) {
      if (this.fire.fuel < CONFIG.fire.maxFuel - 4) {
        p.wood -= 1;
        this.fire.fuel = Math.min(CONFIG.fire.maxFuel, this.fire.fuel + CONFIG.fire.woodFuelBonus);
        this.score += 25;
        this.audio.playStokeFire();
        this.floatingTexts.push(createFloatingText(this.fire.x, this.fire.y - 40, "+FUEL", "#ffb84d"));
        for (let i = 0; i < 14; i++) {
          this.particles.push(
            createParticle(
              this.fire.x + rand(-12, 12),
              this.fire.y - 10,
              rand(-55, 55),
              rand(-120, -40),
              rand(2, 4),
              "#ffcf66",
              rand(0.4, 0.85)
            )
          );
        }
      }
    }

    // Torch swing attack
    if (this.input.consumeSwing() && p.torchCooldown <= 0) {
      p.torchCooldown = CONFIG.player.torchCooldown;
      p.torchTimer = CONFIG.player.torchDuration;
      p.torchAngle = p.facing;
      p.hitIds.clear();
      this.audio.playTorchSwing();
      for (let i = 0; i < 7; i++) {
        const a = p.facing + rand(-0.6, 0.6);
        this.particles.push(
          createParticle(
            p.x + Math.cos(a) * 26,
            p.y + Math.sin(a) * 26,
            Math.cos(a) * rand(80, 150),
            Math.sin(a) * rand(80, 150),
            rand(1.8, 3.2),
            "#ffcb5c",
            rand(0.2, 0.42)
          )
        );
      }
    }

    // Apply torch hit arc
    if (p.torchTimer > 0) {
      for (const e of this.enemies) {
        if (p.hitIds.has(e.id)) continue;
        const d = dist(p.x, p.y, e.x, e.y);
        if (d <= CONFIG.player.torchRange + e.radius) {
          const ang = angleBetween(p.x, p.y, e.x, e.y);
          const diff = Math.abs(normalizeAngle(ang - p.torchAngle));
          if (diff <= CONFIG.player.torchArc * 0.55) {
            p.hitIds.add(e.id);
            e.hp -= CONFIG.player.torchDamage;
            e.hitFlash = 0.14;
            e.retreatTimer = e.type === "jackal" ? 1.1 : 0.25;
            e.vx += Math.cos(ang) * CONFIG.player.torchKnockback;
            e.vy += Math.sin(ang) * CONFIG.player.torchKnockback;
            this.shake = Math.max(this.shake, 4.5);
            this.audio.playEnemyHit();
            this.floatingTexts.push(createFloatingText(e.x, e.y - 18, `-${CONFIG.player.torchDamage}`, "#ffdf8c"));
          }
        }
      }
    }

    // Survival stats: warmth, thirst, HP
    const fireRadius = getFireLightRadius(this.fire, this.time);
    const inWarmth = fireRadius > 0 && distToFire < fireRadius * 0.85;
    if (inWarmth) {
      p.warmth = Math.min(CONFIG.player.maxWarmth, p.warmth + CONFIG.player.warmthGainFirePerSec * dt);
    } else {
      p.warmth = Math.max(0, p.warmth - CONFIG.player.warmthDrainColdPerSec * phase.coldMult * dt);
    }

    const thirstMult = this.level === 4 ? 1.45 : this.level === 3 ? 1.32 : this.level === 2 ? 1.18 : 1.0;
    p.thirst = Math.max(0, p.thirst - CONFIG.player.thirstDrainPerSec * thirstMult * dt);

    // Stamina: drains slightly while moving, recovers quickly when resting
    const isMoving = Math.hypot(p.vx, p.vy) > 20;
    if (isMoving && p.dashTimer <= 0) {
      p.stamina = Math.max(0, p.stamina - CONFIG.player.staminaDrainMovePerSec * dt);
    } else if (p.dashTimer <= 0) {
      const restBonus = inWarmth ? 1.35 : 1.0;
      p.stamina = Math.min(CONFIG.player.maxStamina, p.stamina + CONFIG.player.staminaGainIdlePerSec * restBonus * dt);
    }

    // Limited navigation supply gradually depletes over time
    p.navSupply = Math.max(0, p.navSupply - CONFIG.player.navSupplyDrainPerSec * dt);

    if (p.warmth <= 0) {
      p.hp -= CONFIG.player.coldDamagePerSec * dt;
    }
    if (p.thirst <= 0) {
      p.hp -= CONFIG.player.thirstDamagePerSec * dt;
    }

    if (p.hp <= 0) {
      p.hp = 0;
      this._triggerGameOver();
    }
  }

  _updateSpawners(dt, phase) {
    // Wood
    this.woodTimer -= dt;
    if (this.woodTimer <= 0) {
      this.woodTimer = CONFIG.world.woodSpawnInterval;
      const count = this.world.pickups.filter((p) => p.type === "wood").length;
      if (count < CONFIG.world.maxWoodPickups) {
        const pos = findSafeSpawn(this.world.centerX, this.world.centerY, this.world.obstacles, 120, 460);
        if (pos) this.world.pickups.push(createPickup("wood", pos.x, pos.y));
      }
    }

    // Water
    this.waterTimer -= dt;
    if (this.waterTimer <= 0) {
      this.waterTimer = CONFIG.world.waterSpawnInterval;
      const count = this.world.pickups.filter((p) => p.type === "water").length;
      if (count < CONFIG.world.maxWaterPickups) {
        const pos = findSafeSpawn(this.world.centerX, this.world.centerY, this.world.obstacles, 140, 480);
        if (pos) this.world.pickups.push(createPickup("water", pos.x, pos.y));
      }
    }

    // Desert berries (heal)
    this.berryTimer -= dt;
    if (this.berryTimer <= 0) {
      this.berryTimer = CONFIG.world.berrySpawnInterval;
      const count = this.world.pickups.filter((p) => p.type === "berry").length;
      if (count < CONFIG.world.maxBerryPickups) {
        const pos = findSafeSpawn(this.world.centerX, this.world.centerY, this.world.obstacles, 160, 460);
        if (pos) this.world.pickups.push(createPickup("berry", pos.x, pos.y));
      }
    }

    // Enemies
    this.enemyTimer -= dt;
    if (this.enemyTimer <= 0 && this.enemies.length < 14) {
      this.enemyTimer = phase.enemyRate + rand(-0.6, 0.9);
      const pos = getEnemyEdgeSpawn();
      const roll = Math.random();
      const type =
        roll < phase.jackalChance
          ? "jackal"
          : roll < phase.jackalChance + 0.28
          ? "snake"
          : "scorpion";
      this.enemies.push(createEnemy(type, pos.x, pos.y));
    }
  }

  _updatePickups(dt) {
    const p = this.player;
    for (const item of this.world.pickups) {
      item.life -= dt;
      if (dist(p.x, p.y, item.x, item.y) < p.radius + item.radius + 8) {
        if (item.type === "wood") {
          if (p.wood < CONFIG.player.maxWood) {
            p.wood += 1;
            item.life = 0;
            this.resourcesCollected += 1;
            this.score += 15;
            this.audio.playPickupWood();
            this.floatingTexts.push(createFloatingText(item.x, item.y - 12, "+1 WOOD", "#e6b88a"));
          }
        } else if (item.type === "water") {
          p.thirst = Math.min(CONFIG.player.maxThirst, p.thirst + 34);
          p.navSupply = Math.min(CONFIG.player.maxNavSupply, p.navSupply + 12);
          item.life = 0;
          this.resourcesCollected += 1;
          this.score += 20;
          this.audio.playPickupWater();
          this.floatingTexts.push(createFloatingText(item.x, item.y - 12, "+WATER", "#73d2ff"));
        } else if (item.type === "berry") {
          p.hp = Math.min(CONFIG.player.maxHp, p.hp + 26);
          p.thirst = Math.min(CONFIG.player.maxThirst, p.thirst + 10);
          item.life = 0;
          this.resourcesCollected += 1;
          this.score += 30;
          this.audio.playPickupWater();
          this.floatingTexts.push(createFloatingText(item.x, item.y - 12, "+HP", "#ff8aa8"));
        }
      }
    }
    this.world.pickups = this.world.pickups.filter((i) => i.life > 0);
  }

  _updateEnemies(dt) {
    const p = this.player;
    const fireR = getFireLightRadius(this.fire, this.time);

    for (const e of this.enemies) {
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      e.retreatTimer = Math.max(0, e.retreatTimer - dt);

      const angToPlayer = angleBetween(e.x, e.y, p.x, p.y);
      const distToFire = dist(e.x, e.y, this.fire.x, this.fire.y);
      let desiredX = Math.cos(angToPlayer) * e.speed;
      let desiredY = Math.sin(angToPlayer) * e.speed;

      // Sidewinder snake sinusoidal slither perpendicular to heading
      if (e.type === "snake") {
        const slither = Math.sin(this.time * 8 + e.wobble) * e.speed * 0.72;
        desiredX += -Math.sin(angToPlayer) * slither;
        desiredY += Math.cos(angToPlayer) * slither;
      }

      // Shadow jackals hesitate near strong firelight unless retreating
      if (e.retreatTimer > 0) {
        const angAway = angleBetween(p.x, p.y, e.x, e.y);
        desiredX = Math.cos(angAway) * e.speed * 1.1;
        desiredY = Math.sin(angAway) * e.speed * 1.1;
      } else if (e.type === "jackal" && fireR > 165 && distToFire < fireR * 0.62) {
        const angAwayFire = angleBetween(this.fire.x, this.fire.y, e.x, e.y);
        desiredX = Math.cos(angAwayFire) * e.speed * 0.9;
        desiredY = Math.sin(angAwayFire) * e.speed * 0.9;
      }

      e.vx += (desiredX - e.vx) * Math.min(1, dt * 6);
      e.vy += (desiredY - e.vy) * Math.min(1, dt * 6);
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.facing = Math.atan2(e.vy, e.vx);

      // Obstacles
      resolveCircleCollision(e, this.fire.x, this.fire.y, this.fire.radius + 4);
      for (const obs of this.world.obstacles) {
        resolveCircleCollision(e, obs.x, obs.y, obs.radius);
      }

      // Enemy attacks player with distinct resource penalties & separation
      if (dist(e.x, e.y, p.x, p.y) < e.radius + p.radius + 2 && e.attackCooldown <= 0 && p.invulnTimer <= 0) {
        p.hp = Math.max(0, p.hp - e.damage);
        this.hitsTaken += 1;
        p.invulnTimer = CONFIG.player.invulnDuration;
        e.attackCooldown = CONFIG.enemies[e.type].attackCooldown;
        this.shake = Math.max(this.shake, 9);
        this.hurtFlash = 1;
        this.audio.playPlayerHurt();

        // Resource penalties per hazard type
        if (e.type === "snake") {
          p.thirst = Math.max(0, p.thirst - 6);
          this.floatingTexts.push(createFloatingText(p.x, p.y - 26, `-${e.damage} VENOM`, "#ff6b6b"));
        } else if (e.type === "jackal") {
          p.warmth = Math.max(0, p.warmth - 6);
          this.floatingTexts.push(createFloatingText(p.x, p.y - 26, `-${e.damage} CHILL`, "#ff6b6b"));
        } else {
          this.floatingTexts.push(createFloatingText(p.x, p.y - 26, `-${e.damage}`, "#ff6b6b"));
        }

        // Separate traveler and enemy to prevent sticking/repeated overlap
        const sepAng = angleBetween(e.x, e.y, p.x, p.y);
        p.vx += Math.cos(sepAng) * 165;
        p.vy += Math.sin(sepAng) * 165;
        resolveCircleCollision(e, p.x, p.y, p.radius + 4);
      }

      // Enemy defeated
      if (e.hp <= 0) {
        this.kills += 1;
        this.score += CONFIG.enemies[e.type].score;
        this.audio.playEnemyDie();
        for (let i = 0; i < 10; i++) {
          this.particles.push(
            createParticle(e.x, e.y, rand(-90, 90), rand(-90, 90), rand(2.5, 5), "#c47d5a", rand(0.3, 0.65))
          );
        }
      }
    }

    this.enemies = this.enemies.filter((e) => e.hp > 0);
  }

  _updateParticles(dt) {
    for (const pt of this.particles) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += pt.gravity * dt;
      pt.life -= dt;
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
  }

  _updateFloatingTexts(dt) {
    for (const ft of this.floatingTexts) {
      ft.y -= 28 * dt;
      ft.life -= dt;
    }
    this.floatingTexts = this.floatingTexts.filter((ft) => ft.life > 0);
  }

  _spawnConstellationTarget(index) {
    const c = this.world.constellations[index % this.world.constellations.length];
    const pos = findSafeSpawn(this.world.centerX, this.world.centerY, this.world.obstacles, 185, 430) || {
      x: this.world.centerX + 240,
      y: this.world.centerY + 40,
    };
    return {
      x: pos.x,
      y: pos.y,
      radius: 28,
      name: c.name,
      color: c.color,
    };
  }

  _updateConstellationNavigation(dt) {
    const target = this.constellationTarget;
    if (!target) return;

    const p = this.player;
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const d = Math.hypot(dx, dy);

    // Check discovery
    if (d <= target.radius + p.radius) {
      this.constellationsFound += 1;
      this.score += 150;
      p.warmth = Math.min(CONFIG.player.maxWarmth, p.warmth + 18);
      p.thirst = Math.min(CONFIG.player.maxThirst, p.thirst + 14);
      p.navSupply = Math.min(CONFIG.player.maxNavSupply, p.navSupply + 45);
      this.audio.playDawn();
      this.floatingTexts.push(createFloatingText(target.x, target.y - 26, `✦ ${target.name} FOUND`, target.color));
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        this.particles.push(
          createParticle(target.x, target.y, Math.cos(a) * rand(40, 120), Math.sin(a) * rand(40, 120), rand(2, 4.5), target.color, rand(0.5, 1.0))
        );
      }

      this.activeConstellationIndex = (this.activeConstellationIndex + 1) % this.world.constellations.length;
      this.constellationTarget = this._spawnConstellationTarget(this.activeConstellationIndex);
      this.alignment = 0.65;
      this.alignmentState = "aligned";

      // Level completion: 3..8 constellations across Levels 1..6
      const goal = this._getLevelGoal();
      if (!this.endless && this.constellationsFound >= goal) {
        const bonuses = { 1: 350, 2: 600, 3: 900, 4: 1400, 5: 1800, 6: 2400, 7: 3200 };
        this.score += bonuses[this.level] || 350;
        this._saveBestScore(Math.floor(this.score));
        this._markLevelComplete(this.level);
        this.mode = "victory";
        this.audio.playDawn();
        this.ui.onModeChange(this.mode, this._getSummary());
      }
      return;
    }

    // Track accurate vs incorrect navigation direction while moving
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 25 && d > 0) {
      const dirDot = (p.vx / speed) * (dx / d) + (p.vy / speed) * (dy / d);
      if (dirDot > 0.35) {
        this.alignment = clamp(this.alignment + dt * 0.45, 0, 1);
        this.alignedTime += dt;
        this.score += dt * 6; // Navigation accuracy bonus
        this.alignmentState = "aligned";
      } else if (dirDot < -0.25) {
        this.alignment = clamp(this.alignment - dt * 0.42, 0, 1);
        this.alignmentState = "off";
      } else {
        this.alignmentState = "neutral";
      }
    } else {
      this.alignmentState = "neutral";
    }
  }

  _updateNavTarget() {
    const p = this.player;
    const findNearest = (type) => {
      let best = null;
      let bestD = Infinity;
      for (const item of this.world.pickups) {
        if (item.type !== type) continue;
        const d = dist(p.x, p.y, item.x, item.y);
        if (d < bestD) {
          bestD = d;
          best = item;
        }
      }
      return best;
    };

    if (p.warmth < 45 || (p.wood >= 2 && this.fire.fuel < 55)) {
      this.navTarget = { x: this.fire.x, y: this.fire.y, color: "#ffb84d", label: "FIRE" };
      this.destination = { x: this.fire.x, y: this.fire.y, color: "#ffb84d" };
      return;
    }
    if (p.thirst < 50) {
      const water = findNearest("water");
      if (water) {
        this.navTarget = { x: water.x, y: water.y, color: "#6ad1ff", label: "WATER" };
        this.destination = { x: water.x, y: water.y, color: "#6ad1ff" };
        return;
      }
    }
    if (p.wood === 0) {
      const wood = findNearest("wood");
      if (wood) {
        this.navTarget = { x: wood.x, y: wood.y, color: "#e6b88a", label: "WOOD" };
        this.destination = { x: wood.x, y: wood.y, color: "#e6b88a" };
        return;
      }
    }
    if (this.constellationTarget) {
      this.navTarget = {
        x: this.constellationTarget.x,
        y: this.constellationTarget.y,
        color: this.constellationTarget.color,
        label: this.constellationTarget.name,
        aligned: this.alignmentState === "aligned",
      };
      this.destination = {
        x: this.constellationTarget.x,
        y: this.constellationTarget.y,
        color: this.constellationTarget.color,
      };
      return;
    }
    this.navTarget = { x: this.fire.x, y: this.fire.y, color: "#ffe7a3", label: "CAMP" };
    this.destination = null;
  }

  _triggerGameOver() {
    this._saveBestScore(Math.floor(this.score));
    this.mode = "gameover";
    this.audio.playGameOver();
    this.ui.onModeChange(this.mode, this._getSummary());
  }

  _computeRating() {
    const accuracyBonus = this.time > 5 ? this.alignedTime / this.time : 0;
    const avoidsBonus = this.hitsTaken === 0 ? 2 : this.hitsTaken <= 2 ? 1 : 0;
    const pts = (this.mode === "victory" ? 3 : 0) + avoidsBonus + (accuracyBonus > 0.35 ? 1 : 0) + (this.score >= 1000 ? 1 : 0);
    if (pts >= 6) return "S";
    if (pts >= 4) return "A";
    if (pts >= 2) return "B";
    return "C";
  }

  _getSummary() {
    const avoidanceBonus = this.hitsTaken === 0 && this.mode === "victory" ? 250 : 0;
    const finalScore = Math.floor(this.score + avoidanceBonus);
    return {
      level: this.level,
      time: this.time,
      score: finalScore,
      bestScore: Math.max(this.bestScore, finalScore),
      kills: this.kills,
      resourcesCollected: this.resourcesCollected,
      rating: this._computeRating(),
      fireDead: this.fire.fuel <= 0,
      coldDeath: this.player.warmth <= 0,
      thirstDeath: this.player.thirst <= 0,
    };
  }

  _emitHud() {
    const progress = clamp(this.time / CONFIG.nightDuration, 0, 1);
    const phase = getPhaseInfo(this.endless ? 1.1 : progress);
    const goal = this._getLevelGoal();
    let navHint = "Follow the stars";
    if (this.navTarget) {
      const ang = Math.atan2(this.navTarget.y - this.player.y, this.navTarget.x - this.player.x);
      const dirs = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
      const idx = Math.round(((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
      navHint = `${dirs[idx]} → ${this.navTarget.label}`;
    }
    this.ui.onHudUpdate({
      level: this.level,
      hp: Math.ceil(this.player.hp),
      warmth: Math.ceil(this.player.warmth),
      thirst: Math.ceil(this.player.thirst),
      stamina: Math.ceil(this.player.stamina),
      navSupply: Math.ceil(this.player.navSupply),
      constellationsFound: this.constellationsFound,
      constellationsGoal: goal,
      wood: this.player.wood,
      score: Math.floor(this.score),
      time: this.time,
      progress: this.endless ? 1 : progress,
      phaseName: `LVL ${this.level} · ${phase.name}`,
      navHint,
      endless: this.endless,
    });
  }
}
