// input.js — Unified input: keyboard (rebindable), touch (virtual stick +
// buttons), and Gamepad API (sticks, triggers, buttons). Games poll state
// each fixed step; edge detection via pressed(). destroy() removes listeners.
export const DEFAULT_BINDINGS = {
  up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD',
  action1: 'KeyJ', action2: 'KeyK', action3: 'KeyL', action4: 'Space',
  pause: 'Escape', confirm: 'Enter',
};

export function createInput({ canvas, bindings = {} } = {}) {
  const binds = { ...DEFAULT_BINDINGS, ...bindings };
  const keys = new Set();
  const pressedSet = new Set();
  const listeners = [];
  let touchStick = { x: 0, y: 0, active: false, id: null, ox: 0, oy: 0 };
  let touchButtons = new Set();
  let touchBtnPressed = new Set();
  let gamepadIndex = null;
  let padPrev = [];

  function on(el, type, fn, opts) {
    el.addEventListener(type, fn, opts);
    listeners.push([el, type, fn, opts]);
  }

  function keyHandler(e) {
    if (e.type === 'keydown') {
      if (!e.repeat) pressedSet.add(e.code);
      keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
    } else {
      keys.delete(e.code);
    }
  }
  on(window, 'keydown', keyHandler);
  on(window, 'keyup', keyHandler);
  on(window, 'blur', () => { keys.clear(); pressedSet.clear(); });

  // Touch: left half = virtual stick, right half = action buttons handled
  // by the game via touchButtons (games draw their own buttons and call
  // input.touchButton(name, down)). The stick is drawn by the game with
  // input.drawStick(ctx).
  function touchPos(t) {
    const r = canvas.getBoundingClientRect();
    return { x: t.clientX - r.left, y: t.clientY - r.top, w: r.width, h: r.height };
  }
  function onTouchStart(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const p = touchPos(t);
      if (p.x < p.w * 0.45 && touchStick.id === null) {
        touchStick = { x: 0, y: 0, active: true, id: t.identifier, ox: p.x, oy: p.y };
      }
    }
  }
  function onTouchMove(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === touchStick.id) {
        const p = touchPos(t);
        const dx = p.x - touchStick.ox, dy = p.y - touchStick.oy;
        const len = Math.hypot(dx, dy) || 1;
        const max = 48;
        const cl = Math.min(len, max);
        touchStick.x = (dx / len) * (cl / max);
        touchStick.y = (dy / len) * (cl / max);
      }
    }
  }
  function onTouchEnd(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === touchStick.id) {
        touchStick = { x: 0, y: 0, active: false, id: null, ox: 0, oy: 0 };
      }
    }
  }
  on(canvas, 'touchstart', onTouchStart, { passive: false });
  on(canvas, 'touchmove', onTouchMove, { passive: false });
  on(canvas, 'touchend', onTouchEnd, { passive: false });
  on(canvas, 'touchcancel', onTouchEnd, { passive: false });

  function onPadConnected(e) { gamepadIndex = e.gamepad.index; }
  function onPadDisconnected(e) { if (gamepadIndex === e.gamepad.index) gamepadIndex = null; }
  on(window, 'gamepadconnected', onPadConnected);
  on(window, 'gamepaddisconnected', onPadDisconnected);

  function pad() {
    if (gamepadIndex === null) return null;
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      return pads[gamepadIndex] || null;
    } catch (e) { return null; }
  }

  const api = {
    bindings: binds,
    keys,
    // Edge-triggered: true only on the frame the key went down.
    pressed(code) { return pressedSet.has(code); },
    actionPressed(action) {
      const code = binds[action];
      return code ? pressedSet.has(code) : false;
    },
    actionDown(action) {
      const code = binds[action];
      return code ? keys.has(code) : false;
    },
    // Axis -1..1 for movement. Keyboard + stick + gamepad combined.
    axisX() {
      let x = 0;
      if (keys.has(binds.left) || keys.has('ArrowLeft')) x -= 1;
      if (keys.has(binds.right) || keys.has('ArrowRight')) x += 1;
      if (touchStick.active) x += touchStick.x;
      const p = pad();
      if (p && p.axes[0] !== undefined) x += Math.abs(p.axes[0]) > 0.15 ? p.axes[0] : 0;
      return Math.max(-1, Math.min(1, x));
    },
    axisY() {
      let y = 0;
      if (keys.has(binds.up) || keys.has('ArrowUp')) y -= 1;
      if (keys.has(binds.down) || keys.has('ArrowDown')) y += 1;
      if (touchStick.active) y += touchStick.y;
      const p = pad();
      if (p && p.axes[1] !== undefined) y += Math.abs(p.axes[1]) > 0.15 ? p.axes[1] : 0;
      return Math.max(-1, Math.min(1, y));
    },
    stick() { return touchStick; },
    // Games call this from their own touch-button hit tests.
    touchButton(name, down) {
      if (down) { if (!touchButtons.has(name)) touchBtnPressed.add(name); touchButtons.add(name); }
      else touchButtons.delete(name);
      // Bridge: let games' existing keyboard logic respond to the shell's
      // touch D-pad/buttons. Mirror the bound key code (and the Arrow key
      // for directions) into the keyboard pressed/held sets, so a tap on
      // the on-screen A button is indistinguishable from pressing its key.
      const code = binds[name];
      const extra = name === 'left' ? 'ArrowLeft' : name === 'right' ? 'ArrowRight' : name === 'up' ? 'ArrowUp' : name === 'down' ? 'ArrowDown' : null;
      for (const c of [code, extra]) {
        if (!c) continue;
        if (down) { if (!keys.has(c)) pressedSet.add(c); keys.add(c); }
        else keys.delete(c);
      }
    },
    touchDown(name) { return touchButtons.has(name); },
    touchPressed(name) { return touchBtnPressed.has(name); },
    // Gamepad buttons: standard mapping (0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB,
    // 6 LT, 7 RT, 8 back, 9 start, 12-15 dpad).
    padButton(i) {
      const p = pad();
      return !!(p && p.buttons[i] && p.buttons[i].pressed);
    },
    padPressed(i) {
      const p = pad();
      const now = !!(p && p.buttons[i] && p.buttons[i].pressed);
      const was = !!padPrev[i];
      return now && !was;
    },
    padAxis(i) {
      const p = pad();
      if (!p || p.axes[i] === undefined) return 0;
      return Math.abs(p.axes[i]) > 0.15 ? p.axes[i] : 0;
    },
    padTrigger(i) { // 6 = LT, 7 = RT -> 0..1 value
      const p = pad();
      return p && p.buttons[i] ? p.buttons[i].value : 0;
    },
    gamepadConnected() { return pad() !== null; },
    rebind(action, code) { binds[action] = code; },
    // Call once per frame, after the game has polled pressed states.
    endFrame() {
      pressedSet.clear();
      touchBtnPressed.clear();
      const p = pad();
      padPrev = p ? p.buttons.map((b) => b.pressed) : [];
    },
    drawStick(ctx, cx, cy, r = 48) {
      const s = touchStick;
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(cx + s.x * r * 0.6, cy + s.y * r * 0.6, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
    destroy() {
      for (const [el, type, fn, opts] of listeners) el.removeEventListener(type, fn, opts);
      listeners.length = 0;
      keys.clear(); pressedSet.clear();
    },
  };
  return api;
}
