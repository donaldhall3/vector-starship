// Unified Mouse + Keyboard AND Xbox Controller (Gamepad API) Input System
import { clamp } from './math3d.js';

function applyDeadzone(val, dz = 0.14) {
  if (Math.abs(val) < dz) return 0;
  const sign = Math.sign(val);
  const mag = (Math.abs(val) - dz) / (1 - dz);
  return sign * mag * mag * 0.65 + sign * mag * 0.35; // smooth precision curve
}

const THROTTLE_RATE = 1.1; // lever travel per second while thrust is held

export class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseButtons = new Set();
    this.mouseNorm = { x: 0, y: 0 };
    this.mouseActive = false;
    this.wheelDelta = 0;

    this.invertPitch = false;
    this.activeDevice = 'KBM'; // 'KBM' | 'XBOX'
    this.gamepadConnected = false;
    this.gamepadName = '';

    // Edge-triggered one-frame actions
    this.actions = {
      fireMissile: false,
      deployDrone: false,
      cycleTarget: false,
      toggleCamera: false,
      togglePause: false,
      toggleInvert: false,
      allStop: false,
      confirm: false,
    };

    this._prevGpButtons = new Array(20).fill(false);
    this._bindEvents();
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.keys.has(e.code)) {
        if (e.code === 'KeyF' || e.code === 'KeyM') this.actions.fireMissile = true;
        if (e.code === 'Space') this.actions.deployDrone = true;
        if (e.code === 'KeyT' || e.code === 'Tab') this.actions.cycleTarget = true;
        if (e.code === 'KeyX') this.actions.allStop = true;
        if (e.code === 'KeyV') this.actions.toggleCamera = true;
        if (e.code === 'Escape' || e.code === 'KeyP') this.actions.togglePause = true;
        if (e.code === 'KeyC') this.actions.toggleInvert = true;
        if (e.code === 'Enter') this.actions.confirm = true;
      }
      this.keys.add(e.code);
      this.activeDevice = 'KBM';
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseButtons.clear();
      this.mouseNorm.x = 0;
      this.mouseNorm.y = 0;
    });

    window.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const radius = Math.min(rect.width, rect.height) * 0.42;
      this.mouseNorm.x = clamp((e.clientX - cx) / Math.max(1, radius), -1, 1);
      this.mouseNorm.y = clamp((e.clientY - cy) / Math.max(1, radius), -1, 1);
      this.mouseActive = true;
      this.activeDevice = 'KBM';
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.mouseButtons.add(e.button);
      if (e.button === 2) {
        this.actions.fireMissile = true;
      }
      this.activeDevice = 'KBM';
    });

    window.addEventListener('mouseup', (e) => {
      this.mouseButtons.delete(e.button);
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    window.addEventListener('wheel', (e) => {
      this.wheelDelta += -Math.sign(e.deltaY);
      this.activeDevice = 'KBM';
    }, { passive: true });

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadConnected = true;
      this.gamepadName = e.gamepad.id || 'XBOX CONTROLLER';
      this.activeDevice = 'XBOX';
    });

    window.addEventListener('gamepaddisconnected', () => {
      this._refreshGamepadPresence();
    });
  }

  _refreshGamepadPresence() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let found = null;
    for (const p of pads) {
      if (p && p.connected) {
        found = p;
        break;
      }
    }
    this.gamepadConnected = Boolean(found);
    this.gamepadName = found ? found.id : '';
  }

  getActiveGamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (const p of pads) {
      if (p && p.connected) return p;
    }
    return null;
  }

  centerMouse() {
    this.mouseNorm.x = 0;
    this.mouseNorm.y = 0;
  }

  rumble(weak = 0.25, strong = 0.4, durationMs = 120) {
    const gp = this.getActiveGamepad();
    if (!gp || !gp.vibrationActuator) return;
    try {
      gp.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: clamp(weak, 0, 1),
        strongMagnitude: clamp(strong, 0, 1),
      });
    } catch {
      // Ignore unsupported devices
    }
  }

  poll(dt) {
    // Keyboard steering
    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let throttleDelta = 0;
    let fireLaser =
      this.mouseButtons.has(0) ||
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight');
    let boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    let reverse = 0; // analog reverse thruster, 0..1
    let autoLevel = this.keys.has('KeyR');

    // Keyboard pitch/yaw (Arrow keys)
    if (this.keys.has('ArrowLeft')) yaw -= 1;
    if (this.keys.has('ArrowRight')) yaw += 1;
    if (this.keys.has('ArrowUp')) pitch += 1;
    if (this.keys.has('ArrowDown')) pitch -= 1;

    // Keyboard roll (A/D or Q/E)
    if (this.keys.has('KeyA') || this.keys.has('KeyQ')) roll -= 1;
    if (this.keys.has('KeyD') || this.keys.has('KeyE')) roll += 1;

    // W = Forward thrust, S = Brake then reverse thrust (+ Mouse Wheel)
    if (this.keys.has('KeyW')) throttleDelta += THROTTLE_RATE * dt;
    if (this.keys.has('KeyS')) throttleDelta -= THROTTLE_RATE * dt;
    if (this.wheelDelta !== 0) {
      throttleDelta += this.wheelDelta * 0.08;
      this.wheelDelta = 0;
    }

    // Virtual mouse stick (when using KBM and no arrow keys pressed)
    if (this.activeDevice === 'KBM' && this.mouseActive && yaw === 0 && pitch === 0) {
      const mx = applyDeadzone(this.mouseNorm.x, 0.07);
      const my = applyDeadzone(this.mouseNorm.y, 0.07);
      yaw += mx;
      pitch += -my;
    }

    // Xbox Gamepad polling
    const gp = this.getActiveGamepad();
    if (gp) {
      this.gamepadConnected = true;
      this.gamepadName = gp.id || 'XBOX CONTROLLER';

      const lx = applyDeadzone(gp.axes[0] || 0, 0.14);
      const ly = applyDeadzone(gp.axes[1] || 0, 0.14);
      const rx = applyDeadzone(gp.axes[2] || 0, 0.16);
      const ry = applyDeadzone(gp.axes[3] || 0, 0.18);

      const btn = (i) => Boolean(gp.buttons[i] && gp.buttons[i].pressed);
      const btnVal = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
      const justPressed = (i) => btn(i) && !this._prevGpButtons[i];

      const gpAnyInput =
        Math.abs(lx) > 0.01 ||
        Math.abs(ly) > 0.01 ||
        Math.abs(rx) > 0.01 ||
        Math.abs(ry) > 0.01 ||
        btnVal(6) > 0.15 ||
        btnVal(7) > 0.15 ||
        gp.buttons.some((b) => b && b.pressed);

      if (gpAnyInput) {
        this.activeDevice = 'XBOX';
      }

      if (Math.abs(lx) > 0.01) yaw = lx;
      if (Math.abs(ly) > 0.01) pitch = -ly;
      if (Math.abs(rx) > 0.01) roll = rx;

      // Throttle: Right Stick Y or D-Pad Up/Down
      if (Math.abs(ry) > 0.01) throttleDelta += -ry * THROTTLE_RATE * dt;
      if (btn(12)) throttleDelta += THROTTLE_RATE * dt; // D-Pad Up (Forward)
      if (btn(13)) throttleDelta -= THROTTLE_RATE * dt; // D-Pad Down (Brake / Reverse)

      // Triggers & Bumpers
      if (btnVal(7) > 0.2) fireLaser = true; // RT
      if (btnVal(6) > 0.12) reverse = btnVal(6); // LT
      if (btn(4)) boost = true;              // LB

      // Edge-triggered Xbox buttons
      if (justPressed(5) || justPressed(0)) {
        this.actions.fireMissile = true;     // RB or A
        if (justPressed(0)) this.actions.confirm = true;
      }
      if (justPressed(2)) this.actions.cycleTarget = true;  // X = Lock / Cycle Target
      if (justPressed(3)) this.actions.toggleCamera = true; // Y = Camera
      if (justPressed(1)) this.actions.toggleInvert = true; // B = Invert Pitch
      if (justPressed(8) || justPressed(15)) {
        this.actions.deployDrone = true;     // View/Back or D-Pad Right = Deploy Repair Drone
      }
      if (justPressed(9)) {
        this.actions.togglePause = true;     // Start / Menu
        this.actions.confirm = true;
      }
      if (btn(14)) autoLevel = true;         // D-Pad Left = Auto-level

      for (let i = 0; i < Math.min(20, gp.buttons.length); i++) {
        this._prevGpButtons[i] = btn(i);
      }
    } else {
      this.gamepadConnected = false;
    }

    if (this.invertPitch) {
      pitch = -pitch;
    }

    const frameState = {
      yaw: clamp(yaw, -1, 1),
      pitch: clamp(pitch, -1, 1),
      roll: clamp(roll, -1, 1),
      throttleDelta,
      fireLaser,
      boost,
      reverse,
      autoLevel,
      fireMissile: this.actions.fireMissile,
      deployDrone: this.actions.deployDrone,
      cycleTarget: this.actions.cycleTarget,
      toggleCamera: this.actions.toggleCamera,
      togglePause: this.actions.togglePause,
      toggleInvert: this.actions.toggleInvert,
      allStop: this.actions.allStop,
      confirm: this.actions.confirm,
      mouseNorm: { x: this.mouseNorm.x, y: this.mouseNorm.y },
      activeDevice: this.activeDevice,
    };

    // Reset edge-triggered flags
    this.actions.fireMissile = false;
    this.actions.deployDrone = false;
    this.actions.cycleTarget = false;
    this.actions.toggleCamera = false;
    this.actions.togglePause = false;
    this.actions.toggleInvert = false;
    this.actions.allStop = false;
    this.actions.confirm = false;

    return frameState;
  }
}
