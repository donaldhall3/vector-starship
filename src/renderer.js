// 3D Vector Phosphor Graphics Engine & Arcade HUD Renderer
import {
  addScaled3,
  clamp,
  clipSegmentNear,
  dist3,
  localToWorld,
  sub3,
  worldToCamera,
} from './math3d.js';
import { MESHES } from './meshes.js';
import { FLIGHT, SEEKER } from './game.js';

export class VectorRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.fov = 72; // degrees
    this.focal = 600;
    this.baseFocal = 600;
    this.nearZ = 1.4;
    this.resize();
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.baseFocal = (Math.min(this.width, this.height) * 0.5) / Math.tan((this.fov * Math.PI) / 360);
    this.focal = this.baseFocal;
  }

  projectPoint(camPt) {
    if (camPt.z < this.nearZ) return null;
    const invZ = this.focal / camPt.z;
    return {
      x: this.width * 0.5 + camPt.x * invZ,
      y: this.height * 0.5 - camPt.y * invZ,
      z: camPt.z,
      scale: invZ,
    };
  }

  // Batched phosphor vector line collector for silky 60fps glow
  _beginVectorBatch() {
    this._batches = new Map();
  }

  _queueLine(x1, y1, x2, y2, color, alpha = 1, width = 1.45) {
    // Coarse off-screen reject
    const pad = 80;
    if (
      (x1 < -pad && x2 < -pad) ||
      (x1 > this.width + pad && x2 > this.width + pad) ||
      (y1 < -pad && y2 < -pad) ||
      (y1 > this.height + pad && y2 > this.height + pad)
    ) {
      return;
    }
    const aBucket = Math.round(clamp(alpha, 0.08, 1) * 10) / 10;
    const wBucket = Math.round(width * 10) / 10;
    const key = `${color}|${aBucket}|${wBucket}`;
    let list = this._batches.get(key);
    if (!list) {
      list = { color, alpha: aBucket, width: wBucket, segs: [] };
      this._batches.set(key, list);
    }
    list.segs.push(x1, y1, x2, y2);
  }

  _flushVectorBatch() {
    const ctx = this.ctx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const batch of this._batches.values()) {
      const segs = batch.segs;
      if (segs.length === 0) continue;

      // Pass 1: Phosphor bloom halo
      ctx.beginPath();
      for (let i = 0; i < segs.length; i += 4) {
        ctx.moveTo(segs[i], segs[i + 1]);
        ctx.lineTo(segs[i + 2], segs[i + 3]);
      }
      ctx.strokeStyle = batch.color;
      ctx.globalAlpha = batch.alpha * 0.24;
      ctx.lineWidth = batch.width * 3.2;
      ctx.stroke();

      // Pass 2: Sharp bright vector core
      ctx.globalAlpha = batch.alpha;
      ctx.lineWidth = batch.width;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  _drawSegment3D(worldA, worldB, camPos, camBasis, color, alpha = 1, width = 1.45, maxDist = 1700) {
    const ca = worldToCamera(worldA, camPos, camBasis);
    const cb = worldToCamera(worldB, camPos, camBasis);
    const clipped = clipSegmentNear(ca, cb, this.nearZ);
    if (!clipped) return;

    const avgZ = (clipped.a.z + clipped.b.z) * 0.5;
    if (avgZ > maxDist) return;

    const depthFade = clamp(1.18 - avgZ / maxDist, 0.16, 1);
    const pa = this.projectPoint(clipped.a);
    const pb = this.projectPoint(clipped.b);
    if (!pa || !pb) return;

    this._queueLine(pa.x, pa.y, pb.x, pb.y, color, alpha * depthFade, width);
  }

  _drawMesh(mesh, pos, basis, scale, camPos, camBasis, colorOverride = null, alpha = 1, width = 1.45, maxDist = 1800) {
    const verts = mesh.verts;
    const camVerts = new Array(verts.length);
    let anyInFront = false;
    let minZ = Infinity;

    for (let i = 0; i < verts.length; i++) {
      const w = localToWorld(verts[i], pos, basis, scale);
      const c = worldToCamera(w, camPos, camBasis);
      camVerts[i] = c;
      if (c.z >= this.nearZ) anyInFront = true;
      if (c.z < minZ) minZ = c.z;
    }

    if (!anyInFront || minZ > maxDist) return;

    const edges = mesh.edges;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const clipped = clipSegmentNear(camVerts[e[0]], camVerts[e[1]], this.nearZ);
      if (!clipped) continue;
      const avgZ = (clipped.a.z + clipped.b.z) * 0.5;
      if (avgZ > maxDist) continue;
      const pa = this.projectPoint(clipped.a);
      const pb = this.projectPoint(clipped.b);
      if (!pa || !pb) continue;
      const depthFade = clamp(1.2 - avgZ / maxDist, 0.18, 1);
      const col = colorOverride || e[2] || '#38f2ff';
      this._queueLine(pa.x, pa.y, pb.x, pb.y, col, alpha * depthFade, width);
    }
  }

  render(game) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Subtle deep-space CRT background with very faint phosphor persistence feel
    ctx.fillStyle = '#02050b';
    ctx.fillRect(0, 0, this.width, this.height);

    const { cameraPos, cameraBasis, player } = game;

    // Camera shake offset for impacts & nearby explosions
    let camPos = cameraPos;
    if (game.screenShake > 0.01) {
      const s = game.screenShake * 1.9;
      camPos = addScaled3(
        addScaled3(cameraPos, cameraBasis.right, (Math.random() - 0.5) * s),
        cameraBasis.up,
        (Math.random() - 0.5) * s
      );
    }

    // Field of view stretches with forward speed and tightens in reverse, so thrust is felt
    this.focal = this.baseFocal * (1 - 0.14 * clamp(player.speed / FLIGHT.boostForward, -0.4, 1));

    this._beginVectorBatch();

    // 1. 3D Wrapping Starfield with velocity streaks
    this._renderStars(game, camPos, cameraBasis);

    // 2. Corridor floor grid
    this._renderSpaceMarkers(game, camPos, cameraBasis);

    // 3. Enemies (Retro UFOs)
    for (const ufo of game.enemies) {
      const hitCol = ufo.hitFlash > 0 ? '#ffffff' : null;
      const mesh =
        ufo.type === 'heavy'
          ? MESHES.UFO_HEAVY
          : ufo.type === 'interceptor'
            ? MESHES.UFO_INTERCEPTOR
            : MESHES.UFO_SCOUT;
      this._drawMesh(mesh, ufo.pos, ufo.basis, ufo.scale, camPos, cameraBasis, hitCol, 1, 1.5, 1900);
    }

    // 4. Killer Station Boss
    if (game.boss && game.boss.alive) {
      this._renderBoss(game.boss, camPos, cameraBasis, game.time);
    }

    // 5. Resupply & Repair Drones + Tractor Beam
    for (const drone of game.drones) {
      const pulse = 0.8 + 0.2 * Math.sin(game.time * 8 + drone.phase);
      this._drawMesh(
        MESHES.REPAIR_DRONE,
        drone.pos,
        drone.basis,
        drone.scale * (0.96 + 0.06 * pulse),
        camPos,
        cameraBasis,
        null,
        1,
        1.7,
        2100
      );
      // Tractor beam tether when close to player
      const d = dist3(drone.pos, player.pos);
      if (d < 95 && game.state === 'PLAYING') {
        this._drawSegment3D(
          drone.pos,
          player.pos,
          camPos,
          cameraBasis,
          '#4dff91',
          0.75,
          2.2,
          500
        );
      }
    }

    // 6. Lasers (Player & Enemy)
    for (const bolt of game.lasers) {
      const tail = addScaled3(bolt.pos, bolt.dir, -bolt.length);
      this._drawSegment3D(
        tail,
        bolt.pos,
        camPos,
        cameraBasis,
        bolt.color,
        1,
        bolt.heavy ? 6 : bolt.fromPlayer ? 2.2 : 2.6,
        1800
      );
    }

    // 7. Homing Missiles & Exhaust Trails
    for (const m of game.missiles) {
      this._drawMesh(MESHES.MISSILE, m.pos, m.basis, 1.05, camPos, cameraBasis, null, 1, 1.5, 1900);
      for (let i = 1; i < m.trail.length; i++) {
        const alpha = (i / m.trail.length) * 0.85;
        this._drawSegment3D(
          m.trail[i - 1],
          m.trail[i],
          camPos,
          cameraBasis,
          '#ffbe3b',
          alpha,
          1.4,
          1800
        );
      }
    }

    // 8. 3D Wireframe Explosions & Debris Shards + Shockwave Rings
    for (const shard of game.shards) {
      const alpha = clamp(shard.life / shard.maxLife, 0, 1);
      const a = addScaled3(shard.pos, shard.axis, shard.halfLen);
      const b = addScaled3(shard.pos, shard.axis, -shard.halfLen);
      this._drawSegment3D(a, b, camPos, cameraBasis, shard.color, alpha, 1.6, 1800);
    }

    for (const ring of game.shockwaves) {
      this._renderShockwave(ring, camPos, cameraBasis);
    }

    // 9. Hero Starship (visible in 3rd-person chase view, plus title flyby)
    if (game.state === 'TITLE' || (game.cameraMode === 'third' && player.alive)) {
      this._renderHeroShip(game, camPos, cameraBasis);
    }

    this._flushVectorBatch();

    // 10. 1st-Person Cockpit Frame + Full HUD (only during gameplay / pause / end)
    if (game.state !== 'TITLE') {
      if (game.cameraMode === 'first') {
        this._renderCockpitFrame(game);
      }
      this._renderShieldImpactOverlay(game);
      this._renderCracks(game);
      this._renderTargetingAndCrosshair(game, camPos, cameraBasis);
      this._renderOffscreenIndicators(game, camPos, cameraBasis);
      this._renderRadar(game);
      this._renderHud(game);
    }
  }

  _renderStars(game, camPos, camBasis) {
    const speedRatio = clamp(Math.abs(game.player.speed) / 130, 0.05, 1.3);
    const streakLen = 1.6 + speedRatio * (game.player.boosting ? 22 : 9.5);
    const velDir = game.player.basis.forward;

    for (const star of game.stars) {
      const ca = worldToCamera(star, camPos, camBasis);
      if (ca.z < this.nearZ || ca.z > 920) continue;
      const tailWorld = addScaled3(star, velDir, -streakLen);
      const cb = worldToCamera(tailWorld, camPos, camBasis);
      const clipped = clipSegmentNear(ca, cb, this.nearZ);
      if (!clipped) continue;
      const pa = this.projectPoint(clipped.a);
      const pb = this.projectPoint(clipped.b);
      if (!pa || !pb) continue;

      const fade = clamp(1 - ca.z / 920, 0.14, 0.88);
      // Guarantee at least a crisp 1.5px vector dot even at low speeds
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      if (dx * dx + dy * dy < 2.2) {
        this._queueLine(pa.x, pa.y, pa.x + 1.4, pa.y + 0.5, star.color, fade, 1.25);
      } else {
        this._queueLine(pa.x, pa.y, pb.x, pb.y, star.color, fade, 1.25);
      }
    }
  }

  // Faint grid along the corridor floor: shows speed, direction of travel and height
  _renderSpaceMarkers(game, camPos, camBasis) {
    const cell = 90;
    const n = 6;
    const y = -FLIGHT.altitudeLimit - 40;
    const ox = Math.round(camPos.x / cell) * cell;
    const oz = Math.round(camPos.z / cell) * cell;
    for (let i = -n; i <= n; i++) {
      for (let k = -n; k < n; k++) {
        const fade = 0.34 * (1 - Math.hypot(i, k + 0.5) / (n + 1.5));
        if (fade < 0.08) continue;
        const a = i * cell;
        const b = k * cell;
        this._drawSegment3D(
          { x: ox + a, y, z: oz + b }, { x: ox + a, y, z: oz + b + cell },
          camPos, camBasis, '#1b6d88', fade, 1.1, 2200
        );
        this._drawSegment3D(
          { x: ox + b, y, z: oz + a }, { x: ox + b + cell, y, z: oz + a },
          camPos, camBasis, '#1b6d88', fade, 1.1, 2200
        );
      }
    }
  }

  _renderBoss(boss, camPos, camBasis, time) {
    // Main outer rotating ring + spokes
    this._drawMesh(MESHES.STARBASE_RING, boss.pos, boss.basis, 1.0, camPos, camBasis, null, 1, 1.7, 3200);

    // Central Reactor Core
    const coreExposed = boss.activeGenerators === 0;
    const coreColor =
      boss.coreHitFlash > 0
        ? '#ffffff'
        : coreExposed
          ? Math.sin(time * 14) > 0
            ? '#ff385c'
            : '#ffbe3b'
          : '#ff47e0';
    this._drawMesh(MESHES.STARBASE_CORE, boss.pos, boss.coreBasis, 1.0, camPos, camBasis, coreColor, 1, 1.9, 3200);

    // Protective energy shield shell around core while Shield Generators remain active
    if (!coreExposed) {
      const flicker = 0.55 + 0.25 * Math.sin(time * 9);
      this._drawMesh(
        MESHES.STARBASE_SHIELD_SHELL,
        boss.pos,
        boss.shieldBasis,
        1.0,
        camPos,
        camBasis,
        boss.shieldFlash > 0 ? '#ffffff' : '#38f2ff',
        flicker,
        1.3,
        3200
      );
    }

    // Main cannon charge: rings collapsing into the core
    if (boss.cannonCharge > 0) {
      for (let i = 0; i < 3; i++) {
        const radius = 24 + ((boss.cannonCharge * 1.2 + i / 3) % 1) * 60;
        this._renderShockwave(
          { pos: boss.pos, basis: camBasis, radius, color: '#ffbe3b', life: 1, maxLife: 1 },
          camPos,
          camBasis
        );
      }
    }

    // Subsystems (4 Shield Generators + 4 Laser Turrets)
    for (const part of boss.parts) {
      if (!part.alive) continue;
      const col = part.hitFlash > 0 ? '#ffffff' : null;
      const mesh = part.kind === 'generator' ? MESHES.STARBASE_GENERATOR : MESHES.STARBASE_TURRET;
      this._drawMesh(mesh, part.worldPos, part.worldBasis, 1.0, camPos, camBasis, col, 1, 1.65, 3200);
    }
  }

  _renderHeroShip(game, camPos, camBasis) {
    const p = game.player;
    this._drawMesh(MESHES.HERO_SHIP, p.pos, p.basis, 1.0, camPos, camBasis, null, 1, 1.55, 1200);

    // Dynamic twin vector thruster plumes
    const power = Math.abs(p.speed) / FLIGHT.maxForward;
    const thrustLen = 1.2 + power * 4.2 + (p.boosting ? 4 : 0) + Math.random() * 1.2;
    const plumeColor = p.boosting ? '#38f2ff' : '#ffbe3b';
    // Reverse fires retro jets forward from beside the nose
    const dir = p.speed < -0.5 ? 1 : -1;
    const z = dir > 0 ? 1.6 : -3.1;
    const spread = dir > 0 ? 1.5 : 0.65;
    for (const side of [-spread, spread]) {
      const baseL = localToWorld({ x: side - 0.35, y: 0, z }, p.pos, p.basis, 1);
      const baseR = localToWorld({ x: side + 0.35, y: 0, z }, p.pos, p.basis, 1);
      const baseU = localToWorld({ x: side, y: 0.35, z }, p.pos, p.basis, 1);
      const tip = localToWorld({ x: side, y: 0, z: z + dir * thrustLen }, p.pos, p.basis, 1);
      this._drawSegment3D(baseL, tip, camPos, camBasis, plumeColor, 0.9, 1.6, 1200);
      this._drawSegment3D(baseR, tip, camPos, camBasis, plumeColor, 0.9, 1.6, 1200);
      this._drawSegment3D(baseU, tip, camPos, camBasis, '#ffffff', 0.65, 1.2, 1200);
    }

    // Shield bubble flash when hit or repaired
    if (p.shieldFlash > 0.01) {
      const col = p.shieldFlashColor || '#38f2ff';
      this._drawMesh(
        MESHES.SHIELD_BUBBLE,
        p.pos,
        p.basis,
        1.05,
        camPos,
        camBasis,
        col,
        clamp(p.shieldFlash, 0, 0.9),
        1.3,
        1200
      );
    }
  }

  _renderShockwave(ring, camPos, camBasis) {
    const alpha = clamp(ring.life / ring.maxLife, 0, 1);
    const segs = 16;
    const r = ring.radius;
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(
        addScaled3(
          addScaled3(ring.pos, ring.basis.right, Math.cos(a) * r),
          ring.basis.up,
          Math.sin(a) * r
        )
      );
    }
    for (let i = 0; i < segs; i++) {
      this._drawSegment3D(pts[i], pts[(i + 1) % segs], camPos, camBasis, ring.color, alpha * 0.85, 1.8, 2200);
    }
  }

  _renderCockpitFrame(game) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const swayX = -game.player.angVel.yaw * 14;
    const swayY = game.player.angVel.pitch * 12;

    ctx.save();
    ctx.translate(swayX, swayY);
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.28)';
    ctx.lineWidth = 2;

    ctx.beginPath();
    // Upper canopy frame struts
    ctx.moveTo(w * 0.08, -10);
    ctx.lineTo(w * 0.2, h * 0.14);
    ctx.lineTo(w * 0.8, h * 0.14);
    ctx.lineTo(w * 0.92, -10);

    // Side cockpit diagonal pillars
    ctx.moveTo(w * 0.2, h * 0.14);
    ctx.lineTo(-10, h * 0.72);
    ctx.moveTo(w * 0.8, h * 0.14);
    ctx.lineTo(w + 10, h * 0.72);

    // Lower console cowl outline
    ctx.moveTo(-10, h * 0.86);
    ctx.lineTo(w * 0.24, h * 0.8);
    ctx.lineTo(w * 0.34, h * 0.84);
    ctx.moveTo(w + 10, h * 0.86);
    ctx.lineTo(w * 0.76, h * 0.8);
    ctx.lineTo(w * 0.66, h * 0.84);
    ctx.stroke();

    // Inner glow line
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.12)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.restore();
  }

  // Fractured glass, built up by every hit this level
  _renderCracks(game) {
    if (!game.cracks.length) return;
    const ctx = this.ctx;
    const unit = Math.min(this.width, this.height);
    const old = new Path2D();
    const fresh = new Path2D();
    for (const crack of game.cracks) {
      const path = game.time - crack.time < 0.35 ? fresh : old;
      const cx = this.width * 0.5 * (1 + crack.x);
      const cy = this.height * 0.5 * (1 + crack.y);
      for (const arm of crack.arms) {
        arm.forEach((pt, i) => {
          const x = cx + pt.x * unit;
          const y = cy + pt.y * unit;
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        });
      }
    }
    ctx.save();
    ctx.lineJoin = 'bevel';
    // Dark refraction edge, soft glow, then a bright hairline
    ctx.save();
    ctx.translate(1.6, 1.6);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.lineWidth = 2.2;
    ctx.stroke(old);
    ctx.restore();
    ctx.strokeStyle = 'rgba(158, 238, 255, 0.13)';
    ctx.lineWidth = 5;
    ctx.stroke(old);
    ctx.strokeStyle = 'rgba(226, 250, 255, 0.58)';
    ctx.lineWidth = 1.1;
    ctx.stroke(old);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.stroke(fresh);
    ctx.restore();
  }

  _renderShieldImpactOverlay(game) {
    const p = game.player;
    const ctx = this.ctx;
    if (p.shieldFlash > 0.02) {
      const col = p.shieldFlashColor === '#4dff91' ? '77, 255, 145' : '255, 56, 92';
      const grad = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.5,
        Math.min(this.width, this.height) * 0.25,
        this.width * 0.5,
        this.height * 0.5,
        Math.max(this.width, this.height) * 0.65
      );
      grad.addColorStop(0, `rgba(${col}, 0)`);
      grad.addColorStop(1, `rgba(${col}, ${clamp(p.shieldFlash * 0.38, 0, 0.42)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Critical hull pulse vignette
    if (p.hull <= 30 && game.state === 'PLAYING') {
      const pulse = 0.08 + 0.12 * Math.abs(Math.sin(game.time * 7));
      ctx.strokeStyle = `rgba(255, 56, 92, ${pulse * 2.4})`;
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, this.width - 8, this.height - 8);
    }
  }

  _renderTargetingAndCrosshair(game, camPos, camBasis) {
    const ctx = this.ctx;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    // 1. Project aim convergence point (180 units ahead of Hero Ship) for exact crosshair alignment
    const aimWorld = addScaled3(game.player.pos, game.player.basis.forward, 260);
    const aimCam = worldToCamera(aimWorld, camPos, camBasis);
    const aimProj = this.projectPoint(aimCam) || { x: cx, y: cy };
    const ax = aimProj.x;
    const ay = aimProj.y;

    ctx.save();

    // 2. Missile seeker ring, drawn at the true acquisition angle
    const seekerRadius = this.focal * Math.tan(SEEKER.acquireAngle);
    ctx.strokeStyle = game.missileLock.locked
      ? 'rgba(255, 56, 92, 0.3)'
      : game.missileLock.target
        ? 'rgba(255, 190, 59, 0.24)'
        : 'rgba(56, 242, 255, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.arc(ax, ay, seekerRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Lock-on progress arc around the crosshair
    if (game.missileLock.target && game.missileLock.progress > 0.02) {
      ctx.strokeStyle = game.missileLock.locked ? '#ff385c' : '#ffbe3b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(
        ax,
        ay,
        46,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * clamp(game.missileLock.progress, 0, 1)
      );
      ctx.stroke();

      ctx.font = '700 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = game.missileLock.locked ? '#ff385c' : '#ffbe3b';
      const fireHint = game.input.activeDevice === 'XBOX' ? 'RB / A' : 'RMB / F';
      ctx.fillText(
        game.missileLock.locked
          ? `MISSILE LOCKED — FIRE [${fireHint}]`
          : `ACQUIRING MISSILE LOCK ${Math.round(game.missileLock.progress * 100)}%`,
        ax,
        ay + 68
      );
    }

    // 2b. Subtle passive target boxes on all visible hostile UFOs so aliens are easy to spot
    for (const ufo of game.enemies) {
      if (!ufo.alive) continue;
      if (game.missileLock.target && game.missileLock.target.id === ufo.id) continue;
      const uCam = worldToCamera(ufo.pos, camPos, camBasis);
      const uProj = this.projectPoint(uCam);
      if (!uProj || uProj.x < 18 || uProj.x > this.width - 18 || uProj.y < 18 || uProj.y > this.height - 18) continue;
      const sz = 14;
      ctx.strokeStyle = 'rgba(255, 56, 92, 0.42)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(uProj.x - sz, uProj.y - sz, sz * 2, sz * 2);
    }

    // 2c. Wind-up warning: a ring closes on any alien about to fire
    for (const ufo of game.enemies) {
      if (!(ufo.charge > 0)) continue;
      const uProj = this.projectPoint(worldToCamera(ufo.pos, camPos, camBasis));
      if (!uProj) continue;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(uProj.x, uProj.y, 8 + ufo.charge * 45, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Laser Crosshairs
    const firingGlow = game.player.laserFlash > 0 ? '#4dff91' : '#38f2ff';
    const gap = 10 + (game.player.laserFlash > 0 ? 3 : 0);
    const arm = 22;

    ctx.strokeStyle = firingGlow;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    // 4 directional ticks
    ctx.moveTo(ax - arm, ay); ctx.lineTo(ax - gap, ay);
    ctx.moveTo(ax + gap, ay); ctx.lineTo(ax + arm, ay);
    ctx.moveTo(ax, ay - arm); ctx.lineTo(ax, ay - gap);
    ctx.moveTo(ax, ay + gap); ctx.lineTo(ax, ay + arm);
    // Corner brackets
    const b = 26;
    const bl = 7;
    ctx.moveTo(ax - b, ay - b + bl); ctx.lineTo(ax - b, ay - b); ctx.lineTo(ax - b + bl, ay - b);
    ctx.moveTo(ax + b - bl, ay - b); ctx.lineTo(ax + b, ay - b); ctx.lineTo(ax + b, ay - b + bl);
    ctx.moveTo(ax - b, ay + b - bl); ctx.lineTo(ax - b, ay + b); ctx.lineTo(ax - b + bl, ay + b);
    ctx.moveTo(ax + b - bl, ay + b); ctx.lineTo(ax + b, ay + b); ctx.lineTo(ax + b, ay + b - bl);
    ctx.stroke();

    // Center laser pip
    ctx.fillStyle = firingGlow;
    ctx.beginPath();
    ctx.arc(ax, ay, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 4. Virtual Mouse Flight-Stick Indicator (when playing with Mouse + Keyboard)
    if (game.input.activeDevice === 'KBM' && game.state === 'PLAYING') {
      const radius = Math.min(this.width, this.height) * 0.42;
      const mx = cx + game.input.mouseNorm.x * radius;
      const my = cy + game.input.mouseNorm.y * radius;
      const dist = Math.hypot(mx - cx, my - cy);
      if (dist > 10) {
        ctx.strokeStyle = 'rgba(56, 242, 255, 0.25)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = 'rgba(77, 255, 145, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 5. Missile Lock-On Reticle & Lead Pip on Current Target
    const lock = game.missileLock;
    if (lock.target && lock.target.alive) {
      const targetPos = lock.target.worldPos || lock.target.pos;
      const tCam = worldToCamera(targetPos, camPos, camBasis);
      const tProj = this.projectPoint(tCam);

      if (tProj) {
        const d = Math.round(dist3(game.player.pos, targetPos));
        const locked = lock.locked;
        const prog = lock.progress;

        // Laser Lead Pip (for moving UFOs)
        if (lock.target.vel && (lock.target.vel.x || lock.target.vel.y || lock.target.vel.z)) {
          const timeToHit = d / 540;
          const leadWorld = addScaled3(targetPos, lock.target.vel, timeToHit);
          const leadCam = worldToCamera(leadWorld, camPos, camBasis);
          const leadProj = this.projectPoint(leadCam);
          if (leadProj) {
            ctx.strokeStyle = 'rgba(77, 255, 145, 0.72)';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(leadProj.x, leadProj.y, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(tProj.x, tProj.y);
            ctx.lineTo(leadProj.x, leadProj.y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Shrinking / Rotating Missile Lock Brackets
        const boxSize = locked ? 26 + Math.sin(game.time * 18) * 2.5 : 54 - prog * 28;
        const rot = locked ? Math.PI * 0.25 : (1 - prog) * Math.PI * 1.25;
        const col = locked ? '#ff385c' : '#ffbe3b';

        ctx.save();
        ctx.translate(tProj.x, tProj.y);
        ctx.rotate(rot);
        ctx.strokeStyle = col;
        ctx.lineWidth = locked ? 2.2 : 1.7;

        const c = boxSize;
        const l = locked ? 10 : 12;
        ctx.beginPath();
        ctx.moveTo(-c, -c + l); ctx.lineTo(-c, -c); ctx.lineTo(-c + l, -c);
        ctx.moveTo(c - l, -c); ctx.lineTo(c, -c); ctx.lineTo(c, -c + l);
        ctx.moveTo(-c, c - l); ctx.lineTo(-c, c); ctx.lineTo(-c + l, c);
        ctx.moveTo(c - l, c); ctx.lineTo(c, c); ctx.lineTo(c, c - l);
        ctx.stroke();
        ctx.restore();

        // Target telemetry label & HP bar
        ctx.font = '700 11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = col;
        const statusTxt = locked ? 'MISSILE LOCK' : `LOCKING ${Math.round(prog * 100)}%`;
        ctx.fillText(statusTxt, tProj.x, tProj.y - boxSize - 14);
        ctx.fillStyle = '#d9faff';
        ctx.fillText(`${lock.target.label}  ${d}M`, tProj.x, tProj.y + boxSize + 16);

        // Mini HP bar below label
        if (lock.target.maxHp > 0) {
          const bw = 46;
          const bx = tProj.x - bw * 0.5;
          const by = tProj.y + boxSize + 22;
          const ratio = clamp(lock.target.hp / lock.target.maxHp, 0, 1);
          ctx.strokeStyle = 'rgba(217, 250, 255, 0.45)';
          ctx.lineWidth = 1;
          ctx.strokeRect(bx, by, bw, 4);
          ctx.fillStyle = locked ? '#ff385c' : '#ffbe3b';
          ctx.fillRect(bx, by, bw * ratio, 4);
        }
      }
    }

    // 6. Friendly Repair Drone HUD Tag when in front of camera
    for (const drone of game.drones) {
      const dCam = worldToCamera(drone.pos, camPos, camBasis);
      const dProj = this.projectPoint(dCam);
      if (dProj && dProj.x > 30 && dProj.x < this.width - 30 && dProj.y > 30 && dProj.y < this.height - 30) {
        const d = Math.round(dist3(game.player.pos, drone.pos));
        ctx.strokeStyle = '#4dff91';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(dProj.x - 18, dProj.y - 18, 36, 36);
        ctx.font = '700 11px Consolas, monospace';
        ctx.fillStyle = '#4dff91';
        ctx.textAlign = 'center';
        ctx.fillText(`REPAIR DRONE ${d}M`, dProj.x, dProj.y - 24);
      }
    }

    ctx.restore();
  }

  _renderOffscreenIndicators(game, camPos, camBasis) {
    const ctx = this.ctx;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const rx = this.width * 0.44;
    const ry = this.height * 0.42;

    const items = [];
    for (const ufo of game.enemies) {
      items.push({ pos: ufo.pos, color: '#ff385c', label: null, priority: 1 });
    }
    if (game.boss && game.boss.alive) {
      items.push({ pos: game.boss.pos, color: '#ff47e0', label: 'STATION', priority: 3 });
    }
    for (const drone of game.drones) {
      items.push({ pos: drone.pos, color: '#4dff91', label: 'DRONE', priority: 2 });
    }

    ctx.save();
    for (const item of items) {
      const c = worldToCamera(item.pos, camPos, camBasis);
      const proj = this.projectPoint(c);
      const onScreen =
        proj &&
        c.z > this.nearZ &&
        proj.x > 26 &&
        proj.x < this.width - 26 &&
        proj.y > 26 &&
        proj.y < this.height - 26;
      if (onScreen) continue;

      let dirX = c.x;
      let dirY = -c.y;
      if (Math.abs(dirX) < 1e-4 && Math.abs(dirY) < 1e-4) dirY = -1;
      const angle = Math.atan2(dirY, dirX);
      const ex = cx + Math.cos(angle) * rx;
      const ey = cy + Math.sin(angle) * ry;

      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(angle);
      ctx.strokeStyle = item.color;
      ctx.fillStyle = item.color;
      ctx.lineWidth = item.priority >= 2 ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      if (item.label) {
        ctx.font = '700 10px Consolas, monospace';
        ctx.fillStyle = item.color;
        ctx.textAlign = 'center';
        ctx.fillText(item.label, ex, ey + 18);
      }
    }
    ctx.restore();
  }

  _renderRadar(game) {
    // Classic Elite / 3D Vector Holographic Disc Scanner (bottom-center)
    const ctx = this.ctx;
    const cx = this.width * 0.5;
    const cy = this.height - 86;
    const rx = 104;
    const ry = 44;
    const maxRange = 760;

    ctx.save();

    // Disc background
    ctx.fillStyle = 'rgba(2, 14, 24, 0.72)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Concentric range rings
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 242, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.55, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Forward field-of-view cone & cross lines
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy); ctx.lineTo(cx + rx, cy);
    ctx.moveTo(cx, cy - ry); ctx.lineTo(cx, cy + ry);
    ctx.moveTo(cx, cy); ctx.lineTo(cx - rx * 0.52, cy - ry * 0.85);
    ctx.moveTo(cx, cy); ctx.lineTo(cx + rx * 0.52, cy - ry * 0.85);
    ctx.stroke();

    // Player center triangle
    ctx.fillStyle = '#38f2ff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 4);
    ctx.lineTo(cx - 4, cy + 4);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.closePath();
    ctx.fill();

    const plotBlip = (worldPos, color, size = 3.2, isCross = false) => {
      const rel = worldToCamera(worldPos, game.player.pos, game.player.basis);
      let nx = rel.x / maxRange;
      let nz = rel.z / maxRange;
      const horiz = Math.hypot(nx, nz);
      if (horiz > 1) {
        nx /= horiz;
        nz /= horiz;
      }
      const bx = cx + nx * (rx - 6);
      const baseY = cy - nz * (ry - 5);
      const elev = clamp(rel.y / maxRange, -0.8, 0.8) * 32;
      const by = baseY - elev;

      // Vertical altitude stalk (classic Elite 3D radar!)
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx, baseY);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (isCross) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bx - 4, by); ctx.lineTo(bx + 4, by);
        ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by + 4);
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(bx - size * 0.5, by - size * 0.5, size, size);
      }
    };

    for (const ufo of game.enemies) {
      const col = ufo.type === 'heavy' ? '#ffbe3b' : ufo.type === 'interceptor' ? '#ff47e0' : '#ff385c';
      plotBlip(ufo.pos, col, ufo.type === 'heavy' ? 4.5 : 3.4);
    }

    if (game.boss && game.boss.alive) {
      plotBlip(game.boss.pos, '#ff47e0', 6.5);
    }

    for (const drone of game.drones) {
      plotBlip(drone.pos, '#4dff91', 4, true);
    }

    ctx.font = '700 10px Consolas, monospace';
    ctx.fillStyle = 'rgba(56, 242, 255, 0.72)';
    ctx.textAlign = 'center';
    ctx.fillText('3D SCANNER', cx, cy + ry + 15);
    ctx.restore();
  }

  _renderHud(game) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const p = game.player;

    ctx.save();

    // --- TOP LEFT: SCORE & LEVEL ---
    ctx.textAlign = 'left';
    ctx.font = '700 12px Consolas, monospace';
    ctx.fillStyle = '#38f2ff';
    ctx.fillText(`LEVEL ${String(game.level).padStart(2, '0')}  //  ${game.phaseTitle}`, 24, 30);

    ctx.font = '700 22px Consolas, monospace';
    ctx.fillStyle = '#ffbe3b';
    ctx.fillText(`SCORE ${String(game.score).padStart(6, '0')}`, 24, 56);

    ctx.font = '700 11px Consolas, monospace';
    ctx.fillStyle = 'rgba(217, 250, 255, 0.65)';
    ctx.fillText(`HIGH  ${String(game.highScore).padStart(6, '0')}`, 24, 74);

    // --- TOP RIGHT: INPUT DEVICE, CAMERA, HOSTILES ---
    ctx.textAlign = 'right';
    const devLabel = game.input.activeDevice === 'XBOX' ? 'XBOX CONTROLLER' : 'MOUSE + KBM';
    ctx.font = '700 11px Consolas, monospace';
    ctx.fillStyle = game.input.activeDevice === 'XBOX' ? '#4dff91' : '#38f2ff';
    ctx.fillText(`INPUT: ${devLabel}   VIEW: ${game.cameraMode === 'first' ? '1ST-COCKPIT' : '3RD-CHASE'} [V]`, w - 24, 30);

    const hostiles = game.enemies.length + (game.boss && game.boss.alive ? 1 : 0);
    ctx.font = '700 14px Consolas, monospace';
    ctx.fillStyle = hostiles > 0 ? '#ff385c' : '#4dff91';
    ctx.fillText(
      game.phase === 'FLEET'
        ? `ALIENS DESTROYED: ${game.levelKills} / ${game.config.quota}`
        : `FLEET DESTROYED  //  ESCORTS: ${game.enemies.length}`,
      w - 24,
      52
    );

    // --- TOP CENTER: KILLER STATION BOSS BAR ---
    if (game.boss && game.boss.alive) {
      const boss = game.boss;
      const bw = Math.min(440, w * 0.44);
      const bx = w * 0.5 - bw * 0.5;
      const by = 24;

      ctx.textAlign = 'center';
      ctx.font = '700 13px Consolas, monospace';
      ctx.fillStyle = '#ff47e0';
      ctx.fillText('KILLER STATION', w * 0.5, by);

      const coreRatio = clamp(boss.coreHp / boss.coreMaxHp, 0, 1);
      ctx.strokeStyle = boss.activeGenerators > 0 ? '#38f2ff' : '#ff385c';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(bx, by + 8, bw, 12);

      ctx.fillStyle = boss.activeGenerators > 0 ? 'rgba(56, 242, 255, 0.55)' : '#ff385c';
      ctx.fillRect(bx + 2, by + 10, (bw - 4) * coreRatio, 8);

      ctx.font = '700 11px Consolas, monospace';
      if (boss.activeGenerators > 0) {
        ctx.fillStyle = '#38f2ff';
        ctx.fillText(
          `CORE SHIELDED — DESTROY SHIELD GENERATORS (${boss.activeGenerators}/4 LEFT)`,
          w * 0.5,
          by + 36
        );
      } else {
        ctx.fillStyle = Math.sin(game.time * 12) > 0 ? '#ffbe3b' : '#ff385c';
        ctx.fillText('SHIELD DOWN! ATTACK THE CENTRAL CORE!', w * 0.5, by + 36);
      }
    }

    // --- BOTTOM LEFT: SHIELDS BAR & REPAIR DRONE DEPLOYER ---
    const shX = 24;
    const shY = h - 98;
    const shW = 220;
    const shRatio = clamp(p.shields / p.maxShields, 0, 1);
    const shCol =
      p.shields > 55 ? '#4dff91' : p.shields > 25 ? '#ffbe3b' : '#ff385c';

    ctx.textAlign = 'left';
    ctx.font = '700 12px Consolas, monospace';
    ctx.fillStyle = shCol;
    ctx.fillText(`SHIELDS  ${Math.ceil(p.shields)}%`, shX, shY - 8);

    // Hull integrity: at zero the ship is lost
    const hullCol = p.hull > 60 ? '#38f2ff' : p.hull > 30 ? '#ffbe3b' : '#ff385c';
    const hullY = shY - 44;
    ctx.fillStyle = hullCol;
    ctx.fillText(`HULL  ${Math.ceil(p.hull)}%`, shX, hullY - 7);
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(shX - 3, hullY - 1, shW + 6, 12);
    ctx.fillRect(shX, hullY + 2, shW * clamp(p.hull / p.maxHull, 0, 1), 6);

    // Segmented retro bar (20 segments)
    const segCount = 20;
    const segW = (shW - (segCount - 1) * 3) / segCount;
    for (let i = 0; i < segCount; i++) {
      const filled = (i + 0.5) / segCount <= shRatio;
      ctx.fillStyle = filled ? shCol : 'rgba(56, 242, 255, 0.14)';
      ctx.fillRect(shX + i * (segW + 3), shY, segW, 18);
    }
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(shX - 3, shY - 3, shW + 6, 24);

    // Repair Drone Deployer Status (Spacebar / Xbox D-Pad Right)
    const drY = shY + 42;
    const droneReady = p.droneCooldown <= 0;
    const droneKey = game.input.activeDevice === 'XBOX' ? 'D-RIGHT' : 'SPACE';
    ctx.font = '700 11px Consolas, monospace';
    if (droneReady) {
      ctx.fillStyle = '#4dff91';
      ctx.fillText(`REPAIR DRONE [${droneKey}]: READY`, shX, drY);
    } else {
      ctx.fillStyle = '#ffbe3b';
      ctx.fillText(`REPAIR DRONE [${droneKey}]: ${Math.ceil(p.droneCooldown)}S`, shX, drY);
    }
    const droneProg = 1 - clamp(p.droneCooldown / p.droneMaxCooldown, 0, 1);
    ctx.strokeStyle = droneReady ? 'rgba(77, 255, 145, 0.65)' : 'rgba(255, 190, 59, 0.45)';
    ctx.strokeRect(shX, drY + 6, shW, 7);
    ctx.fillStyle = droneReady ? '#4dff91' : '#ffbe3b';
    ctx.fillRect(shX + 1, drY + 7, (shW - 2) * droneProg, 5);

    if (p.shields <= 25 || p.hull <= 30) {
      ctx.font = '700 11px Consolas, monospace';
      ctx.fillStyle = Math.sin(game.time * 14) > 0 ? '#ff385c' : '#ffbe3b';
      ctx.fillText(`! CRITICAL DAMAGE — PRESS [${droneKey}] FOR REPAIR DRONE !`, shX, drY + 28);
    } else if (game.drones.length > 0) {
      ctx.font = '700 11px Consolas, monospace';
      ctx.fillStyle = '#4dff91';
      ctx.fillText('GREEN REPAIR DRONE ACTIVE IN SECTOR', shX, drY + 28);
    }

    // --- BOTTOM RIGHT: SPEED / BOOST & MISSILES ---
    const rX = w - 24;
    const spY = h - 104;
    const spW = 190;

    ctx.textAlign = 'right';
    ctx.font = '700 12px Consolas, monospace';
    const reversing = p.speed < -0.5;
    const thrustCol = p.boosting ? '#38f2ff' : reversing ? '#ff47e0' : '#ffbe3b';
    const mode = p.boosting ? 'AFTERBURNER' : reversing ? 'REVERSE' : p.speed > 0.5 ? 'FORWARD' : 'ALL STOP';
    ctx.fillStyle = Math.abs(p.speed) > 0.5 ? thrustCol : '#d9faff';
    ctx.fillText(`${mode}  ${Math.round(Math.abs(p.speed) * 4)} KTS`, rX, spY - 8);

    // Thrust gauge: reverse fills left of the zero mark, forward fills right
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(rX - spW, spY, spW, 10);
    const span = FLIGHT.boostForward + FLIGHT.boostReverse;
    const toX = (speed) => rX - spW + (spW * (speed + FLIGHT.boostReverse)) / span;
    const zeroX = toX(0);
    ctx.fillStyle = thrustCol;
    ctx.fillRect(Math.min(zeroX, toX(p.speed)), spY + 2, Math.abs(toX(p.speed) - zeroX), 6);
    ctx.fillStyle = '#d9faff';
    ctx.fillRect(zeroX - 1, spY - 3, 2, 16);
    // Lever setting
    const leverX = toX(p.throttle * (p.throttle >= 0 ? FLIGHT.maxForward : FLIGHT.maxReverse));
    ctx.fillRect(leverX - 1.5, spY - 2, 3, 14);

    // Boost energy bar
    ctx.strokeStyle = 'rgba(77, 255, 145, 0.35)';
    ctx.strokeRect(rX - spW, spY + 15, spW, 6);
    ctx.fillStyle = '#4dff91';
    ctx.fillRect(rX - spW + 1, spY + 16, (spW - 2) * clamp(p.boostEnergy, 0, 1), 4);

    // Missiles counter & vector icons
    const mY = h - 54;
    ctx.font = '700 12px Consolas, monospace';
    ctx.fillStyle = p.missiles > 0 ? '#ffbe3b' : '#ff385c';
    ctx.fillText(`MISSILES  ${p.missiles} / ${p.maxMissiles}`, rX, mY);

    for (let i = 0; i < p.maxMissiles; i++) {
      const ix = rX - i * 18 - 10;
      const iy = mY + 16;
      const avail = i < p.missiles;
      ctx.strokeStyle = avail ? '#ffbe3b' : 'rgba(255, 190, 59, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ix, iy - 7);
      ctx.lineTo(ix + 4, iy + 5);
      ctx.lineTo(ix, iy + 2);
      ctx.lineTo(ix - 4, iy + 5);
      ctx.closePath();
      ctx.stroke();
    }

    // --- RIGHT EDGE: ALTITUDE WITHIN THE FLIGHT CORRIDOR ---
    const altX = w - 34;
    const altTop = h * 0.38;
    const altH = h * 0.24;
    const altN = clamp(p.pos.y / FLIGHT.altitudeLimit, -1, 1);
    const altY = altTop + (altH * (1 - altN)) / 2;
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(altX, altTop); ctx.lineTo(altX, altTop + altH);
    for (const t of [0, 0.5, 1]) {
      ctx.moveTo(altX - 6, altTop + altH * t); ctx.lineTo(altX + 6, altTop + altH * t);
    }
    ctx.stroke();
    ctx.fillStyle = Math.abs(altN) > 0.9 ? '#ffbe3b' : '#38f2ff';
    ctx.beginPath();
    ctx.moveTo(altX - 3, altY); ctx.lineTo(altX - 13, altY - 5); ctx.lineTo(altX - 13, altY + 5);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = '700 10px Consolas, monospace';
    ctx.fillText('ALT', altX, altTop - 9);

    // --- CENTER ANNOUNCEMENT BANNER ---
    if (game.banner.timer > 0) {
      const alpha = clamp(game.banner.timer * 1.4, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.font = '700 22px Consolas, monospace';
      ctx.fillStyle = game.banner.color;
      ctx.fillText(game.banner.title, w * 0.5, h * 0.22);
      if (game.banner.sub) {
        ctx.font = '700 13px Consolas, monospace';
        ctx.fillStyle = '#d9faff';
        ctx.fillText(game.banner.sub, w * 0.5, h * 0.22 + 24);
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}
