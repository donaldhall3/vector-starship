// Vector Starship — Core 3D Free-Flight Combat Simulation
import {
  add3,
  addScaled3,
  basisFromForward,
  clamp,
  clone3,
  cloneBasis,
  createBasis,
  dist3,
  dot3,
  len3,
  lerp,
  lerp3,
  lerpBasis,
  localToWorld,
  norm3,
  orthonormalizeBasis,
  randomRange,
  randomUnitVec3,
  rotateBasisPitch,
  rotateBasisRoll,
  rotateBasisYaw,
  scale3,
  sub3,
} from './math3d.js';

const HIGH_SCORE_KEY = 'vector_starship_high_score_v1';

// --- Flight envelope: the ship flies a shallow horizontal corridor, not open 3D space ---
export const FLIGHT = {
  maxForward: 84,
  maxReverse: 50,
  boostForward: 128,
  boostReverse: 78,
  thrustAccel: 62, // units/s^2 when speeding up
  brakeAccel: 96, // units/s^2 when thrusting against current motion
  boostAccel: 135,
  throttleDetent: 0.28, // seconds the lever rests at ALL STOP before crossing into reverse/forward
  altitudeLimit: 45, // player stays within +/- this height
  altitudeSoftZone: 22, // climb/dive fades out over this distance from the limit
  pitchLimit: 0.5, // ~29 degrees nose up/down
  yawRate: 1.2,
  pitchRate: 0.85,
  strafeSpeed: 34,
  arenaRadius: 860,
};
const ALIEN_ALTITUDE_LIMIT = 50;

// --- Missile seeker ---
export const SEEKER = {
  acquireAngle: 0.56, // ~32 degree half-angle; the HUD ring is drawn at exactly this size
  holdCos: 0.42, // a lock survives until the target is ~65 degrees off the nose
  graceTime: 2.5, // ...and for this long beyond that
  maxRange: 1300,
};

const UFO_TYPES = {
  scout: { hp: 40, speed: 27, scale: 1.0, radius: 8.6, score: 150, fireCd: 4.2, boltSpeed: 118, damage: 8, spin: 1.3, label: 'UFO SCOUT' },
  interceptor: { hp: 62, speed: 36, scale: 1.05, radius: 9.8, score: 250, fireCd: 3.6, boltSpeed: 138, damage: 9, spin: 2.0, label: 'INTERCEPTOR' },
  heavy: { hp: 135, speed: 21, scale: 1.35, radius: 13.5, score: 450, fireCd: 4.0, boltSpeed: 112, damage: 14, spin: 1.3, label: 'HEAVY SAUCER' },
};
const UFO_CHARGE_TIME = 0.8; // visible wind-up before an alien fires

// Share of each hit that shields soak up; the rest reaches the hull and cracks the canopy
const SHIELD_ABSORB = 0.65;

// Everything that scales with level lives here
export function levelConfig(level) {
  const n = level - 1;
  const quota = Math.min(40, 8 + n * 4);
  return {
    quota,
    maxActive: Math.min(6, 3 + Math.floor(n / 2)),
    alienHp: 1 + n * 0.15,
    alienDamage: Math.min(1.7, 1 + n * 0.07),
    boltSpeed: Math.min(1.4, 1 + n * 0.04),
    heavies: Math.max(1, Math.round(quota * Math.min(0.35, 0.1 + level * 0.04))),
    interceptors: Math.round(quota * Math.min(0.45, 0.22 + level * 0.04)),
    generatorHp: Math.round(220 * (1 + n * 0.4)),
    turretHp: Math.round(130 * (1 + n * 0.4)),
    coreHp: Math.round(900 * (1 + n * 0.4)),
  };
}

const lvl = (n) => String(n).padStart(2, '0');

function moveToward(value, target, maxStep) {
  return Math.abs(target - value) <= maxStep ? target : value + Math.sign(target - value) * maxStep;
}

// Rotate a unit vector toward another by at most maxAngle radians
function turnToward(from, to, maxAngle) {
  const angle = Math.acos(clamp(dot3(from, to), -1, 1));
  if (angle <= maxAngle) return clone3(to);
  if (angle > Math.PI - 0.01) {
    // Target dead astern: any sideways nudge gives the turn a direction
    return norm3(add3(from, { x: from.z * maxAngle, y: 0, z: -from.x * maxAngle }));
  }
  const k = Math.sin(angle);
  return norm3(add3(scale3(from, Math.sin(angle - maxAngle) / k), scale3(to, Math.sin(maxAngle) / k)));
}

// Where to aim so something moving at `speed` meets a moving target
function interceptPoint(from, targetPos, targetVel, speed) {
  if (!targetVel) return targetPos;
  let aim = targetPos;
  for (let i = 0; i < 3; i++) {
    aim = addScaled3(targetPos, targetVel, Math.min(5, dist3(from, aim) / speed));
  }
  return aim;
}

export class VectorStarshipGame {
  constructor(input, audio, callbacks = {}) {
    this.input = input;
    this.audio = audio;
    this.callbacks = callbacks; // { onStateChange }

    // Future hook for building an opening sequence later
    this.openingSequence = null;

    this.state = 'TITLE'; // 'TITLE' | 'INTRO' | 'PLAYING' | 'PAUSED' | 'VICTORY' | 'GAME_OVER'
    this.cameraMode = 'first'; // 'first' | 'third'
    this.time = 0;

    this.level = 1;
    this.config = levelConfig(1);
    this.phase = 'FLEET'; // 'FLEET' (alien quota) -> 'WARNING' -> 'BOSS'
    this.phaseTitle = '';
    this.roster = []; // aliens still waiting to enter this level
    this.levelKills = 0;
    this.score = 0;
    this.kills = 0;
    this.levelStartScore = 0;
    this.levelStartKills = 0;
    this.highScore = this._loadHighScore();

    this.screenShake = 0;
    this.lowShieldBeepTimer = 0;
    this.droneSpawnTimer = 14;
    this.spawnTimer = 0;
    this.bossWarningTimer = 0;
    this.bossDeathTimer = 0;
    this.deathTimer = 0;
    this.endScreenTime = 0;
    this.cracks = [];

    this.banner = { title: '', sub: '', color: '#38f2ff', timer: 0 };

    this.stars = [];
    this.enemies = [];
    this.drones = [];
    this.lasers = [];
    this.missiles = [];
    this.shards = [];
    this.shockwaves = [];
    this.boss = null;

    this.missileLock = this._emptyLock();

    this.player = this._createPlayer();
    this.cameraPos = { x: 0, y: 0, z: -20 };
    this.cameraBasis = createBasis();

    this._initStarfield();
    this._setupTitleScene();
  }

  _loadHighScore() {
    try {
      return Number(localStorage.getItem(HIGH_SCORE_KEY) || 0) || 0;
    } catch {
      return 0;
    }
  }

  _saveHighScore() {
    if (this.score > this.highScore) {
      this.highScore = this.score;
      try {
        localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
      } catch {
        // ignore storage errors
      }
    }
  }

  _emptyLock() {
    return {
      target: null,
      progress: 0,
      locked: false,
      tickTimer: 0,
      graceTimer: 0,
      switchTimer: 0,
      manualPinned: false,
    };
  }

  _createPlayer() {
    return {
      pos: { x: 0, y: 0, z: 0 },
      basis: createBasis(),
      angVel: { yaw: 0, pitch: 0, roll: 0 },
      heading: 0,
      pitchAngle: 0,
      bank: 0,
      strafe: 0,
      vel: { x: 0, y: 0, z: 0 },
      throttle: 0.35, // -1 (full reverse) .. 0 (all stop) .. +1 (full ahead)
      detentTimer: 0,
      speed: 0.35 * FLIGHT.maxForward, // signed: negative means moving backwards
      boosting: false,
      boostEnergy: 1.0,
      shields: 100,
      maxShields: 100,
      hull: 100,
      maxHull: 100,
      missiles: 8,
      maxMissiles: 10,
      laserCooldown: 0,
      laserSide: 1,
      laserFlash: 0,
      missileCooldown: 0,
      droneCooldown: 0,
      droneMaxCooldown: 18,
      shieldFlash: 0,
      shieldFlashColor: '#ff385c',
      invulnTimer: 0,
      alive: true,
    };
  }

