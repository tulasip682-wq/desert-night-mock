import { CONFIG } from "./config.js";
import { formatTime } from "./utils.js";
import { SoundManager } from "./audio.js";
import { InputHandler } from "./input.js";
import { Renderer } from "./renderer.js";
import { DesertNightGame } from "./game.js";

// DOM references
const canvas = document.getElementById("game-canvas");
const hud = document.getElementById("hud");
const controlsHint = document.getElementById("controls-hint");

const barHp = document.getElementById("bar-hp");
const barWarmth = document.getElementById("bar-warmth");
const barThirst = document.getElementById("bar-thirst");
const barStamina = document.getElementById("bar-stamina");
const barNav = document.getElementById("bar-nav");
const valHp = document.getElementById("val-hp");
const valWarmth = document.getElementById("val-warmth");
const valThirst = document.getElementById("val-thirst");
const valStamina = document.getElementById("val-stamina");
const valNav = document.getElementById("val-nav");
const valWood = document.getElementById("val-wood");
const valConstellations = document.getElementById("val-constellations");
const valScore = document.getElementById("val-score");
const phaseLabel = document.getElementById("phase-label");
const dawnFill = document.getElementById("dawn-fill");
const clockLabel = document.getElementById("clock-label");
const navLabel = document.getElementById("nav-label");

const overlayMenu = document.getElementById("overlay-menu");
const overlayPause = document.getElementById("overlay-pause");
const overlayEnd = document.getElementById("overlay-end");

const bestScoreWrap = document.getElementById("best-score-wrap");
const bestScoreEl = document.getElementById("best-score");

const endEyebrow = document.getElementById("end-eyebrow");
const endTitle = document.getElementById("end-title");
const endSubtitle = document.getElementById("end-subtitle");
const endTime = document.getElementById("end-time");
const endScore = document.getElementById("end-score");
const endBest = document.getElementById("end-best");
const endKills = document.getElementById("end-kills");
const endRating = document.getElementById("end-rating");
const endResources = document.getElementById("end-resources");

const btnStart = document.getElementById("btn-start");
const btnPause = document.getElementById("btn-pause");
const btnMute = document.getElementById("btn-mute");
const btnResume = document.getElementById("btn-resume");
const btnRestartPause = document.getElementById("btn-restart-pause");
const btnRestart = document.getElementById("btn-restart");
const btnNextLevel = document.getElementById("btn-next-level");
const btnEndless = document.getElementById("btn-endless");
const btnMenuPause = document.getElementById("btn-menu-pause");
const btnMenuEnd = document.getElementById("btn-menu-end");
const levelButtons = Array.from(document.querySelectorAll(".lvl-btn"));

function renderLevelSelect() {
  for (const btn of levelButtons) {
    const lvl = Number(btn.dataset.level);
    const unlocked = lvl <= game.unlockedLevel;
    const completed = game.completedLevels.has(lvl);
    btn.disabled = !unlocked;
    btn.classList.toggle("active", lvl === game.level);
    btn.classList.toggle("completed", completed);
    btn.textContent = !unlocked ? `🔒 ${lvl}` : completed ? `✓ ${lvl}` : `${lvl}`;
  }
}

// Instantiate core modules
const audio = new SoundManager();
const renderer = new Renderer(canvas);
const input = new InputHandler(canvas, () => renderer.getWorldTransform());

