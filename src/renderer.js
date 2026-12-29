import { CONFIG } from "./config.js";
import { clamp, lerp, lerpColor } from "./utils.js";
import { getFireLightRadius } from "./entities.js";

/**
 * Canvas 2D renderer with dynamic campfire lighting mask, parallax dunes,
 * twinkling starfield, crescent moon, footprints, entities, and atmospheric particles.
 */
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");

    // Offscreen darkness mask canvas (logical world size)
    this.lightCanvas = document.createElement("canvas");
    this.lightCanvas.width = CONFIG.worldWidth;
    this.lightCanvas.height = CONFIG.worldHeight;
    this.lightCtx = this.lightCanvas.getContext("2d");

    this.transform = { scale: 1, offsetX: 0, offsetY: 0 };
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    this.canvas.width = Math.floor(vw * dpr);
    this.canvas.height = Math.floor(vh * dpr);
    this.canvas.style.width = `${vw}px`;
    this.canvas.style.height = `${vh}px`;

    // Cover/fit hybrid so the full arena is always crisp and visible
    const scaleX = vw / CONFIG.worldWidth;
    const scaleY = vh / CONFIG.worldHeight;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (vw - CONFIG.worldWidth * scale) * 0.5;
    const offsetY = (vh - CONFIG.worldHeight * scale) * 0.5;

    this.dpr = dpr;
    this.vw = vw;
    this.vh = vh;
    this.transform = { scale, offsetX, offsetY };
  }

  getWorldTransform() {
    return this.transform;
  }

  render(state) {
    const ctx = this.ctx;
    const w = CONFIG.worldWidth;
    const h = CONFIG.worldHeight;
    const { scale, offsetX, offsetY } = this.transform;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Fill letterbox background with night sky
    ctx.fillStyle = "#060812";
    ctx.fillRect(0, 0, this.vw, this.vh);

    // Apply world transform + screen shake
    const shakeX = state.shake > 0 ? (Math.random() * 2 - 1) * state.shake : 0;
    const shakeY = state.shake > 0 ? (Math.random() * 2 - 1) * state.shake : 0;
    ctx.translate(offsetX + shakeX, offsetY + shakeY);
    ctx.scale(scale, scale);

    // Clip to logical world
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();

    const progress = clamp(state.time / CONFIG.nightDuration, 0, 1);

    this._drawSky(ctx, w, state.world, progress, state.time);
    this._drawConstellations(ctx, state.world.constellations, state.activeConstellationIndex, state.alignment, state.time, state.level, progress);
    if (state.level >= 3) {
      this._drawDecoyConstellations(ctx, state.world.decoyConstellations, state.time);
    }
    this._drawMountains(ctx, w, h, state.world.mountains, progress);
    this._drawDunes(ctx, w, h, progress, state.level >= 2 ? state.time : 0);
    this._drawSandGround(ctx, w, h, state.world);
    this._drawQuicksand(ctx, state.world.quicksand, state.time);
    this._drawNavStones(ctx, state.world.navStones, state.time);
    this._drawAtmosphericMist(ctx, w, h, progress, state.time);
    this._drawWindWisps(ctx, w, state.world.windWisps, state.time);
    this._drawFootprints(ctx, state.world.footprints);
    this._drawDestinationMarker(ctx, state.destination, state.time);

    // Firelight warm ground tint
    this._drawFireGroundGlow(ctx, state.fire, state.time);

    // Y-sorted render list for obstacles, pickups, campfire, player, enemies
    const drawList = [];

    for (const obs of state.world.obstacles) {
      drawList.push({ y: obs.y, draw: () => this._drawObstacle(ctx, obs) });
    }
    for (const p of state.world.pickups) {
      drawList.push({ y: p.y, draw: () => this._drawPickup(ctx, p, state.time) });
    }
    drawList.push({ y: state.fire.y, draw: () => this._drawCampfire(ctx, state.fire, state.time) });
    drawList.push({ y: state.player.y, draw: () => this._drawPlayer(ctx, state.player, state.time) });
    for (const e of state.enemies) {
      drawList.push({ y: e.y, draw: () => this._drawEnemy(ctx, e, state.time) });
    }

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    // Particles
    this._drawParticles(ctx, state.particles);

    // Dynamic darkness mask
    this._drawLightingMask(ctx, state, progress);

    // Draw glowing enemy eyes on top of darkness so predators remain spooky & readable
    this._drawPredatorEyes(ctx, state.enemies, state.fire, state.time);

    // Star-navigation compass indicator hovering around the desert traveler (dims when nav supply is low)
    if (state.mode === "playing" && state.navTarget) {
      const supplyAlpha = state.player.navSupply > 0 ? 0.35 + (state.player.navSupply / 100) * 0.65 : 0.16;
      ctx.save();
      ctx.globalAlpha = supplyAlpha;
      this._drawStarNavigation(ctx, state.player, state.navTarget, state.time);
      ctx.restore();
    }

    // Floating feedback text
    this._drawFloatingTexts(ctx, state.floatingTexts);

    // Low warmth frost vignette
    if (state.player.warmth < 35) {
      const a = clamp((35 - state.player.warmth) / 35, 0, 1) * 0.42;
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.25, w * 0.5, h * 0.5, w * 0.62);
      g.addColorStop(0, "rgba(120, 200, 255, 0)");
      g.addColorStop(1, `rgba(120, 200, 255, ${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle hurt flash
    if (state.hurtFlash > 0) {
      ctx.fillStyle = `rgba(220, 50, 50, ${state.hurtFlash * 0.35})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Periodic sandstorm dust haze overlay (denser in Level 4)
    if (state.sandstorm && state.sandstorm.intensity > 0.01) {
      const hazeMax = state.level === 4 ? 0.34 : 0.24;
      ctx.fillStyle = `rgba(186, 134, 82, ${state.sandstorm.intensity * hazeMax})`;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  _drawSky(ctx, w, world, progress, time) {
    let topColor, botColor;
    if (progress < 0.5) {
      const t = progress * 2;
      topColor = lerpColor(CONFIG.colors.duskSkyTop, CONFIG.colors.midSkyTop, t);
      botColor = lerpColor(CONFIG.colors.duskSkyBottom, CONFIG.colors.midSkyBottom, t);
    } else {
      const t = (progress - 0.5) * 2;
      topColor = lerpColor(CONFIG.colors.midSkyTop, CONFIG.colors.dawnSkyTop, t);
      botColor = lerpColor(CONFIG.colors.midSkyBottom, CONFIG.colors.dawnSkyBottom, t);
    }

    const skyGrad = ctx.createLinearGradient(0, 0, 0, CONFIG.horizonY + 24);
    skyGrad.addColorStop(0, topColor);
    skyGrad.addColorStop(1, botColor);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, CONFIG.horizonY + 34);

    this._drawMilkyWay(ctx, w, progress);
    this._drawStars(ctx, world.stars, progress, time);

    // Shooting star
    if (world.shootingStar) {
      const ss = world.shootingStar;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 245, 210, ${ss.life})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ss.x, ss.y);
      ctx.lineTo(ss.x - ss.vx * 0.14, ss.y - ss.vy * 0.14);
      ctx.stroke();
      ctx.restore();
    }

    this._drawMoon(ctx, w, topColor, progress);
  }

  _drawMilkyWay(ctx, w, progress) {
    const bandAlpha = clamp(1 - Math.max(0, progress - 0.55) * 2.2, 0.08, 1) * 0.14;
    ctx.save();
    ctx.translate(w * 0.52, CONFIG.horizonY * 0.42);
    ctx.rotate(-0.18);
    const mwGrad = ctx.createLinearGradient(0, -42, 0, 42);
    mwGrad.addColorStop(0, "rgba(180, 200, 255, 0)");
    mwGrad.addColorStop(0.5, `rgba(195, 212, 255, ${bandAlpha})`);
    mwGrad.addColorStop(1, "rgba(180, 200, 255, 0)");
    ctx.fillStyle = mwGrad;
    ctx.fillRect(-w * 0.65, -42, w * 1.3, 84);
    ctx.restore();
  }

  _drawStars(ctx, stars, progress, time) {
    const starAlphaBase = clamp(1 - Math.max(0, progress - 0.65) * 2.5, 0.08, 1);
    for (const s of stars) {
      const twinkle = 0.52 + 0.48 * Math.sin(time * s.speed + s.phase);
      ctx.save();
      ctx.globalAlpha = twinkle * starAlphaBase;
      ctx.fillStyle = s.color || "#fff8e4";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();

      // Subtle 4-point sparkle on the brightest stars
      if (s.r > 1.85 && twinkle > 0.78) {
        const len = s.r * 3.1;
        ctx.strokeStyle = s.color || "#fff8e4";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(s.x - len, s.y);
        ctx.lineTo(s.x + len, s.y);
        ctx.moveTo(s.x, s.y - len);
        ctx.lineTo(s.x, s.y + len);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawMoon(ctx, w, maskColor, progress) {
    const moonX = lerp(220, w - 220, progress);
    const moonY = 56 + Math.sin(progress * Math.PI) * -18;
    const moonR = 25;

    ctx.save();
    // Wide atmospheric halo
    const outerHalo = ctx.createRadialGradient(moonX, moonY, moonR * 0.8, moonX, moonY, moonR * 5.2);
    outerHalo.addColorStop(0, "rgba(255, 244, 210, 0.24)");
    outerHalo.addColorStop(0.4, "rgba(180, 200, 255, 0.09)");
    outerHalo.addColorStop(1, "rgba(180, 200, 255, 0)");
    ctx.fillStyle = outerHalo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 5.2, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright glow
    const innerGlow = ctx.createRadialGradient(moonX, moonY, moonR * 0.6, moonX, moonY, moonR * 2.1);
    innerGlow.addColorStop(0, "rgba(255, 248, 224, 0.42)");
    innerGlow.addColorStop(1, "rgba(255, 248, 224, 0)");
    ctx.fillStyle = innerGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Moon disc
    ctx.fillStyle = "#fff2cb";
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle lunar crater details
    ctx.fillStyle = "rgba(210, 190, 145, 0.28)";
    ctx.beginPath();
    ctx.arc(moonX - 8, moonY + 4, 4.2, 0, Math.PI * 2);
    ctx.arc(moonX - 3, moonY - 7, 2.8, 0, Math.PI * 2);
    ctx.arc(moonX - 10, moonY - 6, 2.0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle crescent shadow cutout
    ctx.fillStyle = maskColor;
    ctx.beginPath();
    ctx.arc(moonX + 9.5, moonY - 5.5, moonR * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawConstellations(ctx, constellations, activeIndex, alignment, time, level = 1, progress = 0) {
    if (!constellations || constellations.length === 0) return;
    const visScale = level === 3 ? 0.5 : level === 2 ? 0.65 : 1.0; // Partially hidden in Level 3
    const celestialDrift = lerp(-16, 16, progress); // Gentle night-sky rotation

    for (let i = 0; i < constellations.length; i++) {
      const c = constellations[i];
      const isActive = i === activeIndex;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + i);
      const lineAlpha = (isActive ? 0.25 + (alignment || 0.5) * 0.55 : 0.12) * visScale;
      const starAlpha = (isActive ? 0.6 + (alignment || 0.5) * 0.4 : 0.28) * visScale;

      ctx.save();
      ctx.translate(c.cx + celestialDrift, c.cy);

      // Connecting star-pattern lines
      ctx.strokeStyle = c.color;
      ctx.globalAlpha = lineAlpha;
      ctx.lineWidth = isActive ? 1.8 : 1;
      ctx.beginPath();
      for (const [a, b] of c.links) {
        const sa = c.stars[a];
        const sb = c.stars[b];
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
      }
      ctx.stroke();

      // Constellation star nodes
      ctx.globalAlpha = starAlpha;
      ctx.fillStyle = c.color;
      for (const s of c.stars) {
        const r = isActive ? 2.6 + pulse * 1.1 : 1.6;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle label under active constellation
      if (isActive) {
        ctx.globalAlpha = 0.45 + (alignment || 0.5) * 0.4;
        ctx.font = "600 9px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = c.color;
        ctx.fillText(c.name, 0, 38);
      }
      ctx.restore();
    }
  }

  _drawDecoyConstellations(ctx, decoys, time) {
    if (!decoys) return;
    for (let i = 0; i < decoys.length; i++) {
      const d = decoys[i];
      const shimmer = 0.18 + 0.12 * Math.sin(time * 2.2 + i * 2);
      ctx.save();
      ctx.translate(d.cx, d.cy);
      ctx.strokeStyle = "#b8b0d4";
      ctx.globalAlpha = shimmer;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      for (const [a, b] of d.links) {
        const sa = d.stars[a];
        const sb = d.stars[b];
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#d9d2f2";
      for (const s of d.stars) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawMountains(ctx, w, h, mountains, progress) {
    if (!mountains || mountains.length === 0) return;

    const baseFill = lerpColor("#141222", "#3b2c38", progress);
    const rimColor = lerpColor("rgba(190, 208, 255, 0.24)", "rgba(255, 205, 165, 0.3)", progress);

    ctx.save();
    ctx.fillStyle = baseFill;
    ctx.beginPath();
    ctx.moveTo(0, CONFIG.horizonY + 26);
    for (const pt of mountains) {
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.lineTo(w, CONFIG.horizonY + 26);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Thin moonlit ridge line along distant peaks
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(mountains[0].x, mountains[0].y);
    for (let i = 1; i < mountains.length; i++) {
      ctx.lineTo(mountains[i].x, mountains[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawDuneLayer(ctx, w, h, curves, fillColor, rimColor) {
    ctx.save();
    ctx.fillStyle = fillColor;
    ctx.beginPath();
    ctx.moveTo(0, curves.startY);
    for (const seg of curves.segments) {
      ctx.quadraticCurveTo(seg.cx, seg.cy, seg.x, seg.y);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    if (rimColor) {
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, curves.startY);
      for (const seg of curves.segments) {
        ctx.quadraticCurveTo(seg.cx, seg.cy, seg.x, seg.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawDunes(ctx, w, h, progress, shiftTime = 0) {
    const shiftFar = Math.sin(shiftTime * 0.45) * 18;
    const shiftMid = Math.cos(shiftTime * 0.65) * 24;

    // Far sculpted dune ridge
    this._drawDuneLayer(
      ctx,
      w,
      h,
      {
        startY: CONFIG.horizonY + 18,
        segments: [
          { cx: w * 0.18 + shiftFar, cy: CONFIG.horizonY - 26, x: w * 0.42 + shiftFar * 0.5, y: CONFIG.horizonY + 2 },
          { cx: w * 0.72 - shiftFar, cy: CONFIG.horizonY - 30, x: w, y: CONFIG.horizonY + 6 },
        ],
      },
      lerpColor("#1e1825", "#4c3333", progress),
      lerpColor("rgba(210, 220, 255, 0.16)", "rgba(255, 200, 150, 0.25)", progress)
    );

    // Mid-distance sweeping dune ridge
    this._drawDuneLayer(
      ctx,
      w,
      h,
      {
        startY: CONFIG.horizonY + 22,
        segments: [
          { cx: w * 0.15 + shiftMid, cy: CONFIG.horizonY + 4, x: w * 0.35 + shiftMid * 0.6, y: CONFIG.horizonY + 18 },
          { cx: w * 0.63 - shiftMid, cy: CONFIG.horizonY - 6, x: w, y: CONFIG.horizonY + 20 },
        ],
      },
      lerpColor("#2a1e1d", "#5a3a2f", progress),
      lerpColor("rgba(220, 205, 190, 0.12)", "rgba(255, 195, 140, 0.22)", progress)
    );
  }

  _drawAtmosphericMist(ctx, w, h, progress, time) {
    // Soft horizon haze separating distant mountains from the playable arena
    const hazeColor = progress > 0.6 ? "rgba(235, 155, 110, 0.12)" : "rgba(155, 175, 230, 0.1)";
    const hazeGrad = ctx.createLinearGradient(0, CONFIG.horizonY - 26, 0, CONFIG.horizonY + 58);
    hazeGrad.addColorStop(0, "rgba(0,0,0,0)");
    hazeGrad.addColorStop(0.5, hazeColor);
    hazeGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = hazeGrad;
    ctx.fillRect(0, CONFIG.horizonY - 26, w, 84);

    // Gentle diagonal moonlight shimmer across the upper sand
    const moonX = lerp(220, w - 220, progress);
    const shimmerAlpha = 0.045 + Math.sin(time * 0.8) * 0.01;
    const beamGrad = ctx.createLinearGradient(moonX, 60, moonX, h * 0.72);
    beamGrad.addColorStop(0, `rgba(255, 245, 210, ${shimmerAlpha})`);
    beamGrad.addColorStop(1, "rgba(255, 245, 210, 0)");
    ctx.save();
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(moonX - 30, 60);
    ctx.lineTo(moonX + 30, 60);
    ctx.lineTo(moonX + 240, h * 0.72);
    ctx.lineTo(moonX - 240, h * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawWindWisps(ctx, w, windWisps, time) {
    if (!windWisps) return;
    ctx.save();
    ctx.lineCap = "round";
    for (const wisp of windWisps) {
      const x = ((wisp.x + time * wisp.speed) % (w + wisp.len * 2)) - wisp.len;
      const y = wisp.y + Math.sin(time * 1.4 + wisp.phase) * 4;
      const g = ctx.createLinearGradient(x, y, x + wisp.len, y);
      g.addColorStop(0, "rgba(245, 215, 180, 0)");
      g.addColorStop(0.5, `rgba(245, 215, 180, ${wisp.alpha})`);
      g.addColorStop(1, "rgba(245, 215, 180, 0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = wisp.thickness;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + wisp.len * 0.5, y - 5, x + wisp.len, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawSandGround(ctx, w, h, world) {
    const sandGrad = ctx.createLinearGradient(0, CONFIG.horizonY, 0, h);
    sandGrad.addColorStop(0, "#31231e");
    sandGrad.addColorStop(0.5, CONFIG.colors.sandBase);
    sandGrad.addColorStop(1, CONFIG.colors.sandDark);
    ctx.fillStyle = sandGrad;
    ctx.fillRect(0, CONFIG.horizonY + 14, w, h - CONFIG.horizonY);

    // Subtle sand ripples
    ctx.lineWidth = 2;
    for (const r of world.ripples) {
      ctx.strokeStyle = `rgba(255, 200, 145, ${r.alpha})`;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.quadraticCurveTo(r.x + r.width * 0.5, r.y - r.curve, r.x + r.width, r.y);
      ctx.stroke();
    }
  }

  _drawQuicksand(ctx, quicksand, time) {
    if (!quicksand) return;
    for (const q of quicksand) {
      ctx.save();
      ctx.translate(q.x, q.y);
      const grad = ctx.createRadialGradient(0, 0, q.radius * 0.1, 0, 0, q.radius);
      grad.addColorStop(0, "rgba(24, 15, 11, 0.72)");
      grad.addColorStop(0.65, "rgba(62, 42, 28, 0.5)");
      grad.addColorStop(1, "rgba(62, 42, 28, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, q.radius, q.radius * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();

      // Slowly rotating concentric swirl rings
      ctx.strokeStyle = "rgba(195, 145, 95, 0.22)";
      ctx.lineWidth = 1.6;
      const swirl = (time * 1.1 + q.phase) % 1;
      for (let i = 0; i < 2; i++) {
        const r = q.radius * (0.28 + ((swirl + i * 0.5) % 1) * 0.6);
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.62, 0, 0, Math.PI * 1.6);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawNavStones(ctx, navStones, time) {
    if (!navStones) return;
    for (const s of navStones) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
      ctx.save();
      ctx.translate(s.x, s.y);
      // Ground shadow
      ctx.fillStyle = "rgba(0,0,0,0.42)";
      ctx.beginPath();
      ctx.ellipse(3, 8, 16, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stone monolith
      ctx.fillStyle = s.activated ? "#435361" : "#564f57";
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.lineTo(-7, -18);
      ctx.lineTo(0, -24);
      ctx.lineTo(7, -18);
      ctx.lineTo(10, 6);
      ctx.closePath();
      ctx.fill();

      // Glowing carved rune
      ctx.strokeStyle = s.activated ? "rgba(155, 231, 255, 0.3)" : `rgba(155, 231, 255, ${0.45 + pulse * 0.5})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(-4, -8);
      ctx.lineTo(0, 0);
      ctx.lineTo(4, -8);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawFootprints(ctx, footprints) {
    for (const fp of footprints) {
      ctx.fillStyle = `rgba(18, 11, 9, ${fp.life * 0.25})`;
      ctx.beginPath();
      ctx.ellipse(fp.x, fp.y, 4, 2.3, fp.angle, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawDestinationMarker(ctx, destination, time) {
    if (!destination) return;
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
    const r = 18 + pulse * 10;

    ctx.save();
    ctx.strokeStyle = destination.color || "#ffd97d";
    ctx.globalAlpha = 0.25 + (1 - pulse) * 0.35;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(destination.x, destination.y + 4, r, r * 0.52, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Inner diamond marker
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(destination.x, destination.y - 6);
    ctx.lineTo(destination.x + 6, destination.y + 4);
    ctx.lineTo(destination.x, destination.y + 12);
    ctx.lineTo(destination.x - 6, destination.y + 4);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  _drawStarNavigation(ctx, player, target, time) {
    const dx = target.x - player.x;
    const dy = target.y - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 85) return; // Hide when already close to the target

    const ang = Math.atan2(dy, dx);
    const orbitR = 38 + Math.sin(time * 4) * 2.5;
    const sx = player.x + Math.cos(ang) * orbitR;
    const sy = player.y + Math.sin(ang) * orbitR;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);

    // Subtle directional chevron glow
    ctx.shadowColor = target.color || "#ffe7a3";
    ctx.shadowBlur = 10;
    ctx.fillStyle = target.color || "#ffe7a3";
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();

    // Tiny trailing 4-point star sparkle
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fffaf0";
    ctx.beginPath();
    ctx.arc(-6, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawFireGroundGlow(ctx, fire, time) {
    const radius = getFireLightRadius(fire, time);
    if (radius <= 0) return;
    const g = ctx.createRadialGradient(fire.x, fire.y, 8, fire.x, fire.y, radius * 1.12);
    g.addColorStop(0, "rgba(255, 165, 65, 0.36)");
    g.addColorStop(0.45, "rgba(220, 110, 40, 0.14)");
    g.addColorStop(1, "rgba(220, 110, 40, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fire.x, fire.y, radius * 1.12, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawCampfire(ctx, fire, time) {
    const fuelRatio = clamp(fire.fuel / CONFIG.fire.maxFuel, 0, 1);

    // Shadow / ash ring
    ctx.fillStyle = "rgba(10, 6, 4, 0.6)";
    ctx.beginPath();
    ctx.ellipse(fire.x, fire.y + 5, 28, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pulsing warm ember halo on the sand around the stone ring
    if (fuelRatio > 0.05) {
      const emberAlpha = (0.14 + 0.06 * Math.sin(time * 7)) * fuelRatio;
      ctx.fillStyle = `rgba(255, 130, 35, ${emberAlpha})`;
      ctx.beginPath();
      ctx.ellipse(fire.x, fire.y + 4, 34, 19, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stone circle
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = fire.x + Math.cos(a) * 21;
      const sy = fire.y + Math.sin(a) * 11 + 2;
      ctx.fillStyle = i % 2 === 0 ? "#5a5050" : "#494040";
      ctx.beginPath();
      ctx.ellipse(sx, sy, 6.5, 4.5, a, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crossed logs
    ctx.save();
    ctx.translate(fire.x, fire.y + 2);
    ctx.strokeStyle = "#6c4327";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-14, 5);
    ctx.lineTo(14, -4);
    ctx.moveTo(-12, -5);
    ctx.lineTo(13, 6);
    ctx.stroke();
    ctx.restore();

    // Flame tongues
    if (fuelRatio > 0.01) {
      const flameH = lerp(10, 36, fuelRatio) + Math.sin(time * 16) * 3;
      const flameW = lerp(7, 17, fuelRatio);

      // Outer orange
      ctx.fillStyle = "#ff7a18";
      ctx.beginPath();
      ctx.moveTo(fire.x - flameW, fire.y + 2);
      ctx.quadraticCurveTo(fire.x - flameW * 0.4, fire.y - flameH * 0.85, fire.x + Math.sin(time * 12) * 3, fire.y - flameH);
      ctx.quadraticCurveTo(fire.x + flameW * 0.5, fire.y - flameH * 0.8, fire.x + flameW, fire.y + 2);
      ctx.closePath();
      ctx.fill();

      // Inner yellow
      ctx.fillStyle = "#ffd95e";
      ctx.beginPath();
      ctx.moveTo(fire.x - flameW * 0.55, fire.y + 2);
      ctx.quadraticCurveTo(fire.x, fire.y - flameH * 0.72, fire.x + Math.cos(time * 14) * 2, fire.y - flameH * 0.72);
      ctx.quadraticCurveTo(fire.x + flameW * 0.35, fire.y - flameH * 0.45, fire.x + flameW * 0.55, fire.y + 2);
      ctx.closePath();
      ctx.fill();
    }

    // Small diegetic fuel arc under the campfire
    ctx.save();
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(fire.x, fire.y + 3, 30, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();

    ctx.strokeStyle = fuelRatio > 0.3 ? "#f7a23b" : "#ef4444";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(
      fire.x,
      fire.y + 3,
      30,
      Math.PI * 0.15,
      Math.PI * 0.15 + Math.PI * 0.7 * fuelRatio
    );
    ctx.stroke();
    ctx.restore();
  }

  _drawObstacle(ctx, obs) {
    // Ground shadow
    ctx.fillStyle = "rgba(10, 6, 8, 0.42)";
    ctx.beginPath();
    ctx.ellipse(obs.x + 6, obs.y + 8, obs.radius * 1.1, obs.radius * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    if (obs.type === "rock") {
      ctx.fillStyle = "#524847";
      ctx.beginPath();
      ctx.ellipse(obs.x, obs.y - 2, obs.radius, obs.radius * 0.72, 0.12 * obs.variant, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#6e615d";
      ctx.beginPath();
      ctx.ellipse(obs.x - obs.radius * 0.25, obs.y - obs.radius * 0.25, obs.radius * 0.48, obs.radius * 0.28, -0.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Saguaro cactus
      ctx.fillStyle = "#2d5a40";
      ctx.strokeStyle = "#1c3b29";
      ctx.lineWidth = 1.5;

      // Arms
      ctx.beginPath();
      ctx.roundRect(obs.x - 16, obs.y - 26, 8, 16, 4);
      ctx.roundRect(obs.x - 16, obs.y - 16, 16, 7, 3);
      if (obs.variant !== 1) {
        ctx.roundRect(obs.x + 8, obs.y - 31, 8, 19, 4);
        ctx.roundRect(obs.x, obs.y - 19, 16, 7, 3);
      }
      ctx.fill();

      // Main trunk
      ctx.beginPath();
      ctx.roundRect(obs.x - 7, obs.y - 40, 14, 46, 7);
      ctx.fill();
      ctx.stroke();

      // Highlight stripe
      ctx.fillStyle = "rgba(130, 195, 145, 0.22)";
      ctx.fillRect(obs.x - 3, obs.y - 36, 3, 38);
    }
  }

  _drawPickup(ctx, p, time) {
    const bob = Math.sin(time * 3.5 + p.bobPhase) * 3;
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 8, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(p.x, p.y + bob);

    if (p.type === "wood") {
      // Subtle warm outline glow
      ctx.fillStyle = "rgba(255, 190, 110, 0.16)";
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#8a5a36";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-9, 4);
      ctx.lineTo(9, -4);
      ctx.moveTo(-7, -5);
      ctx.lineTo(8, 5);
      ctx.stroke();

      ctx.strokeStyle = "#b57c4f";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-7, 3);
      ctx.lineTo(7, -3);
      ctx.stroke();
    } else if (p.type === "water") {
      ctx.fillStyle = "rgba(79, 195, 247, 0.2)";
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#4fc3f7";
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.bezierCurveTo(9, -1, 9, 9, 0, 10);
      ctx.bezierCurveTo(-9, 9, -9, -1, 0, -10);
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.beginPath();
      ctx.ellipse(-3, 2, 2, 4, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Desert berry
      ctx.fillStyle = "rgba(224, 90, 122, 0.22)";
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#e05a7a";
      ctx.beginPath();
      ctx.arc(-4, 2, 4.5, 0, Math.PI * 2);
      ctx.arc(4, 2, 4.5, 0, Math.PI * 2);
      ctx.arc(0, -4, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawPlayer(ctx, p, time) {
    const bob = Math.sin(p.walkPhase) * 2.2;
    const blink = p.invulnTimer > 0 && Math.floor(time * 18) % 2 === 0;

    // Shadow
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 12, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Torch swing arc
    if (p.torchTimer > 0) {
      const t = 1 - p.torchTimer / CONFIG.player.torchDuration;
      const start = p.torchAngle - CONFIG.player.torchArc * 0.5;
      const end = p.torchAngle + CONFIG.player.torchArc * 0.5;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 200, 90, ${(1 - t) * 0.85})`;
      ctx.lineWidth = 18 * (1 - t * 0.5);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(p.x, p.y, CONFIG.player.torchRange - 12, start, end);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, p.y + bob);
    if (blink) ctx.globalAlpha = 0.55;

    // Striding feet animation
    const moving = Math.hypot(p.vx, p.vy) > 15;
    const stride = moving ? Math.sin(p.walkPhase) * 4.5 : 0;
    ctx.fillStyle = "#2b1c17";
    ctx.beginPath();
    ctx.ellipse(-4, 10 + stride * 0.6, 3.2, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(4, 10 - stride * 0.6, 3.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trailing billowing desert scarf
    const sway = Math.sin(p.cloakSway || time * 3) * (moving ? 5.5 : 2.2);
    const backX = -Math.cos(p.facing) * 14;
    const backY = -Math.sin(p.facing) * 7;
    ctx.strokeStyle = "#e8c48d";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.quadraticCurveTo(backX * 0.6, -2 + sway * 0.5, backX, 2 + sway);
    ctx.stroke();

    // Traveler cloak
    ctx.fillStyle = "#a84432";
    ctx.beginPath();
    ctx.moveTo(-11, 10);
    ctx.quadraticCurveTo(-13, -4, 0, -10);
    ctx.quadraticCurveTo(13, -4, 11, 10);
    ctx.closePath();
    ctx.fill();

    // Scarf
    ctx.fillStyle = "#e8c48d";
    ctx.beginPath();
    ctx.ellipse(0, -4, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = "#f2c6a0";
    ctx.beginPath();
    ctx.arc(0, -12, 7.5, 0, Math.PI * 2);
    ctx.fill();

    // Desert hood/hat
    ctx.fillStyle = "#5c3b2c";
    ctx.beginPath();
    ctx.ellipse(0, -16, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -16, 6.5, Math.PI, 0);
    ctx.fill();

    // Torch held toward facing direction
    const tx = Math.cos(p.facing) * 16;
    const ty = Math.sin(p.facing) * 12 - 2;
    ctx.strokeStyle = "#6e472b";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.fillStyle = "#ffae42";
    ctx.beginPath();
    ctx.arc(tx, ty - 2, 4.5 + Math.sin(time * 20) * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff5c2";
    ctx.beginPath();
    ctx.arc(tx, ty - 2, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawEnemy(ctx, e, time) {
    // Shadow
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + 8, e.radius * 1.1, e.radius * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(e.x, e.y);
    const wiggle = Math.sin(time * 12 + e.wobble) * 1.5;

    if (e.type === "scorpion") {
      ctx.fillStyle = e.hitFlash > 0 ? "#ffffff" : "#8b4b38";
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tail curled up
      ctx.strokeStyle = e.hitFlash > 0 ? "#ffffff" : "#a85a40";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-8, -1);
      ctx.quadraticCurveTo(-16, -12 + wiggle, -6, -16);
      ctx.stroke();

      // Pincers
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(8, -3);
      ctx.lineTo(15, -7 + wiggle);
      ctx.moveTo(8, 3);
      ctx.lineTo(15, 7 - wiggle);
      ctx.stroke();
    } else if (e.type === "snake") {
      // Sidewinder serpentine body
      ctx.strokeStyle = e.hitFlash > 0 ? "#ffffff" : "#9a8248";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-16, wiggle * 1.4);
      ctx.quadraticCurveTo(-8, -8 - wiggle, 0, 0);
      ctx.quadraticCurveTo(8, 8 + wiggle, 12, -2);
      ctx.stroke();

      // Snake head
      ctx.fillStyle = e.hitFlash > 0 ? "#ffffff" : "#bfa256";
      ctx.beginPath();
      ctx.ellipse(13, -2, 5, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tiny forked tongue flicker
      if (Math.sin(time * 14 + e.wobble) > 0.5) {
        ctx.strokeStyle = "#e85d5d";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(17, -2);
        ctx.lineTo(22, -2);
        ctx.stroke();
      }
    } else {
      // Shadow Jackal
      ctx.fillStyle = e.hitFlash > 0 ? "#ffffff" : "#1c1826";
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pointed ears
      ctx.beginPath();
      ctx.moveTo(6, -6);
      ctx.lineTo(10, -16 + wiggle * 0.5);
      ctx.lineTo(14, -6);
      ctx.fill();

      // Tail
      ctx.strokeStyle = e.hitFlash > 0 ? "#ffffff" : "#2a2338";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(-22, -4 + wiggle);
      ctx.stroke();
    }

    // Health bar when damaged
    if (e.hp < e.maxHp) {
      const ratio = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(-12, -24, 24, 3.5);
      ctx.fillStyle = "#e85d5d";
      ctx.fillRect(-12, -24, 24 * ratio, 3.5);
    }

    ctx.restore();
  }

  _drawParticles(ctx, particles) {
    for (const pt of particles) {
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawLightingMask(ctx, state, progress) {
    const lctx = this.lightCtx;
    const w = CONFIG.worldWidth;
    const h = CONFIG.worldHeight;

    // Darkness peaks at midnight, lifts toward dawn, and thickens slightly in sandstorms
    const nightCurve = Math.sin(progress * Math.PI);
    const stormDark = state.sandstorm ? state.sandstorm.intensity * 0.09 : 0;
    const maxDarkness = clamp(lerp(0.56, 0.84, nightCurve) + stormDark, 0.5, 0.92);

    lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, w, h);
    lctx.fillStyle = `rgba(6, 8, 22, ${maxDarkness})`;
    lctx.fillRect(0, 0, w, h);

    // Cut out warm light holes
    lctx.globalCompositeOperation = "destination-out";

    // Campfire cutout
    const fireR = getFireLightRadius(state.fire, state.time);
    if (fireR > 0) {
      const g = lctx.createRadialGradient(state.fire.x, state.fire.y, fireR * 0.12, state.fire.x, state.fire.y, fireR * 1.25);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(0.55, "rgba(0,0,0,0.75)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(state.fire.x, state.fire.y, fireR * 1.25, 0, Math.PI * 2);
      lctx.fill();
    }

    // Player torch cutout
    const p = state.player;
    const torchR = 115;
    const pg = lctx.createRadialGradient(p.x, p.y, 14, p.x, p.y, torchR);
    pg.addColorStop(0, "rgba(0,0,0,0.95)");
    pg.addColorStop(0.6, "rgba(0,0,0,0.55)");
    pg.addColorStop(1, "rgba(0,0,0,0)");
    lctx.fillStyle = pg;
    lctx.beginPath();
    lctx.arc(p.x, p.y, torchR, 0, Math.PI * 2);
    lctx.fill();

    // Soft sky visibility so moon/stars always shine clearly
    const sg = lctx.createLinearGradient(0, 0, 0, CONFIG.horizonY + 45);
    sg.addColorStop(0, "rgba(0,0,0,0.95)");
    sg.addColorStop(1, "rgba(0,0,0,0)");
    lctx.fillStyle = sg;
    lctx.fillRect(0, 0, w, CONFIG.horizonY + 45);

    ctx.drawImage(this.lightCanvas, 0, 0);
  }

  _drawPredatorEyes(ctx, enemies, fire, time) {
    const pulse = 0.75 + 0.25 * Math.sin(time * 9);
    for (const e of enemies) {
      if (e.type !== "jackal") continue;
      const dx = Math.cos(e.facing) * 10;
      const dy = Math.sin(e.facing) * 5;
      ctx.fillStyle = `rgba(255, 220, 90, ${pulse})`;
      ctx.beginPath();
      ctx.arc(e.x + dx - 3, e.y + dy - 4, 2.2, 0, Math.PI * 2);
      ctx.arc(e.x + dx + 3, e.y + dy - 4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawFloatingTexts(ctx, texts) {
    ctx.save();
    ctx.font = "bold 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const ft of texts) {
      const alpha = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