  _initStarfield() {
    this.stars = [];
    const colors = ['#9eeeff', '#d9faff', '#7bc4ff', '#ffe9a8', '#8affc1'];
    const span = 1200;
    for (let i = 0; i < 290; i++) {
      this.stars.push({
        x: randomRange(-span, span),
        y: randomRange(-span, span),
        z: randomRange(-span, span),
        color: colors[i % colors.length],
      });
    }
  }

  _setupTitleScene() {
    this.enemies = [];
    this.drones = [];
    this.lasers = [];
    this.missiles = [];
    this.shards = [];
    this.shockwaves = [];
    this.boss = null;
    this.player = this._createPlayer();
    this.player.speed = 65;

    // Ambient patrolling retro UFOs for the live 3D title backdrop
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this._spawnUfo(i % 2 === 0 ? 'scout' : 'interceptor', {
        x: Math.cos(a) * 140,
        y: Math.sin(a * 2) * 35,
        z: 160 + Math.sin(a) * 110,
      });
    }
  }

  // Hook for an opening cinematic sequence to be added later
  registerOpeningSequence(seq) {
    this.openingSequence = seq;
  }

  setState(next) {
    this.state = next;
    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange(next, this);
    }
  }

  showBanner(title, sub = '', color = '#38f2ff', duration = 3.2) {
    this.banner = { title, sub, color, timer: duration };
  }

  startNewGame(level = 1, keepScore = false) {
    this.audio.init();
    this.input.centerMouse();

    if (!keepScore) {
      this.score = 0;
      this.kills = 0;
    }

    this.level = level;
    this.config = levelConfig(level);
    this.levelStartScore = this.score;
    this.levelStartKills = this.kills;
    this.levelKills = 0;
    this.roster = [];
    this.enemies = [];
    this.drones = [];
    this.lasers = [];
    this.missiles = [];
    this.shards = [];
    this.shockwaves = [];
    this.cracks = [];
    this.boss = null;
    this.screenShake = 0;
    this.spawnTimer = 0;
    this.bossWarningTimer = 0;
    this.bossDeathTimer = 0;
    this.deathTimer = 0;
    this.endScreenTime = 0;
    this.droneSpawnTimer = 26;
    this.missileLock = this._emptyLock();

    this.player = this._createPlayer();
    this.cameraPos = addScaled3(this.player.pos, this.player.basis.forward, -16);
    this.cameraBasis = cloneBasis(this.player.basis);

    if (this.openingSequence && level === 1 && !keepScore) {
      this.setState('INTRO');
      this.openingSequence.start(this); // call game.beginLevel() when the sequence finishes
      return;
    }

    this.beginLevel();
  }

  // Retry the current level with the score you had when you entered it
  restartLevel() {
    this.score = this.levelStartScore;
    this.kills = this.levelStartKills;
    this.startNewGame(this.level, true);
  }

  beginLevel() {
    this.phase = 'FLEET';
    this.phaseTitle = 'ALIEN FLEET';
    this.roster = this._buildRoster();
    this.spawnTimer = 0.4;
    this.setState('PLAYING');
    this.showBanner(
      `LEVEL ${lvl(this.level)}`,
      `DESTROY ${this.config.quota} ALIEN SHIPS TO DRAW OUT THE KILLER STATION`,
      '#38f2ff',
      3.8
    );
  }

  // Fixed list of aliens for the level: scouts lead, tougher ships arrive later
  _buildRoster() {
    const { quota, heavies, interceptors } = this.config;
    const list = [];
    for (let i = 0; i < quota; i++) {
      const type = i < heavies ? 'heavy' : i < heavies + interceptors ? 'interceptor' : 'scout';
      const base = type === 'heavy' ? 0.6 : type === 'interceptor' ? 0.35 : 0;
      list.push({ type, order: base + Math.random() * 0.7 });
    }
    return list.sort((a, b) => a.order - b.order).map((e) => e.type);
  }

  toggleCamera() {
    this.cameraMode = this.cameraMode === 'first' ? 'third' : 'first';
    this.audio.playUiBlip(this.cameraMode === 'first' ? 920 : 680);
    this.showBanner(
      this.cameraMode === 'first' ? 'COCKPIT VIEW' : 'CHASE CAMERA',
      '',
      '#38f2ff',
      1.1
    );
    return this.cameraMode;
  }

  togglePause() {
    if (this.state === 'PLAYING') {
      if (this.deathTimer > 0) return;
      this.audio.setEngine(0, false, false);
      this.audio.playUiBlip(520);
      this.setState('PAUSED');
    } else if (this.state === 'PAUSED') {
      this.input.centerMouse();
      this.audio.playUiBlip(780);
      this.setState('PLAYING');
    }
  }

  returnToTitle() {
    this.audio.setEngine(0, false, false);
    this._setupTitleScene();
    this.setState('TITLE');
  }

  _spawnUfoAhead(type) {
    const p = this.player;
    const place = (heading) => {
      const r = randomRange(270, 390);
      return {
        x: p.pos.x + Math.sin(heading) * r,
        y: randomRange(-ALIEN_ALTITUDE_LIMIT, ALIEN_ALTITUDE_LIMIT) * 0.8,
        z: p.pos.z + Math.cos(heading) * r,
      };
    };
    // Enter from the front so the player isn't hunting behind them
    let pos = place(p.heading + randomRange(-0.65, 0.65));
    if (Math.hypot(pos.x, pos.z) > FLIGHT.arenaRadius) {
      pos = place(Math.atan2(-p.pos.x, -p.pos.z) + randomRange(-0.5, 0.5));
    }
    this._spawnUfo(type, pos);
    this._spawnShockwave(pos, 26, '#ff47e0', 0.7);
  }

  _spawnUfo(type, pos, escort = false) {
    const cfg = UFO_TYPES[type];
    const hp = Math.round(cfg.hp * this.config.alienHp);
    this.enemies.push({
      id: Math.random().toString(36).slice(2),
      type,
      escort, // station escorts don't count toward the level quota
      label: cfg.label,
      pos: { ...pos, y: clamp(pos.y, -ALIEN_ALTITUDE_LIMIT, ALIEN_ALTITUDE_LIMIT) },
      vel: { x: 0, y: 0, z: 0 },
      basis: createBasis(),
      spinAngle: Math.random() * Math.PI * 2,
      spinRate: cfg.spin,
      hp,
      maxHp: hp,
      speed: cfg.speed,
      scale: cfg.scale,
      radius: cfg.radius,
      score: cfg.score,
      fireTimer: randomRange(2.6, cfg.fireCd + 2.4),
      fireCd: cfg.fireCd,
      charge: 0, // > 0 while winding up a shot
      aiMode: 'approach',
      aiTimer: randomRange(3.8, 6.2),
      orbitOffset: this._randomOrbit(),
      hitFlash: 0,
      alive: true,
    });
  }

  // Mostly sideways drift, so aliens stay inside the flight corridor
  _randomOrbit() {
    const v = randomUnitVec3();
    return norm3({ x: v.x, y: v.y * 0.3, z: v.z });
  }

  _spawnRepairDrone(deployedByPlayer = false) {
    if (!deployedByPlayer && this.drones.length >= 2) return;
    let pos;
    if (deployedByPlayer) {
      // Deploy directly ahead of the hero ship so player can fly right through it
      pos = addScaled3(this.player.pos, this.player.basis.forward, 115);
    } else {
      const fwd = addScaled3(this.player.pos, this.player.basis.forward, randomRange(190, 290));
      const offset = add3(
        scale3(this.player.basis.right, randomRange(-110, 110)),
        scale3(this.player.basis.up, randomRange(-55, 55))
      );
      pos = add3(fwd, offset);
    }
    pos.y = clamp(pos.y, -FLIGHT.altitudeLimit, FLIGHT.altitudeLimit);

    this.drones.push({
      pos,
      basis: createBasis(),
      scale: 1.3,
      radius: 12,
      phase: Math.random() * Math.PI * 2,
      life: 60,
    });
    this.audio.playDroneSpawn();
    this.showBanner(
      deployedByPlayer ? 'REPAIR DRONE DEPLOYED AHEAD' : 'REPAIR & RESUPPLY DRONE IN SECTOR',
      'FLY THROUGH GREEN BEACON FOR SHIELDS, HULL PATCH & MISSILES',
      '#4dff91',
      2.6
    );
  }

  _deployPlayerDrone() {
    const p = this.player;
    if (p.droneCooldown > 0) {
      this.audio.playUiBlip(240);
      this.showBanner(
        `REPAIR DRONE RECHARGING (${Math.ceil(p.droneCooldown)}S)`,
        '',
        '#ffbe3b',
        1.2
      );
      return;
    }
    p.droneCooldown = p.droneMaxCooldown;
    this._spawnRepairDrone(true);
    this.input.rumble(0.2, 0.15, 110);
  }

  _spawnBoss() {
    const cfg = this.config;
    const h = this.player.heading;
    let pos = { x: this.player.pos.x + Math.sin(h) * 430, y: 0, z: this.player.pos.z + Math.cos(h) * 430 };
    if (Math.hypot(pos.x, pos.z) > 620) {
      // Facing the sector edge: bring the station in from the arena side instead
      const inward = Math.atan2(-this.player.pos.x, -this.player.pos.z);
      pos = { x: this.player.pos.x + Math.sin(inward) * 430, y: 0, z: this.player.pos.z + Math.cos(inward) * 430 };
    }
    const boss = {
      pos,
      basis: createBasis(),
      coreBasis: createBasis(),
      shieldBasis: createBasis(),
      coreHp: cfg.coreHp,
      coreMaxHp: cfg.coreHp,
      coreHitFlash: 0,
      shieldFlash: 0,
      activeGenerators: 4,
      escortTimer: 12,
      cannonTimer: 7,
      cannonCharge: 0, // > 0 while the main cannon winds up
      alive: true,
      parts: [],
      coreTarget: {
        id: 'boss-core',
        kind: 'boss-core',
        label: 'STATION CORE',
        pos,
        worldPos: pos,
        hp: cfg.coreHp,
        maxHp: cfg.coreHp,
        radius: 26,
        alive: true,
      },
    };

    // 4 Shield Generators on the 4 radial spokes
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      boss.parts.push({
        id: `gen-${k}`,
        kind: 'generator',
        label: `SHIELD GEN ${k + 1}`,
        localPos: { x: Math.cos(a) * 48, y: 12, z: Math.sin(a) * 48 },
        worldPos: clone3(pos),
        worldBasis: createBasis(),
        hp: cfg.generatorHp,
        maxHp: cfg.generatorHp,
        radius: 15,
        hitFlash: 0,
        alive: true,
      });
    }

    // 4 Heavy Laser Turrets on the outer defense ring (45 deg offset from generators)
    for (let k = 0; k < 4; k++) {
      const a = ((k + 0.5) / 4) * Math.PI * 2;
      boss.parts.push({
        id: `turret-${k}`,
        kind: 'turret',
        label: `LASER TURRET ${k + 1}`,
        localPos: { x: Math.cos(a) * 80, y: k % 2 === 0 ? 12 : -12, z: Math.sin(a) * 80 },
        worldPos: clone3(pos),
        worldBasis: createBasis(),
        hp: cfg.turretHp,
        maxHp: cfg.turretHp,
        radius: 14,
        fireTimer: 2.5 + k * 1.1,
        hitFlash: 0,
        alive: true,
      });
    }

    this.boss = boss;
    this._updateBossPartTransforms();
    this._spawnShockwave(pos, 140, '#ff47e0', 1.0);
    this._spawnRepairDrone();
  }

  _updateBossPartTransforms() {
    if (!this.boss) return;
    const boss = this.boss;
    let gensAlive = 0;

    for (const part of boss.parts) {
      if (!part.alive) continue;
      if (part.kind === 'generator') gensAlive++;
      part.worldPos = localToWorld(part.localPos, boss.pos, boss.basis, 1);

      if (part.kind === 'turret') {
        const toPlayer = norm3(sub3(this.player.pos, part.worldPos));
        part.worldBasis = basisFromForward(toPlayer, boss.basis.up);
      } else {
        part.worldBasis = cloneBasis(boss.basis);
      }
    }
    boss.activeGenerators = gensAlive;
  }

  update(dt) {
    const safeDt = Math.min(dt, 0.05);
    this.time += safeDt;

    const inp = this.input.poll(safeDt);

    // Handle Invert Pitch toggle in any state
    if (inp.toggleInvert) {
      this.input.invertPitch = !this.input.invertPitch;
      this.audio.playUiBlip(this.input.invertPitch ? 640 : 840);
      if (this.callbacks.onSettingsChange) this.callbacks.onSettingsChange();
    }

    if (this.state === 'TITLE') {
      this._updateTitleFlyby(safeDt);
      if (inp.confirm) {
        this.startNewGame(1, false);
      }
      return;
    }

    if (this.state === 'INTRO' && this.openingSequence) {
      this.openingSequence.update(safeDt, this);
      return;
    }

    if (inp.togglePause && (this.state === 'PLAYING' || this.state === 'PAUSED')) {
      this.togglePause();
      return;
    }

    if (this.state === 'PAUSED') {
      return;
    }

    if (this.state === 'VICTORY' || this.state === 'GAME_OVER') {
      this.endScreenTime += safeDt;
      // Short hold so a button mashed in combat doesn't skip the results
      if (inp.confirm && this.endScreenTime > 1) {
        if (this.state === 'VICTORY') this.startNewGame(this.level + 1, true);
        else this.restartLevel();
        return;
      }
      // Keep explosions & starfield drifting smoothly behind end screen
      this._updateEffects(safeDt);
      this._updateStarfield();
      this.audio.setEngine(0, false, false);
      return;
    }

    // --- PLAYING STATE ---
    if (inp.toggleCamera) {
      this.toggleCamera();
      if (this.callbacks.onSettingsChange) this.callbacks.onSettingsChange();
    }

    if (this.banner.timer > 0) {
      this.banner.timer = Math.max(0, this.banner.timer - safeDt);
    }
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - safeDt * 2.8);
    }

    if (this.deathTimer > 0) {
      this._updateDeath(safeDt);
      return;
    }

    this._updatePlayer(safeDt, inp);
    this._updateLevelProgression(safeDt);
    this._updateCamera(safeDt);
    this._updateStarfield();
    this._updateMissileLock(safeDt);
    this._updateEnemies(safeDt);
    this._updateBoss(safeDt);
    this._updateDrones(safeDt);
    this._updateLasers(safeDt);
    this._updateMissiles(safeDt);
    this._updateEffects(safeDt);
  }

  _updateTitleFlyby(dt) {
    const p = this.player;
    p.pos.z += p.speed * dt;
    p.pos.x = Math.sin(this.time * 0.45) * 28;
    p.pos.y = Math.cos(this.time * 0.35) * 14;
    p.basis = createBasis();
    rotateBasisRoll(p.basis, Math.cos(this.time * 0.45) * 0.25);

    // Orbiting camera around the Hero Starship on Title Screen
    const angle = this.time * 0.28;
    this.cameraPos = {
      x: p.pos.x + Math.sin(angle) * 22,
      y: p.pos.y + 6.5 + Math.sin(this.time * 0.6) * 2,
      z: p.pos.z - Math.cos(angle) * 24,
    };
    this.cameraBasis = basisFromForward(sub3(addScaled3(p.pos, p.basis.forward, 8), this.cameraPos));

    for (const ufo of this.enemies) {
      ufo.pos.z += 52 * dt;
      if (ufo.pos.z < p.pos.z - 80) ufo.pos.z += 380;
      ufo.spinAngle += ufo.spinRate * dt;
      ufo.basis = createBasis();
      rotateBasisYaw(ufo.basis, ufo.spinAngle);
    }

    this._updateStarfield();
  }

  _updatePlayer(dt, inp) {
    const p = this.player;

    // --- Steering: heading + limited pitch, always self-righting ---
    const resp = 1 - Math.exp(-8 * dt);
    p.angVel.yaw = lerp(p.angVel.yaw, inp.yaw * FLIGHT.yawRate, resp);
    p.angVel.pitch = lerp(p.angVel.pitch, inp.pitch * FLIGHT.pitchRate, resp);
    p.heading += p.angVel.yaw * dt;
    p.pitchAngle = clamp(p.pitchAngle + p.angVel.pitch * dt, -FLIGHT.pitchLimit, FLIGHT.pitchLimit);
    if (inp.autoLevel) p.pitchAngle = lerp(p.pitchAngle, 0, 1 - Math.exp(-6 * dt));

    // Roll input leans the ship into a sidestep
    p.strafe = lerp(p.strafe, inp.roll * FLIGHT.strafeSpeed, 1 - Math.exp(-5 * dt));
    const targetBank = inp.yaw * 0.2 + inp.roll * 0.3;
    p.bank = lerp(p.bank, targetBank, 1 - Math.exp(-6 * dt));

    p.basis = createBasis();
    rotateBasisYaw(p.basis, p.heading);
    rotateBasisPitch(p.basis, p.pitchAngle);
    rotateBasisRoll(p.basis, p.bank);

    // --- Thrust lever: full reverse .. all stop .. full ahead ---
    if (inp.allStop) {
      p.throttle = 0;
      this.audio.playUiBlip(440);
    }
    if (p.detentTimer > 0) {
      p.detentTimer -= dt;
    } else if (inp.throttleDelta !== 0) {
      const next = clamp(p.throttle + inp.throttleDelta, -1, 1);
      if (p.throttle * next < 0) {
        p.throttle = 0;
        p.detentTimer = FLIGHT.throttleDetent;
      } else {
        p.throttle = next;
      }
    }

    // LT is a direct reverse thruster; releasing it returns to the lever setting
    const lever = inp.reverse > 0 ? -inp.reverse : p.throttle;
    p.boosting = inp.boost && p.boostEnergy > (p.boosting ? 0 : 0.12);
    p.boostEnergy = clamp(p.boostEnergy + dt * (p.boosting ? -0.34 : 0.22), 0, 1);

    let desiredSpeed = lever >= 0 ? lever * FLIGHT.maxForward : lever * FLIGHT.maxReverse;
    if (p.boosting) desiredSpeed = lever >= 0 ? FLIGHT.boostForward : -FLIGHT.boostReverse;

    const braking = p.speed !== 0 && (desiredSpeed - p.speed) * p.speed < 0;
    const accel = p.boosting ? FLIGHT.boostAccel : braking ? FLIGHT.brakeAccel : FLIGHT.thrustAccel;
    p.speed = moveToward(p.speed, desiredSpeed, accel * dt);

    // --- Movement: climb/dive fades out at the edges of the corridor ---
    const flatRight = { x: Math.cos(p.heading), y: 0, z: -Math.sin(p.heading) };
    p.vel = add3(scale3(p.basis.forward, p.speed), scale3(flatRight, p.strafe));
    const headroom = FLIGHT.altitudeLimit - p.pos.y * Math.sign(p.vel.y);
    p.vel.y *= clamp(headroom / FLIGHT.altitudeSoftZone, 0, 1);
    p.pos = addScaled3(p.pos, p.vel, dt);
    p.pos.y = clamp(p.pos.y, -FLIGHT.altitudeLimit, FLIGHT.altitudeLimit);

    const fromCenter = Math.hypot(p.pos.x, p.pos.z);
    if (fromCenter > FLIGHT.arenaRadius) {
      p.pos.x *= FLIGHT.arenaRadius / fromCenter;
      p.pos.z *= FLIGHT.arenaRadius / fromCenter;
      if (this.banner.timer <= 0) this.showBanner('SECTOR EDGE', 'TURN BACK TO THE FIGHT', '#ffbe3b', 1.4);
    }

    // Update subtle engine synth hum
    this.audio.setEngine(clamp(Math.abs(p.speed) / FLIGHT.maxForward, 0, 1), p.boosting, true);

    // Timers
    if (p.laserCooldown > 0) p.laserCooldown -= dt;
    if (p.laserFlash > 0) p.laserFlash -= dt;
    if (p.missileCooldown > 0) p.missileCooldown -= dt;
    if (p.droneCooldown > 0) p.droneCooldown = Math.max(0, p.droneCooldown - dt);
    if (p.shieldFlash > 0) p.shieldFlash = Math.max(0, p.shieldFlash - dt * 2.2);
    if (p.invulnTimer > 0) p.invulnTimer -= dt;

    // Low shields / failing hull cockpit warning beep
    if (p.shields <= 25 || p.hull <= 30) {
      this.lowShieldBeepTimer -= dt;
      if (this.lowShieldBeepTimer <= 0) {
        this.audio.playShieldLow();
        this.lowShieldBeepTimer = 1.5;
      }
    }

    // Manual Missile Lock Target Cycle (T / Tab / Xbox X)
    if (inp.cycleTarget) {
      this._cycleMissileTarget();
    }

    // Deploy Repair & Resupply Drone (Spacebar / Xbox D-Pad Right or View)
    if (inp.deployDrone) {
      this._deployPlayerDrone();
    }

    // Fire Twin Lasers (LMB / Ctrl / Xbox RT)
    if (inp.fireLaser && p.laserCooldown <= 0) {
      this._firePlayerLaser();
      p.laserCooldown = 0.145;
      p.laserFlash = 0.08;
    }

    // Launch Homing Missile (RMB / F / M / Xbox RB or A)
    if (inp.fireMissile && p.missileCooldown <= 0) {
      this._firePlayerMissile();
      p.missileCooldown = 0.6;
    }
  }

  _firePlayerLaser() {
    const p = this.player;
    const aimPoint = addScaled3(p.pos, p.basis.forward, 260);
    // Fire both wingtip cannons cleanly in rapid twin pulses
    for (const side of [-4.2, 4.2]) {
      const muzzle = localToWorld({ x: side, y: -0.15, z: 2.0 }, p.pos, p.basis, 1);
      const dir = norm3(sub3(aimPoint, muzzle));
      this.lasers.push({
        pos: muzzle,
        dir,
        speed: 560 + p.speed * 0.45,
        length: 22,
        damage: 14,
        color: '#4dff91',
        fromPlayer: true,
        life: 2.2,
      });
    }
    this.audio.playLaser();
    this.input.rumble(0.14, 0.06, 45);
  }

  _firePlayerMissile() {
    const p = this.player;
    if (p.missiles <= 0) {
      this.audio.playUiBlip(210);
      this.showBanner('NO MISSILES REMAINING', 'FLY TO A GREEN RESUPPLY DRONE TO REARM', '#ff385c', 1.8);
      return;
    }

    p.missiles--;
    const launchOffset = p.laserSide * 2.2;
    p.laserSide *= -1;
    const startPos = localToWorld({ x: launchOffset, y: -1.1, z: 2.2 }, p.pos, p.basis, 1);
    // A full lock gives a tight, committed turn; firing early still homes, just more lazily
    const { target, locked } = this.missileLock;
    this.missiles.push({
      pos: startPos,
      basis: cloneBasis(p.basis),
      cruise: 195 + Math.max(0, p.speed) * 0.5,
      speed: 195,
      turnRate: locked ? 3.8 : 2.2,
      age: 0,
      damage: 100,
      target: target?.alive ? target : null,
      trail: [clone3(startPos)],
      trailTimer: 0,
      life: 8,
    });

    // If that shot will finish the target, move the seeker on to the next one
    if (target && this._isDoomed(target)) {
      const next = this._bestSeekerTarget(target);
      if (next && !this._isDoomed(next)) this._setLockTarget(next, 0.3);
    }

    this.audio.playMissileLaunch();
    this.input.rumble(0.35, 0.45, 160);
  }

  _updateCamera(dt) {
    const p = this.player;
    if (this.cameraMode === 'first') {
      // Cockpit camera seated just ahead of pilot canopy
      this.cameraPos = localToWorld({ x: 0, y: 0.7, z: 1.5 }, p.pos, p.basis, 1);
      this.cameraBasis = cloneBasis(p.basis);
    } else {
      // Smooth spring-damped 3rd-person chase camera
      const targetCamPos = localToWorld(
        { x: 0, y: 4.8, z: p.boosting ? -19.5 : p.speed < -1 ? -20.5 : -16.8 },
        p.pos,
        p.basis,
        1
      );
      const tPos = 1 - Math.exp(-12 * dt);
      const tRot = 1 - Math.exp(-10 * dt);
      this.cameraPos = lerp3(this.cameraPos, targetCamPos, tPos);
      this.cameraBasis = lerpBasis(this.cameraBasis, p.basis, tRot);
    }
  }

  _updateStarfield() {
    const span = 1200;
    const half = span;
    const px = this.cameraPos.x;
    const py = this.cameraPos.y;
    const pz = this.cameraPos.z;

    for (const s of this.stars) {
      if (s.x - px > half) s.x -= span * 2;
      else if (s.x - px < -half) s.x += span * 2;
      if (s.y - py > half) s.y -= span * 2;
      else if (s.y - py < -half) s.y += span * 2;
      if (s.z - pz > half) s.z -= span * 2;
      else if (s.z - pz < -half) s.z += span * 2;
    }
  }

  _collectLockableTargets() {
    const list = [];
    for (const ufo of this.enemies) {
      if (ufo.alive) list.push(ufo);
    }
    if (this.boss && this.boss.alive) {
      for (const part of this.boss.parts) {
        if (part.alive) list.push(part);
      }
      if (this.boss.activeGenerators === 0) {
        this.boss.coreTarget.pos = this.boss.pos;
        this.boss.coreTarget.worldPos = this.boss.pos;
        this.boss.coreTarget.hp = this.boss.coreHp;
        this.boss.coreTarget.alive = this.boss.alive;
        list.push(this.boss.coreTarget);
      }
    }
    return list;
  }

  _cycleMissileTarget() {
    const p = this.player;
    const candidates = this._collectLockableTargets();
    if (!candidates.length) {
      this.audio.playUiBlip(260);
      return;
    }

    // Sort by forward alignment + proximity, preferring targets in front of the ship
    const ahead = candidates.filter(
      (t) => dot3(sub3(t.worldPos || t.pos, p.pos), p.basis.forward) > 0
    );
    const scored = (ahead.length ? ahead : candidates)
      .map((t) => {
        const tPos = t.worldPos || t.pos;
        const toT = sub3(tPos, p.pos);
        const d = Math.max(1, len3(toT));
        const align = dot3(scale3(toT, 1 / d), p.basis.forward);
        return { t, score: align - d * 0.00015 };
      })
      .sort((a, b) => b.score - a.score);

    const curIdx = this.missileLock.target
      ? scored.findIndex((s) => s.t.id === this.missileLock.target.id)
      : -1;
    const next = scored[(curIdx + 1) % scored.length].t;

    this._setLockTarget(next, 0.35, true);
    this.audio.playLockTick(0.4);
  }

  _setLockTarget(target, progress, manualPinned = false) {
    this.missileLock = {
      ...this._emptyLock(),
      target,
      progress,
      tickTimer: 0.05,
      graceTimer: SEEKER.graceTime,
      manualPinned,
    };
  }

  // Distance and alignment of a target relative to the nose, or null if it can't be tracked
  _seekerInfo(t) {
    if (!t || !t.alive) return null;
    const toT = sub3(t.worldPos || t.pos, this.player.pos);
    const d = len3(toT);
    if (d < 1 || d > SEEKER.maxRange) return null;
    return { d, align: dot3(toT, this.player.basis.forward) / d };
  }

  // True when missiles already in flight will destroy the target
  _isDoomed(t) {
    let inbound = 0;
    for (const m of this.missiles) if (m.target === t) inbound += m.damage;
    return inbound >= t.hp;
  }

  // Best target inside the seeker ring: closest to the crosshair, then nearest
  _bestSeekerTarget(exclude = null) {
    let best = null;
    let bestScore = -Infinity;
    for (const t of this._collectLockableTargets()) {
      if (t === exclude) continue;
      const info = this._seekerInfo(t);
      if (!info || info.align < Math.cos(SEEKER.acquireAngle)) continue;
      const objective = t.kind === 'generator' ? 0.04 : 0; // favor the shield generators over turrets
      const score = info.align - info.d * 0.00012 + objective - (this._isDoomed(t) ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  _updateMissileLock(dt) {
    let lock = this.missileLock;
    let info = this._seekerInfo(lock.target);

    // Hold an existing target through hard maneuvering before letting go
    if (info && info.align < SEEKER.holdCos) {
      lock.graceTimer -= dt;
      if (lock.graceTimer <= 0) info = null;
    } else if (info) {
      lock.graceTimer = SEEKER.graceTime;
    }

    if (!info) {
      const next = this._bestSeekerTarget();
      if (!next) {
        this.missileLock = this._emptyLock();
        return;
      }
      this._setLockTarget(next, 0.15);
    } else if (!lock.manualPinned) {
      // Player is clearly aiming at someone else: follow the crosshair
      const other = this._bestSeekerTarget(lock.target);
      const otherInfo = this._seekerInfo(other);
      const wantsSwitch = otherInfo && otherInfo.align > 0.992 && info.align < 0.95;
      lock.switchTimer = wantsSwitch ? lock.switchTimer + dt : 0;
      if (lock.switchTimer > 0.3) this._setLockTarget(other, 0.4);
    }

    lock = this.missileLock;
    info = this._seekerInfo(lock.target);
    if (lock.locked || !info || info.align < Math.cos(SEEKER.acquireAngle)) return;

    // Locks in ~0.8s at the ring edge, ~0.4s when centered
    const centered = clamp((info.align - 0.85) / 0.15, 0, 1);
    lock.progress = Math.min(1, lock.progress + dt * lerp(1.1, 2.2, centered));
    lock.tickTimer -= dt;
    if (lock.progress >= 1) {
      lock.locked = true;
      this.audio.playLockAcquired();
      this.input.rumble(0.18, 0.08, 70);
    } else if (lock.tickTimer <= 0) {
      this.audio.playLockTick(lock.progress);
      lock.tickTimer = lerp(0.15, 0.07, lock.progress);
    }
  }

  _updateEnemies(dt) {
    const p = this.player;

    for (const ufo of this.enemies) {
      if (!ufo.alive) continue;
      if (ufo.hitFlash > 0) ufo.hitFlash -= dt;

      ufo.aiTimer -= dt;
      const toPlayer = sub3(p.pos, ufo.pos);
      const dist = len3(toPlayer);
      const dirToPlayer = dist > 0.01 ? scale3(toPlayer, 1 / dist) : { x: 0, y: 0, z: 1 };

      if (ufo.aiTimer <= 0) {
        if (dist > 340) {
          ufo.aiMode = 'approach';
          ufo.aiTimer = randomRange(3.6, 5.6);
        } else {
          ufo.aiMode = ufo.aiMode === 'attack' ? 'evade' : 'attack';
          ufo.aiTimer = randomRange(3.4, 5.8);
          ufo.orbitOffset = this._randomOrbit();
        }
      }

      // Compute desired 3D steering velocity — lingers in a readable engagement pocket
      let desiredDir;
      if (dist > 390) {
        desiredDir = dirToPlayer;
      } else if (dist < 130 || ufo.aiMode === 'evade') {
        const away = scale3(dirToPlayer, -0.45);
        desiredDir = norm3(add3(away, scale3(ufo.orbitOffset, 0.88)));
      } else {
        // Steady strafing pass giving the player time to target & lock missiles
        desiredDir = norm3(add3(scale3(dirToPlayer, 0.65), scale3(ufo.orbitOffset, 0.55)));
      }

      // Aliens that slip behind the player work their way back around to the front
      let speed = ufo.speed;
      if (dot3(toPlayer, p.basis.forward) > 0 && dist > 60) {
        const side = dot3(toPlayer, p.basis.right) > 0 ? -1 : 1;
        const flank = add3(addScaled3(p.pos, p.basis.forward, 200), scale3(p.basis.right, side * 130));
        desiredDir = norm3(sub3(flank, ufo.pos));
        speed *= 1.6;
      } else if (dist > 450) {
        speed *= 2.2; // catch up when left behind
      }

      const targetVel = scale3(desiredDir, speed);
      ufo.vel = lerp3(ufo.vel, targetVel, 1 - Math.exp(-1.9 * dt));
      ufo.pos = addScaled3(ufo.pos, ufo.vel, dt);
      if (Math.abs(ufo.pos.y) > ALIEN_ALTITUDE_LIMIT) {
        ufo.pos.y = Math.sign(ufo.pos.y) * ALIEN_ALTITUDE_LIMIT;
        ufo.vel.y = 0;
        ufo.orbitOffset.y *= -1;
      }

      // Classic flying saucer spin + subtle wobble
      ufo.spinAngle += ufo.spinRate * dt;
      ufo.basis = createBasis();
      rotateBasisYaw(ufo.basis, ufo.spinAngle);
      rotateBasisPitch(ufo.basis, Math.sin(this.time * 1.8 + ufo.spinAngle * 0.2) * 0.14);

      // UFO Laser Firing: visible wind-up, then the shot
      if (ufo.charge > 0) {
        ufo.charge -= dt;
        if (ufo.charge <= 0) {
          this._fireUfoLaser(ufo);
          ufo.fireTimer = ufo.fireCd * randomRange(0.85, 1.35);
        }
      } else {
        ufo.fireTimer -= dt;
        if (ufo.fireTimer <= 0 && dist < 480 && dist > 75) ufo.charge = UFO_CHARGE_TIME;
      }

      // Ship-to-UFO collision
      if (dist < ufo.radius + 6.5) {
        this._damagePlayer(16, ufo.pos);
        this._damageUfo(ufo, 45);
        ufo.pos = addScaled3(ufo.pos, dirToPlayer, -38);
        ufo.pos.y = clamp(ufo.pos.y, -ALIEN_ALTITUDE_LIMIT, ALIEN_ALTITUDE_LIMIT);
      }
    }

    this.enemies = this.enemies.filter((e) => e.alive);
  }

  _fireUfoLaser(ufo) {
    const cfg = UFO_TYPES[ufo.type];
    this._fireAtPlayer(ufo.pos, {
      speed: cfg.boltSpeed,
      damage: cfg.damage,
      color: ufo.type === 'heavy' ? '#ffbe3b' : ufo.type === 'interceptor' ? '#ff47e0' : '#ff385c',
      spread: 12,
      length: 19,
    });
  }

  // Bolts lead the ship's current course, so changing speed or sidestepping dodges them
  _fireAtPlayer(from, { speed, damage, color, spread, length, heavy = false }) {
    const p = this.player;
    const boltSpeed = speed * this.config.boltSpeed;
    const lead = scale3(p.vel, randomRange(0.6, 1));
    const aim = add3(interceptPoint(from, p.pos, lead, boltSpeed), scale3(randomUnitVec3(), spread));
    this.lasers.push({
      pos: clone3(from),
      dir: norm3(sub3(aim, from)),
      speed: boltSpeed,
      length,
      damage: Math.round(damage * this.config.alienDamage),
      color,
      heavy,
      fromPlayer: false,
      life: heavy ? 8 : 5,
    });
    if (dist3(from, p.pos) < 520) this.audio.playEnemyLaser();
  }

  _updateBoss(dt) {
    if (!this.boss || !this.boss.alive) return;
    const boss = this.boss;

    if (boss.coreHitFlash > 0) boss.coreHitFlash -= dt;
    if (boss.shieldFlash > 0) boss.shieldFlash -= dt;

    // Majestic menacing Killer Station rotation
    rotateBasisYaw(boss.basis, 0.14 * dt);
    orthonormalizeBasis(boss.basis);

    rotateBasisYaw(boss.coreBasis, -0.75 * dt);
    rotateBasisPitch(boss.coreBasis, 0.4 * dt);
    orthonormalizeBasis(boss.coreBasis);

    rotateBasisYaw(boss.shieldBasis, 0.55 * dt);
    rotateBasisRoll(boss.shieldBasis, 0.28 * dt);
    orthonormalizeBasis(boss.shieldBasis);

    // Gentle drift toward arena center so it stays majestically positioned
    const toPlayer = sub3(this.player.pos, boss.pos);
    const dPlayer = len3(toPlayer);
    if (dPlayer > 540) {
      boss.pos = addScaled3(boss.pos, norm3({ x: toPlayer.x, y: 0, z: toPlayer.z }), 26 * dt);
    }

    this._updateBossPartTransforms();

    // Update turrets & firing
    for (const part of boss.parts) {
      if (!part.alive) continue;
      if (part.hitFlash > 0) part.hitFlash -= dt;

      if (part.kind === 'turret') {
        part.fireTimer -= dt;
        const d = dist3(part.worldPos, this.player.pos);
        if (part.fireTimer <= 0 && d < 620) {
          this._fireAtPlayer(part.worldPos, {
            speed: 128,
            damage: 10,
            color: '#ff47e0',
            spread: 10,
            length: 26,
          });
          part.fireTimer = randomRange(3.8, 5.2);
        }
      }
    }

    // Main cannon: long visible charge, then one slow, brutal bolt
    if (boss.cannonCharge > 0) {
      boss.cannonCharge -= dt;
      if (boss.cannonCharge <= 0) {
        this._fireAtPlayer(boss.pos, {
          speed: 105,
          damage: 24,
          color: '#ffbe3b',
          spread: 3,
          length: 44,
          heavy: true,
        });
        this.screenShake = Math.max(this.screenShake, 0.4);
        boss.cannonTimer = randomRange(6, 8);
      }
    } else {
      boss.cannonTimer -= dt;
      if (boss.cannonTimer <= 0 && dPlayer < 640) {
        boss.cannonCharge = 2;
        this.audio.playUiBlip(300);
        this.showBanner('MAIN CANNON CHARGING', 'CHANGE COURSE — SIDESTEP OR REVERSE!', '#ffbe3b', 1.8);
      }
    }

    // Periodically launch escort Scout UFOs from the station
    boss.escortTimer -= dt;
    if (boss.escortTimer <= 0 && this.enemies.length < 2) {
      const side = this._randomOrbit();
      const spawnPos = addScaled3(boss.pos, side, 105);
      this._spawnUfo('scout', spawnPos, true);
      boss.escortTimer = 15;
    }

    // station collision protection (push ship back with shield damage if crashing into hull)
    if (dPlayer < 46) {
      this._damagePlayer(20, boss.pos);
      const push = norm3({ x: toPlayer.x, y: 0, z: toPlayer.z });
      this.player.pos = { ...addScaled3(boss.pos, push, 62), y: this.player.pos.y };
      this.player.speed = 0;
      this.player.throttle = 0;
    }
  }

  _updateDrones(dt) {
    const p = this.player;

    // Periodic & adaptive Resupply/Repair Drone spawning
    const needHelp = p.shields < 55 || p.missiles <= 3;
    this.droneSpawnTimer -= dt * (needHelp ? 1.8 : 1.0);
    if (this.droneSpawnTimer <= 0) {
      this._spawnRepairDrone();
      this.droneSpawnTimer = needHelp ? 16 : 26;
    }

    for (let i = this.drones.length - 1; i >= 0; i--) {
      const drone = this.drones[i];
      drone.life -= dt;
      rotateBasisYaw(drone.basis, 1.4 * dt);
      rotateBasisPitch(drone.basis, 0.7 * dt);
      orthonormalizeBasis(drone.basis);

      const toP = sub3(p.pos, drone.pos);
      const d = len3(toP);

      // Gentle magnetic tractor drift toward hero ship when close
      if (d < 180 && d > 1) {
        drone.pos = addScaled3(drone.pos, scale3(toP, 1 / d), 34 * dt);
      }

      // Pickup!
      if (d < 38) {
        const shieldAdd = Math.min(45, p.maxShields - p.shields);
        const missileAdd = Math.min(4, p.maxMissiles - p.missiles);
        p.shields = Math.min(p.maxShields, p.shields + 45);
        p.missiles = Math.min(p.maxMissiles, p.missiles + 4);
        this._repairHull(12);
        p.shieldFlash = 0.85;
        p.shieldFlashColor = '#4dff91';

        this.audio.playDronePickup();
        this.input.rumble(0.3, 0.15, 180);
        this._spawnShockwave(drone.pos, 32, '#4dff91', 0.45);
        this.showBanner(
          'RESUPPLY & REPAIR COMPLETE',
          `+${Math.round(shieldAdd)}% SHIELDS  //  HULL PATCHED  //  +${missileAdd} HOMING MISSILES`,
          '#4dff91',
          2.6
        );
        this.drones.splice(i, 1);
        continue;
      }

      if (drone.life <= 0) {
        this.drones.splice(i, 1);
      }
    }
  }

  _updateLasers(dt) {
    const p = this.player;

    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const bolt = this.lasers[i];
      bolt.life -= dt;
      if (bolt.life <= 0) {
        this.lasers.splice(i, 1);
        continue;
      }

      const prevPos = clone3(bolt.pos);
      bolt.pos = addScaled3(bolt.pos, bolt.dir, bolt.speed * dt);
      let hit = false;

      if (bolt.fromPlayer) {
        // Check UFOs
        for (const ufo of this.enemies) {
          if (!ufo.alive) continue;
          if (this._segmentHitsSphere(prevPos, bolt.pos, ufo.pos, ufo.radius + 3.2)) {
            this._damageUfo(ufo, bolt.damage);
            this._spawnSparks(bolt.pos, '#4dff91', 6);
            hit = true;
            break;
          }
        }

        // Check Killer Station parts & core
        if (!hit && this.boss && this.boss.alive) {
          hit = this._checkBossHit(prevPos, bolt.pos, bolt.damage);
        }
      } else {
        // Enemy laser vs Hero Ship
        if (this._segmentHitsSphere(prevPos, bolt.pos, p.pos, bolt.heavy ? 11 : 7.2)) {
          this._damagePlayer(bolt.damage, addScaled3(bolt.pos, bolt.dir, -80));
          hit = true;
        }
      }

      if (hit) {
        this.lasers.splice(i, 1);
      }
    }
  }

  _updateMissiles(dt) {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      if (m.life <= 0) {
        this._spawnSparks(m.pos, '#ffbe3b', 10);
        this.missiles.splice(i, 1);
        continue;
      }

      m.age += dt;
      if (!m.target || !m.target.alive) m.target = this._retargetMissile(m);

      // Homing guidance: fly to where the target will be, slowing to tighten hard turns
      if (m.target) {
        const aim = interceptPoint(m.pos, m.target.worldPos || m.target.pos, m.target.vel, m.speed);
        const desired = norm3(sub3(aim, m.pos));
        const alignment = clamp(dot3(m.basis.forward, desired), 0, 1);
        m.speed = lerp(m.speed, m.cruise * lerp(0.4, 1, alignment), 1 - Math.exp(-7 * dt));
        const turn = (m.turnRate + m.age * 0.9) * dt;
        m.basis = basisFromForward(turnToward(m.basis.forward, desired, turn), m.basis.up);
      }

      const prevPos = clone3(m.pos);
      m.pos = addScaled3(m.pos, m.basis.forward, m.speed * dt);

      m.trailTimer -= dt;
      if (m.trailTimer <= 0) {
        m.trail.push(clone3(m.pos));
        if (m.trail.length > 16) m.trail.shift();
        m.trailTimer = 0.025;
      }

      let detonated = false;

      for (const ufo of this.enemies) {
        if (!ufo.alive) continue;
        if (this._segmentHitsSphere(prevPos, m.pos, ufo.pos, ufo.radius + 7)) {
          this._detonateMissile(m, ufo);
          detonated = true;
          break;
        }
      }

      if (!detonated && this.boss && this.boss.alive) {
        if (this._checkBossHit(prevPos, m.pos, m.damage, 8, m.target)) {
          this._spawnExplosion(m.pos, '#ffbe3b', 1.25);
          this.audio.playExplosion(1.1);
          this.input.rumble(0.4, 0.5, 160);
          detonated = true;
        }
      }

      if (detonated) {
        this.missiles.splice(i, 1);
      }
    }
  }

  // Missile lost its target: pick the nearest live one roughly ahead of it
  _retargetMissile(m) {
    let best = null;
    let bestDist = 520;
    for (const t of this._collectLockableTargets()) {
      const toT = sub3(t.worldPos || t.pos, m.pos);
      const d = len3(toT);
      if (d < bestDist && dot3(toT, m.basis.forward) > d * 0.3 && !this._isDoomed(t)) {
        best = t;
        bestDist = d;
      }
    }
    return best;
  }

  _detonateMissile(m, primaryUfo) {
    this._damageUfo(primaryUfo, m.damage);
    // Splash damage to nearby UFOs
    for (const other of this.enemies) {
      if (other.alive && other !== primaryUfo && dist3(m.pos, other.pos) < 42) {
        this._damageUfo(other, m.damage * 0.5);
      }
    }
    this._spawnExplosion(m.pos, '#ffbe3b', 1.25);
    this.audio.playExplosion(1.15);
    this.input.rumble(0.45, 0.6, 180);
  }

  // `lockedOn`: a missile homing on one part of the station threads past everything else
  _checkBossHit(segA, segB, damage, extraRadius = 3.5, lockedOn = null) {
    const boss = this.boss;
    const lockedPart = boss.parts.includes(lockedOn) ? lockedOn : null;
    // Check subsystems first
    for (const part of boss.parts) {
      if (!part.alive || (lockedPart && part !== lockedPart)) continue;
      if (this._segmentHitsSphere(segA, segB, part.worldPos, part.radius + extraRadius)) {
        part.hp -= damage;
        part.hitFlash = 0.12;
        this._spawnSparks(segB, '#ffbe3b', 7);

        if (part.hp <= 0) {
          part.alive = false;
          this.score += part.kind === 'generator' ? 800 : 500;
          this._saveHighScore();
          this._spawnExplosion(part.worldPos, part.kind === 'generator' ? '#38f2ff' : '#ff385c', 1.6);
          this.audio.playExplosion(1.4);
          this.screenShake = Math.max(this.screenShake, 0.7);
          this.input.rumble(0.5, 0.7, 220);

          this._updateBossPartTransforms();
          if (part.kind === 'generator') {
            if (boss.activeGenerators === 0) {
              this.audio.playShieldDown();
              this._spawnShockwave(boss.pos, 95, '#38f2ff', 0.85);
              this.showBanner(
                'STATION SHIELDS DOWN!',
                'CENTRAL REACTOR CORE EXPOSED — OPEN FIRE!',
                '#ffbe3b',
                3.6
              );
            } else {
              this.showBanner(
                'SHIELD GENERATOR DESTROYED',
                `${boss.activeGenerators} GENERATORS REMAINING`,
                '#38f2ff',
                2.2
              );
            }
          }
        }
        return true;
      }
    }

    if (lockedPart) return false;

    // Check Central Reactor Core
    if (this._segmentHitsSphere(segA, segB, boss.pos, 26 + extraRadius)) {
      if (boss.activeGenerators > 0) {
        boss.shieldFlash = 0.22;
        this._spawnSparks(segB, '#38f2ff', 6);
        this.audio.playUiBlip(320);
        if (this.banner.timer <= 0.2) {
          this.showBanner('CORE SHIELDED!', 'DESTROY ALL 4 SHIELD GENERATORS FIRST', '#38f2ff', 1.8);
        }
      } else {
        boss.coreHp -= damage;
        boss.coreHitFlash = 0.12;
        this._spawnSparks(segB, '#ff385c', 9);
        if (boss.coreHp <= 0) {
          this._destroyBoss();
        }
      }
      return true;
    }

    return false;
  }

  _destroyBoss() {
    const boss = this.boss;
    boss.alive = false;
    boss.coreTarget.alive = false;
    boss.coreTarget.hp = 0;
    this.score += 5000 * this.level;
    this._saveHighScore();

    // Clear remaining escort UFOs in the shockwave
    for (const ufo of this.enemies) {
      if (ufo.alive) {
        ufo.alive = false;
        this._spawnExplosion(ufo.pos, '#ff47e0', 1.0);
      }
    }
    this.enemies = [];

    // Massive cascading 80s vector explosion
    this._spawnExplosion(boss.pos, '#ff47e0', 3.4);
    this._spawnExplosion(add3(boss.pos, { x: 40, y: 20, z: -20 }), '#ffbe3b', 2.4);
    this._spawnExplosion(add3(boss.pos, { x: -45, y: -15, z: 25 }), '#38f2ff', 2.4);
    this._spawnShockwave(boss.pos, 210, '#ffbe3b', 1.3);
    this._spawnShockwave(boss.pos, 150, '#ff47e0', 1.0);

    this.audio.playExplosion(2.4);
    this.screenShake = 1.6;
    this.input.rumble(0.9, 1.0, 550);
    this.showBanner(
      'KILLER STATION DESTROYED!',
      `LEVEL ${lvl(this.level)} CLEARED  //  +${5000 * this.level} BONUS`,
      '#4dff91',
      3.5
    );
    this.bossDeathTimer = 2.6;
    // Nothing left in flight may spoil the win
    this.lasers = this.lasers.filter((b) => b.fromPlayer);
    this.player.invulnTimer = 10;
  }

  _damageUfo(ufo, dmg) {
    ufo.hp -= dmg;
    ufo.hitFlash = 0.11;
    if (ufo.hp <= 0 && ufo.alive) {
      ufo.alive = false;
      this.score += ufo.score;
      this.kills++;
      if (!ufo.escort) this.levelKills++;
      this._saveHighScore();
      const col = ufo.type === 'heavy' ? '#ffbe3b' : ufo.type === 'interceptor' ? '#ff47e0' : '#ff385c';
      this._spawnExplosion(ufo.pos, col, ufo.type === 'heavy' ? 1.55 : 1.0);
      this.audio.playExplosion(ufo.type === 'heavy' ? 1.3 : 0.9);
      this.input.rumble(0.25, 0.35, 110);
    }
  }

  _damagePlayer(dmg, sourcePos = null) {
    const p = this.player;
    if (!p.alive || p.invulnTimer > 0) return;

    const absorbed = Math.min(p.shields, dmg * SHIELD_ABSORB);
    const hullBefore = p.hull;
    p.shields -= absorbed;
    p.hull = Math.max(0, p.hull - (dmg - absorbed));
    this._addCrack(hullBefore, sourcePos);

    p.shieldFlash = 0.95;
    p.shieldFlashColor = '#ff385c';
    p.invulnTimer = 0.18;
    this.screenShake = Math.max(this.screenShake, 0.85);
    this.audio.playShieldHit();
    this.input.rumble(0.65, 0.85, 210);

    if (p.hull <= 0) this._destroyPlayer();
  }

  _destroyPlayer() {
    const p = this.player;
    p.alive = false;
    p.boosting = false;
    this.deathTimer = 2;
    this.banner.timer = 0;
    this._saveHighScore();
    // The canopy gives way completely
    for (let i = 0; i < 7; i++) this._addCrack(100, null, 0.5);
    this._spawnExplosion(addScaled3(p.pos, p.basis.forward, 14), '#38f2ff', 2.6);
    this.screenShake = 1.6;
    this.audio.playExplosion(2.0);
    this.audio.setEngine(0, false, false);
  }

  _updateDeath(dt) {
    const slow = dt * 0.4;
    this._updateCamera(slow);
    this._updateStarfield();
    this._updateEffects(slow);
    this.deathTimer -= dt;
    if (this.deathTimer <= 0) {
      this.endScreenTime = 0;
      this.audio.playGameOver();
      this.setState('GAME_OVER');
    }
  }

  // Fracture the screen where the hit landed. `x`/`y` are -1..1 screen positions; arm points
  // are offsets in units of the smaller screen dimension, so cracks survive window resizing.
  _addCrack(hullBefore, sourcePos, minSize = 0) {
    const p = this.player;
    const lost = hullBefore - p.hull;
    let angle = Math.random() * Math.PI * 2;
    if (sourcePos) {
      const rel = sub3(sourcePos, p.pos);
      angle = Math.atan2(-dot3(rel, p.basis.up), dot3(rel, p.basis.right)) + randomRange(-1.2, 1.2);
    }
    const r = randomRange(0.62, 1.05); // toward the edges, so targets stay visible
    const size = Math.max(minSize, Math.min(0.55, 0.08 + lost * 0.018 + (1 - p.hull / p.maxHull) * 0.16));

    const arms = [];
    const armCount = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < armCount; i++) {
      let dir = ((i + randomRange(-0.3, 0.3)) / armCount) * Math.PI * 2;
      const len = size * randomRange(0.45, 1);
      const steps = 4 + Math.floor(Math.random() * 3);
      const pts = [{ x: 0, y: 0 }];
      for (let k = 0; k < steps; k++) {
        dir += randomRange(-0.22, 0.22);
        const last = pts[pts.length - 1];
        pts.push({ x: last.x + (Math.cos(dir) * len) / steps, y: last.y + (Math.sin(dir) * len) / steps });
        if (k > 0 && Math.random() < 0.18) {
          const fork = dir + (Math.random() < 0.5 ? -1 : 1) * randomRange(0.5, 1);
          const tip = pts[pts.length - 1];
          const forkLen = len * randomRange(0.15, 0.35);
          arms.push([tip, { x: tip.x + Math.cos(fork) * forkLen, y: tip.y + Math.sin(fork) * forkLen }]);
        }
      }
      arms.push(pts);
    }
    // Broken concentric rings between the main arms give the spider-web look
    const mains = arms.filter((a) => a[0].x === 0 && a[0].y === 0);
    for (const ring of [1, 2]) {
      mains.forEach((a, i) => {
        if (Math.random() < 0.65) arms.push([a[ring], mains[(i + 1) % mains.length][ring]]);
      });
    }

    this.cracks.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r, arms, hullBefore, time: this.time });
  }

  // Patching the hull also seals the cracks from the damage it undid
  _repairHull(amount) {
    const p = this.player;
    p.hull = Math.min(p.maxHull, p.hull + amount);
    this.cracks = this.cracks.filter((c) => c.hullBefore > p.hull);
  }

  _updateLevelProgression(dt) {
    if (this.bossDeathTimer > 0) {
      this.bossDeathTimer -= dt;
      if (this.bossDeathTimer <= 0) {
        this.endScreenTime = 0;
        this.audio.playVictory();
        this.setState('VICTORY');
      }
      return;
    }

    if (this.phase === 'FLEET') {
      this.spawnTimer -= dt;
      if (this.roster.length && this.spawnTimer <= 0 && this.enemies.length < this.config.maxActive) {
        this._spawnUfoAhead(this.roster.shift());
        this.spawnTimer = 1.8;
      }
      if (this.levelKills >= this.config.quota) {
        this.phase = 'WARNING';
        this.phaseTitle = 'KILLER STATION INBOUND';
        this.bossWarningTimer = 3.4;
        this.audio.playBossWarning();
        this.showBanner(
          'WARNING: KILLER STATION INBOUND',
          'DESTROY ALL 4 SHIELD GENERATORS TO EXPOSE THE CORE',
          '#ff385c',
          4.6
        );
      }
    } else if (this.phase === 'WARNING') {
      this.bossWarningTimer -= dt;
      if (this.bossWarningTimer <= 0) {
        this.phase = 'BOSS';
        this.phaseTitle = 'BOSS // KILLER STATION';
        this._spawnBoss();
      }
    }
  }

  _segmentHitsSphere(a, b, center, radius) {
    const ab = sub3(b, a);
    const abLenSq = dot3(ab, ab);
    if (abLenSq < 1e-6) {
      return dist3(a, center) <= radius;
    }
    const t = clamp(dot3(sub3(center, a), ab) / abLenSq, 0, 1);
    const closest = addScaled3(a, ab, t);
    const diff = sub3(closest, center);
    return dot3(diff, diff) <= radius * radius;
  }

  _spawnSparks(pos, color, count = 6) {
    for (let i = 0; i < count; i++) {
      const dir = randomUnitVec3();
      this.shards.push({
        pos: clone3(pos),
        vel: scale3(dir, randomRange(30, 110)),
        axis: randomUnitVec3(),
        halfLen: randomRange(1.4, 3.2),
        color,
        life: randomRange(0.25, 0.55),
        maxLife: 0.55,
      });
    }
  }

  _spawnExplosion(pos, color, scale = 1.0) {
    const count = Math.round(22 * scale);
    const palette = [color, '#ffbe3b', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const dir = randomUnitVec3();
      const maxLife = randomRange(0.55, 1.35);
      this.shards.push({
        pos: clone3(pos),
        vel: scale3(dir, randomRange(35, 145) * Math.sqrt(scale)),
        axis: randomUnitVec3(),
        halfLen: randomRange(2.4, 6.2) * Math.sqrt(scale),
        color: palette[i % palette.length],
        life: maxLife,
        maxLife,
      });
    }
    this._spawnShockwave(pos, 32 * scale, color, 0.55 + scale * 0.15);
  }

  _spawnShockwave(pos, maxRadius, color, duration = 0.65) {
    this.shockwaves.push({
      pos: clone3(pos),
      basis: basisFromForward(randomUnitVec3()),
      radius: 4,
      maxRadius,
      color,
      life: duration,
      maxLife: duration,
    });
  }

  _updateEffects(dt) {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shards.splice(i, 1);
        continue;
      }
      s.pos = addScaled3(s.pos, s.vel, dt);
      s.vel = scale3(s.vel, 1 - 1.4 * dt);
      // Spin shard axis
      const a = 4.5 * dt;
      const nx = s.axis.x * Math.cos(a) - s.axis.z * Math.sin(a);
      const nz = s.axis.x * Math.sin(a) + s.axis.z * Math.cos(a);
      s.axis.x = nx;
      s.axis.z = nz;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const r = this.shockwaves[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      r.radius = lerp(4, r.maxRadius, 1 - Math.pow(1 - prog, 2));
    }
  }
}