const game = new DesertNightGame(renderer, input, audio, {
  onHudUpdate(data) {
    barHp.style.width = `${data.hp}%`;
    barWarmth.style.width = `${data.warmth}%`;
    barThirst.style.width = `${data.thirst}%`;
    barStamina.style.width = `${data.stamina}%`;
    barNav.style.width = `${data.navSupply}%`;
    valHp.textContent = String(data.hp);
    valWarmth.textContent = String(data.warmth);
    valThirst.textContent = String(data.thirst);
    valStamina.textContent = String(data.stamina);
    valNav.textContent = String(data.navSupply);
    valWood.textContent = String(data.wood);
    valConstellations.textContent = `${data.constellationsFound}/${data.constellationsGoal}`;
    valScore.textContent = String(data.score);

    phaseLabel.textContent = data.phaseName;
    dawnFill.style.width = `${data.progress * 100}%`;
    clockLabel.textContent = data.endless
      ? `${formatTime(data.time)} · ENDLESS`
      : `${formatTime(data.time)} / ${formatTime(CONFIG.nightDuration)}`;
    navLabel.textContent = `🧭 ${data.navHint}`;
  },

  onModeChange(mode, summary) {
    overlayMenu.classList.toggle("hidden", mode !== "menu");
    overlayPause.classList.toggle("hidden", mode !== "paused");
    overlayEnd.classList.toggle("hidden", mode !== "gameover" && mode !== "victory");

    const showHud = mode === "playing" || mode === "paused";
    hud.classList.toggle("hidden", !showHud);
    controlsHint.classList.toggle("hidden", mode !== "playing");

    if (mode === "victory") {
      endEyebrow.textContent = summary.level >= 7 ? "THE LAST STAR · FINAL VICTORY" : `LEVEL ${summary.level} COMPLETE`;
      endTitle.textContent =
        summary.level === 1
          ? "First Crossing Done!"
          : summary.level === 2
          ? "Dunes Conquered!"
          : summary.level === 3
          ? "Veil Pierced!"
          : summary.level === 4
          ? "Tempest Survived!"
          : summary.level === 5
          ? "Ruins Cleared!"
          : summary.level === 6
          ? "Oasis Conquered!"
          : "Journey Complete!";
      endSubtitle.textContent =
        summary.level < 7
          ? "A harder desert night awaits ahead."
          : "You followed the Last Star through all seven desert nights!";
      btnNextLevel.classList.toggle("hidden", summary.level >= 7);
      btnEndless.classList.remove("hidden");
    } else if (mode === "gameover") {
      btnNextLevel.classList.add("hidden");
      endEyebrow.textContent = "CLAIMED BY THE DUNES";
      endTitle.textContent = "Night Fell";
      if (summary.coldDeath) {
        endSubtitle.textContent = "The desert cold claimed you away from the fire.";
      } else if (summary.thirstDeath) {
        endSubtitle.textContent = "Dehydration took its toll before dawn.";
      } else if (summary.fireDead) {
        endSubtitle.textContent = "The campfire died before first light.";
      } else {
        endSubtitle.textContent = "The creatures of the dunes overwhelmed you.";
      }
      btnEndless.classList.add("hidden");
    }

    if (mode === "gameover" || mode === "victory") {
      endTime.textContent = formatTime(summary.time);
      endScore.textContent = String(summary.score);
      endBest.textContent = String(summary.bestScore);
      endKills.textContent = String(summary.kills);
      endRating.textContent = summary.rating || "B";
      endResources.textContent = String(summary.resourcesCollected || 0);
    }

    if (summary.bestScore > 0) {
      bestScoreWrap.hidden = false;
      bestScoreEl.textContent = String(summary.bestScore);
    }
    renderLevelSelect();
  },

  onMuteChange(muted) {
    btnMute.textContent = muted ? "🔇" : "🔊";
  },
});

// Show stored best score & unlocked levels on title screen
if (game.bestScore > 0) {
  bestScoreWrap.hidden = false;
  bestScoreEl.textContent = String(game.bestScore);
}
renderLevelSelect();

for (const btn of levelButtons) {
  btn.addEventListener("click", () => {
    const lvl = Number(btn.dataset.level);
    if (lvl <= game.unlockedLevel) {
      game.level = lvl;
      renderLevelSelect();
    }
  });
}

// UI bindings
btnStart.addEventListener("click", () => game.start());
btnPause.addEventListener("click", () => game.togglePause());
btnResume.addEventListener("click", () => game.togglePause());
btnRestartPause.addEventListener("click", () => game.start());
btnRestart.addEventListener("click", () => game.start());
btnNextLevel.addEventListener("click", () => game.startNextLevel());
btnEndless.addEventListener("click", () => game.continueEndless());
btnMenuPause.addEventListener("click", () => game.returnToMenu());
btnMenuEnd.addEventListener("click", () => game.returnToMenu());
btnMute.addEventListener("click", () => {
  audio.unlock();
  btnMute.textContent = audio.toggleMute() ? "🔇" : "🔊";
});

window.addEventListener("resize", () => renderer.resize());

// Start animation loop
game.startLoop();
