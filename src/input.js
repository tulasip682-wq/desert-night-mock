/**
 * Handles keyboard and pointer input mapped to logical world coordinates.
 */
export class InputHandler {
  constructor(canvas, getWorldTransform) {
    this.canvas = canvas;
    this.getWorldTransform = getWorldTransform;

    this.keys = new Set();
    this.pointer = { x: 640, y: 360, active: false, down: false };

    this._swingQueued = false;
    this._dashQueued = false;
    this._stokeQueued = false;
    this._pauseQueued = false;
    this._muteQueued = false;

    this._onKeyDown = (e) => {
      const code = e.code;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
        e.preventDefault();
      }

      const wasDown = this.keys.has(code);
      this.keys.add(code);

      if (!wasDown) {
        if (code === "Space") this._swingQueued = true;
        if (code === "ShiftLeft" || code === "ShiftRight") this._dashQueued = true;
        if (code === "KeyE") this._stokeQueued = true;
        if (code === "KeyP" || code === "Escape") this._pauseQueued = true;
        if (code === "KeyM") this._muteQueued = true;
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onPointerMove = (e) => {
      const pt = this._toWorld(e.clientX, e.clientY);
      this.pointer.x = pt.x;
      this.pointer.y = pt.y;
      this.pointer.active = true;
    };

    this._onPointerDown = (e) => {
      if (e.button !== 0) return;
      const pt = this._toWorld(e.clientX, e.clientY);
      this.pointer.x = pt.x;
      this.pointer.y = pt.y;
      this.pointer.active = true;
      this.pointer.down = true;
      this._swingQueued = true;
    };

    this._onPointerUp = () => {
      this.pointer.down = false;
    };

    this._onBlur = () => {
      this.keys.clear();
      this.pointer.down = false;
    };

    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("blur", this._onBlur);
    canvas.addEventListener("pointermove", this._onPointerMove);
    canvas.addEventListener("pointerdown", this._onPointerDown);
    window.addEventListener("pointerup", this._onPointerUp);
  }

  _toWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { scale, offsetX, offsetY } = this.getWorldTransform();
    return {
      x: (sx - offsetX) / scale,
      y: (sy - offsetY) / scale,
    };
  }

  getMoveVector() {
    let x = 0;
    let y = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    const len = Math.hypot(x, y);
    if (len > 0) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  isWalkModifierHeld() {
    return this.keys.has("ControlLeft") || this.keys.has("ControlRight") || this.keys.has("KeyC");
  }

  consumeSwing() {
    const v = this._swingQueued;
    this._swingQueued = false;
    return v;
  }

  consumeDash() {
    const v = this._dashQueued;
    this._dashQueued = false;
    return v;
  }

  consumeStoke() {
    const v = this._stokeQueued;
    this._stokeQueued = false;
    return v;
  }

  consumePause() {
    const v = this._pauseQueued;
    this._pauseQueued = false;
    return v;
  }

  consumeMute() {
    const v = this._muteQueued;
    this._muteQueued = false;
    return v;
  }

  destroy() {
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    window.removeEventListener("blur", this._onBlur);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    window.removeEventListener("pointerup", this._onPointerUp);
  }
}
