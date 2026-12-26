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

    this.sector = 1;
    this.wave = 1;
    this.waveTitle = 'WAVE 1 // UFO SCOUTS';
    this.score = 0;
    this.kills = 0;
    this.highScore = this._loadHighScore();

    this.screenShake = 0;
    this.lowShieldBeepTimer = 0;
    this.droneSpawnTimer = 14;
    this.waveDelayTimer = 0;
    this.pendingBossSpawn = false;
    this.bossDeathTimer = 0;

    this.banner = { title: '', sub: '', color: '#38f2ff', timer: 0 };

    this.stars = [];
    this.enemies = [];
    this.drones = [];
    this.lasers = [];
    this.missiles = [];
    this.shards = [];
    this.shockwaves = [];
    this.boss = null;

    this.missileLock = {
      target: null,
      progress: 0,
      locked: false,
      tickTimer: 0,
      graceTimer: 0,
      manualPinned: false,
    };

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

  _createPlayer() {
    return {
      pos: { x: 0, y: 0, z: 0 },
      basis: createBasis(),
      angVel: { yaw: 0, pitch: 0, roll: 0 },
      throttle: 0.32,
      minSpeed: 8,
      maxSpeed: 96,
      boostSpeed: 158,
      speed: 36,
      boosting: false,
      boostEnergy: 1.0,
      shields: 100,
      maxShields: 100,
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

  startNewGame(sector = 1, keepScore = false) {
    this.audio.init();
    this.input.centerMouse();

    if (!keepScore) {
      this.score = 0;
      this.kills = 0;
    }

    this.sector = sector;
    this.wave = 1;
    this.enemies = [];
    this.drones = [];
    this.lasers = [];
    this.missiles = [];
    this.shards = [];
    this.shockwaves = [];
    this.boss = null;
    this.screenShake = 0;
    this.waveDelayTimer = 0;
    this.pendingBossSpawn = false;
    this.bossDeathTimer = 0;
    this.droneSpawnTimer = 26;
    this.missileLock = { target: null, progress: 0, locked: false, tickTimer: 0, graceTimer: 0, manualPinned: false };

    this.player = this._createPlayer();
    this.cameraPos = addScaled3(this.player.pos, this.player.basis.forward, -16);
    this.cameraBasis = cloneBasis(this.player.basis);

    if (this.openingSequence && sector === 1 && !keepScore) {
      this.setState('INTRO');
      this.openingSequence.start(this);
      return;
    }

    this.setState('PLAYING');
    this._startWave(1);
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

  _startWave(waveNum) {
    this.wave = waveNum;
    const sBonus = this.sector - 1;

    if (waveNum === 1) {
      this.waveTitle = 'WAVE 1 // UFO SCOUTS';
      this.showBanner(
        `SECTOR ${String(this.sector).padStart(2, '0')} — WAVE 1`,
        'RETRO UFO SCOUT SQUADRON DETECTED',
        '#38f2ff',
        3.2
      );
      const count = 5 + Math.min(3, sBonus);
      for (let i = 0; i < count; i++) {
        this._spawnUfoAroundPlayer('scout', 260, 440);
      }
    } else if (waveNum === 2) {
      this.waveTitle = 'WAVE 2 // INTERCEPTOR WING';
      this.showBanner(
        'WAVE 2 — INTERCEPTOR WING',
        'FAST WAR SAUCERS INBOUND — USE HOMING MISSILES',
        '#ff47e0',
        3.4
      );
      const scouts = 3 + Math.min(2, sBonus);
      const inters = 3 + Math.min(2, sBonus);
      for (let i = 0; i < scouts; i++) this._spawnUfoAroundPlayer('scout', 270, 460);
      for (let i = 0; i < inters; i++) this._spawnUfoAroundPlayer('interceptor', 300, 500);
      this._spawnRepairDrone();
    } else if (waveNum === 3) {
      this.waveTitle = 'WAVE 3 // HEAVY WAR SAUCERS';
      this.showBanner(
        'WAVE 3 — HEAVY WAR SAUCERS',
        'HEAVY COMMAND SAUCERS DETECTED',
        '#ffbe3b',
        3.4
      );
      const heavies = 2 + Math.min(2, sBonus);
      const inters = 3 + Math.min(2, sBonus);
      for (let i = 0; i < heavies; i++) this._spawnUfoAroundPlayer('heavy', 320, 520);
      for (let i = 0; i < inters; i++) this._spawnUfoAroundPlayer('interceptor', 280, 480);
      this._spawnRepairDrone();
    } else if (waveNum === 4) {
      this.waveTitle = 'BOSS // ALIEN STARBASE';
      this.pendingBossSpawn = true;
      this.waveDelayTimer = 2.6;
      this.audio.playBossWarning();
      this.showBanner(
        'WARNING: ALIEN STARBASE DETECTED',
        'DESTROY ALL 4 SHIELD GENERATORS TO EXPOSE THE CORE',
        '#ff385c',
        4.4
      );
    }
  }

  _spawnUfoAroundPlayer(type, minR, maxR) {
    const dir = norm3({
      x: randomRange(-1, 1),
      y: randomRange(-0.45, 0.45),
      z: randomRange(0.25, 1),
    });
    const worldDir = norm3(
      add3(
        add3(scale3(this.player.basis.right, dir.x), scale3(this.player.basis.up, dir.y)),
        scale3(this.player.basis.forward, dir.z)
      )
    );
    const pos = addScaled3(this.player.pos, worldDir, randomRange(minR, maxR));
    this._spawnUfo(type, pos);
  }

  _spawnUfo(type, pos) {
    const mult = 1 + (this.sector - 1) * 0.2;
    const cfg =
      type === 'heavy'
        ? { hp: Math.round(135 * mult), speed: 34, scale: 1.35, radius: 13.5, score: 450, fireCd: 2.6, label: 'HEAVY SAUCER' }
        : type === 'interceptor'
          ? { hp: Math.round(62 * mult), speed: 56, scale: 1.05, radius: 9.8, score: 250, fireCd: 2.3, label: 'INTERCEPTOR' }
          : { hp: Math.round(40 * mult), speed: 42, scale: 1.0, radius: 8.6, score: 150, fireCd: 2.85, label: 'UFO SCOUT' };

    this.enemies.push({
      id: Math.random().toString(36).slice(2),
      type,
      label: cfg.label,
      pos: clone3(pos),
      vel: { x: 0, y: 0, z: 0 },
      basis: createBasis(),
      spinAngle: Math.random() * Math.PI * 2,
      spinRate: type === 'interceptor' ? 2.8 : 1.75,
      hp: cfg.hp,
      maxHp: cfg.hp,
      speed: cfg.speed,
      scale: cfg.scale,
      radius: cfg.radius,
      score: cfg.score,
      fireTimer: randomRange(1.8, cfg.fireCd + 1.5),
      fireCd: cfg.fireCd,
      aiMode: 'approach',
      aiTimer: randomRange(3.8, 6.2),
      orbitOffset: randomUnitVec3(),
      hitFlash: 0,
      alive: true,
    });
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
      'FLY THROUGH GREEN BEACON FOR +45% SHIELDS & +4 MISSILES',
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
    const mult = 1 + (this.sector - 1) * 0.28;
    const pos = addScaled3(this.player.pos, this.player.basis.forward, 460);
    const boss = {
      pos,
      basis: createBasis(),
      coreBasis: createBasis(),
      shieldBasis: createBasis(),
      coreHp: Math.round(320 * mult),
      coreMaxHp: Math.round(320 * mult),
      coreHitFlash: 0,
      shieldFlash: 0,
      activeGenerators: 4,
      escortTimer: 9,
      alive: true,
      parts: [],
      coreTarget: {
        id: 'boss-core',
        kind: 'boss-core',
        label: 'STARBASE CORE',
        pos,
        worldPos: pos,
        hp: Math.round(320 * mult),
        maxHp: Math.round(320 * mult),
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
        hp: Math.round(110 * mult),
        maxHp: Math.round(110 * mult),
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
        hp: Math.round(90 * mult),
        maxHp: Math.round(90 * mult),
        radius: 14,
        fireTimer: randomRange(1.5, 3.2),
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

    this._updatePlayer(safeDt, inp);
    this._updateCamera(safeDt);
    this._updateStarfield();
    this._updateMissileLock(safeDt);
    this._updateEnemies(safeDt);
    this._updateBoss(safeDt);
    this._updateDrones(safeDt);
    this._updateLasers(safeDt);
    this._updateMissiles(safeDt);
    this._updateEffects(safeDt);
    this._updateWaveProgression(safeDt);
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

    // Smooth, steady angular velocity so targeting aliens feels controlled
    const yawRateMax = 1.55;
    const pitchRateMax = 1.45;
    const rollRateMax = 2.1;

    const targetYaw = inp.yaw * yawRateMax;
    const targetPitch = inp.pitch * pitchRateMax;
    let targetRoll = inp.roll * rollRateMax;

    // Subtle automatic roll-into-turn when player isn't manually rolling
    if (Math.abs(inp.roll) < 0.05 && !inp.autoLevel) {
      targetRoll = inp.yaw * 0.36;
    }

    const resp = 1 - Math.exp(-9.5 * dt);
    p.angVel.yaw = lerp(p.angVel.yaw, targetYaw, resp);
    p.angVel.pitch = lerp(p.angVel.pitch, targetPitch, resp);
    p.angVel.roll = lerp(p.angVel.roll, targetRoll, resp);

    rotateBasisYaw(p.basis, p.angVel.yaw * dt);
    rotateBasisPitch(p.basis, p.angVel.pitch * dt);
    rotateBasisRoll(p.basis, p.angVel.roll * dt);

    // Auto-level horizon assist when holding R / Xbox D-Pad Left
    if (inp.autoLevel) {
      const leveled = basisFromForward(p.basis.forward, { x: 0, y: 1, z: 0 });
      p.basis = lerpBasis(p.basis, leveled, 1 - Math.exp(-6 * dt));
    }

    orthonormalizeBasis(p.basis);

    // W = Accelerate, S = Slow Down (+ Brake & Afterburner Boost)
    p.throttle = clamp(p.throttle + inp.throttleDelta, 0, 1);

    const canBoost = inp.boost && p.boostEnergy > 0.05;
    p.boosting = canBoost;
    if (canBoost) {
      p.boostEnergy = Math.max(0, p.boostEnergy - dt * 0.38);
    } else {
      p.boostEnergy = Math.min(1, p.boostEnergy + dt * 0.22);
    }

    let desiredSpeed = lerp(p.minSpeed, p.maxSpeed, p.throttle);
    if (inp.brake) desiredSpeed = 6;
    if (p.boosting) desiredSpeed = p.boostSpeed;

    p.speed = lerp(p.speed, desiredSpeed, 1 - Math.exp(-5.0 * dt));
    p.pos = addScaled3(p.pos, p.basis.forward, p.speed * dt);

    // Soft sector boundary leash so action stays near the arena center
    const arenaRadius = 860;
    const distFromOrigin = len3(p.pos);
    if (distFromOrigin > arenaRadius) {
      const inward = scale3(norm3(p.pos), -1);
      p.pos = addScaled3(p.pos, inward, (distFromOrigin - arenaRadius) * 0.15);
    }

    // Update subtle engine synth hum
    const spdNorm = clamp((p.speed - p.minSpeed) / (p.maxSpeed - p.minSpeed), 0, 1);
    this.audio.setEngine(spdNorm, p.boosting, true);

    // Timers
    if (p.laserCooldown > 0) p.laserCooldown -= dt;
    if (p.laserFlash > 0) p.laserFlash -= dt;
    if (p.missileCooldown > 0) p.missileCooldown -= dt;
    if (p.droneCooldown > 0) p.droneCooldown = Math.max(0, p.droneCooldown - dt);
    if (p.shieldFlash > 0) p.shieldFlash = Math.max(0, p.shieldFlash - dt * 2.2);
    if (p.invulnTimer > 0) p.invulnTimer -= dt;

    // Low shields cockpit warning beep
    if (p.shields <= 25 && p.shields > 0) {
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
      p.missileCooldown = 0.45;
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
    const lockedTarget = this.missileLock.locked && this.missileLock.target?.alive ? this.missileLock.target : null;

    this.missiles.push({
      pos: startPos,
      basis: cloneBasis(p.basis),
      speed: 245 + p.speed * 0.35,
      turnRate: 6.4,
      damage: 85,
      target: lockedTarget,
      trail: [clone3(startPos)],
      trailTimer: 0,
      life: 6.5,
    });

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
        { x: 0, y: 4.8, z: p.boosting ? -19.5 : -16.8 },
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

    // Sort candidates by forward alignment + proximity
    const scored = candidates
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

    this.missileLock.target = next;
    this.missileLock.progress = 0.25;
    this.missileLock.locked = false;
    this.missileLock.tickTimer = 0.04;
    this.missileLock.graceTimer = 2.0;
    this.missileLock.manualPinned = true;
    this.audio.playLockTick(0.4);
  }

  _updateMissileLock(dt) {
    const p = this.player;
    const candidates = this._collectLockableTargets();
    const SEEKER_COS = 0.78; // Generous ~38-degree missile seeker cone

    // Helper: check if a target is still alive & how well aligned it is
    const evalTarget = (t) => {
      if (!t || !t.alive) return null;
      const tPos = t.worldPos || t.pos;
      const toT = sub3(tPos, p.pos);
      const d = len3(toT);
      if (d < 12 || d > 1300) return null;
      const align = dot3(scale3(toT, 1 / d), p.basis.forward);
      return { d, align };
    };

    // 1. If we already have a current target, check sticky retention / grace timer
    let activeTarget = null;
    let inSeekerCone = false;
    if (this.missileLock.target && this.missileLock.target.alive) {
      const info = evalTarget(this.missileLock.target);
      if (info) {
        if (info.align >= SEEKER_COS) {
          activeTarget = this.missileLock.target;
          inSeekerCone = true;
          this.missileLock.graceTimer = 1.45;
        } else if (this.missileLock.manualPinned && info.align > 0.25) {
          // Keep manually targeted enemy tracked while in front hemisphere
          activeTarget = this.missileLock.target;
          inSeekerCone = info.align >= 0.65;
          this.missileLock.graceTimer = 1.2;
        } else if (this.missileLock.graceTimer > 0) {
          // Brief grace period so maneuvering doesn't instantly wipe missile lock
          this.missileLock.graceTimer -= dt;
          activeTarget = this.missileLock.target;
          inSeekerCone = false;
        }
      }
    }

    // 2. Otherwise auto-acquire best alien inside the forward seeker cone
    if (!activeTarget) {
      let best = null;
      let bestScore = -Infinity;
      for (const t of candidates) {
        const info = evalTarget(t);
        if (!info || info.align < SEEKER_COS) continue;
        const score = info.align - info.d * 0.00008;
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }
      if (best) {
        activeTarget = best;
        inSeekerCone = true;
        this.missileLock.progress = 0.12;
        this.missileLock.locked = false;
        this.missileLock.tickTimer = 0.05;
        this.missileLock.graceTimer = 1.45;
        this.missileLock.manualPinned = false;
      }
    }

    if (!activeTarget) {
      this.missileLock.target = null;
      this.missileLock.progress = 0;
      this.missileLock.locked = false;
      this.missileLock.tickTimer = 0;
      this.missileLock.graceTimer = 0;
      this.missileLock.manualPinned = false;
      return;
    }

    this.missileLock.target = activeTarget;

    if (inSeekerCone) {
      if (!this.missileLock.locked) {
        this.missileLock.progress = Math.min(1, this.missileLock.progress + dt * 1.85);
        this.missileLock.tickTimer -= dt;
        if (this.missileLock.progress >= 1) {
          this.missileLock.locked = true;
          this.audio.playLockAcquired();
          this.input.rumble(0.18, 0.08, 70);
        } else if (this.missileLock.tickTimer <= 0) {
          this.audio.playLockTick(this.missileLock.progress);
          this.missileLock.tickTimer = lerp(0.15, 0.07, this.missileLock.progress);
        }
      }
    } else if (!this.missileLock.locked) {
      // Gentle decay while outside cone before full lock
      this.missileLock.progress = Math.max(0.05, this.missileLock.progress - dt * 0.45);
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
          ufo.orbitOffset = randomUnitVec3();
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

      const targetVel = scale3(desiredDir, ufo.speed);
      ufo.vel = lerp3(ufo.vel, targetVel, 1 - Math.exp(-1.9 * dt));
      ufo.pos = addScaled3(ufo.pos, ufo.vel, dt);

      // Classic flying saucer spin + subtle wobble
      ufo.spinAngle += ufo.spinRate * dt;
      ufo.basis = createBasis();
      rotateBasisYaw(ufo.basis, ufo.spinAngle);
      rotateBasisPitch(ufo.basis, Math.sin(this.time * 1.8 + ufo.spinAngle * 0.2) * 0.14);

      // UFO Laser Firing
      ufo.fireTimer -= dt;
      if (ufo.fireTimer <= 0 && dist < 520 && dist > 75) {
        this._fireUfoLaser(ufo);
        ufo.fireTimer = ufo.fireCd * randomRange(0.85, 1.35);
      }

      // Ship-to-UFO collision
      if (dist < ufo.radius + 6.5) {
        this._damagePlayer(16);
        this._damageUfo(ufo, 45);
        ufo.pos = addScaled3(ufo.pos, dirToPlayer, -38);
      }
    }

    this.enemies = this.enemies.filter((e) => e.alive);
  }

  _fireUfoLaser(ufo) {
    const p = this.player;
    const dist = dist3(ufo.pos, p.pos);
    const boltSpeed = ufo.type === 'interceptor' ? 225 : 192;
    const leadT = (dist / boltSpeed) * 0.4;
    const aimTarget = add3(
      addScaled3(p.pos, p.basis.forward, p.speed * leadT),
      scale3(randomUnitVec3(), ufo.type === 'heavy' ? 14 : 18)
    );
    const dir = norm3(sub3(aimTarget, ufo.pos));
    const col = ufo.type === 'heavy' ? '#ffbe3b' : ufo.type === 'interceptor' ? '#ff47e0' : '#ff385c';

    this.lasers.push({
      pos: clone3(ufo.pos),
      dir,
      speed: boltSpeed,
      length: 19,
      damage: ufo.type === 'heavy' ? 12 : 8,
      color: col,
      fromPlayer: false,
      life: 2.8,
    });

    if (dist < 420) {
      this.audio.playEnemyLaser();
    }
  }

  _updateBoss(dt) {
    if (!this.boss || !this.boss.alive) return;
    const boss = this.boss;

    if (boss.coreHitFlash > 0) boss.coreHitFlash -= dt;
    if (boss.shieldFlash > 0) boss.shieldFlash -= dt;

    // Majestic menacing Alien Starbase rotation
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
      boss.pos = addScaled3(boss.pos, norm3(toPlayer), 26 * dt);
    }

    this._updateBossPartTransforms();

    // Update turrets & firing
    for (const part of boss.parts) {
      if (!part.alive) continue;
      if (part.hitFlash > 0) part.hitFlash -= dt;

      if (part.kind === 'turret') {
        part.fireTimer -= dt;
        const d = dist3(part.worldPos, this.player.pos);
        if (part.fireTimer <= 0 && d < 660) {
          const aim = add3(
            addScaled3(this.player.pos, this.player.basis.forward, this.player.speed * 0.32),
            scale3(randomUnitVec3(), 11)
          );
          const dir = norm3(sub3(aim, part.worldPos));
          this.lasers.push({
            pos: addScaled3(part.worldPos, dir, 12),
            dir,
            speed: 235,
            length: 26,
            damage: 11,
            color: '#ff47e0',
            fromPlayer: false,
            life: 3.4,
          });
          if (d < 520) this.audio.playEnemyLaser();
          part.fireTimer = randomRange(2.3, 3.5);
        }
      }
    }

    // Periodically launch escort Scout UFOs from the Starbase
    boss.escortTimer -= dt;
    if (boss.escortTimer <= 0 && this.enemies.length < 3) {
      const side = randomUnitVec3();
      const spawnPos = addScaled3(boss.pos, side, 105);
      this._spawnUfo('scout', spawnPos);
      boss.escortTimer = 11.5;
    }

    // Starbase collision protection (push ship back with shield damage if crashing into hull)
    if (dPlayer < 46) {
      this._damagePlayer(20);
      const push = norm3(sub3(this.player.pos, boss.pos));
      this.player.pos = addScaled3(boss.pos, push, 58);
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
        p.shieldFlash = 0.85;
        p.shieldFlashColor = '#4dff91';

        this.audio.playDronePickup();
        this.input.rumble(0.3, 0.15, 180);
        this._spawnShockwave(drone.pos, 32, '#4dff91', 0.45);
        this.showBanner(
          'RESUPPLY & REPAIR COMPLETE',
          `+${Math.round(shieldAdd)}% SHIELDS   //   +${missileAdd} HOMING MISSILES`,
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

        // Check Alien Starbase parts & core
        if (!hit && this.boss && this.boss.alive) {
          hit = this._checkBossHit(prevPos, bolt.pos, bolt.damage);
        }
      } else {
        // Enemy laser vs Hero Ship
        if (this._segmentHitsSphere(prevPos, bolt.pos, p.pos, 7.2)) {
          this._damagePlayer(bolt.damage);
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

      // Homing guidance toward locked target
      if (m.target && m.target.alive) {
        const tPos = m.target.worldPos || m.target.pos;
        const desired = norm3(sub3(tPos, m.pos));
        const newFwd = norm3(lerp3(m.basis.forward, desired, clamp(m.turnRate * dt, 0, 1)));
        m.basis = basisFromForward(newFwd, m.basis.up);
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
        if (this._checkBossHit(prevPos, m.pos, m.damage, 8)) {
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

  _checkBossHit(segA, segB, damage, extraRadius = 3.5) {
    const boss = this.boss;
    // Check subsystems first
    for (const part of boss.parts) {
      if (!part.alive) continue;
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
                'STARBASE SHIELDS DOWN!',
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
    this.score += 5000 * this.sector;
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
      'ALIEN STARBASE DESTROYED!',
      `SECTOR ${String(this.sector).padStart(2, '0')} CLEARED  //  +${5000 * this.sector} BONUS`,
      '#4dff91',
      3.5
    );
    this.bossDeathTimer = 2.6;
  }

  _damageUfo(ufo, dmg) {
    ufo.hp -= dmg;
    ufo.hitFlash = 0.11;
    if (ufo.hp <= 0 && ufo.alive) {
      ufo.alive = false;
      this.score += ufo.score;
      this.kills++;
      this._saveHighScore();
      const col = ufo.type === 'heavy' ? '#ffbe3b' : ufo.type === 'interceptor' ? '#ff47e0' : '#ff385c';
      this._spawnExplosion(ufo.pos, col, ufo.type === 'heavy' ? 1.55 : 1.0);
      this.audio.playExplosion(ufo.type === 'heavy' ? 1.3 : 0.9);
      this.input.rumble(0.25, 0.35, 110);
    }
  }

  _damagePlayer(dmg) {
    const p = this.player;
    if (!p.alive || p.invulnTimer > 0) return;

    p.shields = Math.max(0, p.shields - dmg);
    p.shieldFlash = 0.95;
    p.shieldFlashColor = '#ff385c';
    p.invulnTimer = 0.18;
    this.screenShake = Math.max(this.screenShake, 0.85);
    this.audio.playShieldHit();
    this.input.rumble(0.65, 0.85, 210);

    if (p.shields <= 0) {
      p.alive = false;
      this._saveHighScore();
      this._spawnExplosion(p.pos, '#38f2ff', 2.2);
      this.audio.playExplosion(2.0);
      this.audio.playGameOver();
      this.audio.setEngine(0, false, false);
      this.setState('GAME_OVER');
    }
  }

  _updateWaveProgression(dt) {
    if (this.bossDeathTimer > 0) {
      this.bossDeathTimer -= dt;
      if (this.bossDeathTimer <= 0) {
        this.audio.playVictory();
        this.setState('VICTORY');
      }
      return;
    }

    if (this.pendingBossSpawn) {
      this.waveDelayTimer -= dt;
      if (this.waveDelayTimer <= 0) {
        this.pendingBossSpawn = false;
        this._spawnBoss();
      }
      return;
    }

    if (this.wave < 4 && this.enemies.length === 0) {
      if (this.waveDelayTimer <= 0) {
        this.waveDelayTimer = 2.0;
        this.showBanner(`WAVE ${this.wave} CLEARED`, 'PREPARING NEXT INTERCEPT...', '#4dff91', 1.9);
      } else {
        this.waveDelayTimer -= dt;
        if (this.waveDelayTimer <= 0) {
          this._startWave(this.wave + 1);
        }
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
