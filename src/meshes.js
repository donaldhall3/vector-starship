// Hand-crafted 3D Vector Wireframe Meshes
// Each mesh is { verts: [{x,y,z}...], edges: [[i, j, colorOverride?], ...] }

function makeRing(radius, y, segments, offsetAngle = 0) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = offsetAngle + (i / segments) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * radius, y, z: Math.sin(a) * radius });
  }
  return pts;
}

function buildHeroShip() {
  const verts = [
    // Nose & Fuselage (0..5)
    { x: 0, y: 0, z: 4.8 },       // 0: nose tip
    { x: -0.9, y: 0.45, z: 1.6 }, // 1: front upper left
    { x: 0.9, y: 0.45, z: 1.6 },  // 2: front upper right
    { x: -1.1, y: -0.5, z: 1.2 }, // 3: front lower left
    { x: 1.1, y: -0.5, z: 1.2 },  // 4: front lower right
    { x: 0, y: 1.15, z: -0.2 },   // 5: canopy apex

    // Rear fuselage (6..9)
    { x: -1.25, y: 0.55, z: -2.6 }, // 6: rear upper left
    { x: 1.25, y: 0.55, z: -2.6 },  // 7: rear upper right
    { x: -1.25, y: -0.55, z: -2.6 },// 8: rear lower left
    { x: 1.25, y: -0.55, z: -2.6 }, // 9: rear lower right

    // Swept Wings (10..15)
    { x: -4.6, y: -0.15, z: -1.9 }, // 10: left wingtip outer rear
    { x: -4.2, y: -0.1, z: -0.5 },  // 11: left wingtip outer front
    { x: 4.6, y: -0.15, z: -1.9 },  // 12: right wingtip outer rear
    { x: 4.2, y: -0.1, z: -0.5 },   // 13: right wingtip outer front

    // Wingtip Laser Cannons (14..17)
    { x: -4.4, y: -0.12, z: 1.3 },  // 14: left cannon tip
    { x: 4.4, y: -0.12, z: 1.3 },   // 15: right cannon tip

    // Twin Tail Fins (16..19)
    { x: -1.4, y: 1.85, z: -2.7 },  // 16: left fin tip
    { x: 1.4, y: 1.85, z: -2.7 },   // 17: right fin tip

    // Twin Thruster Rings (18..21)
    { x: -0.65, y: 0.0, z: -3.2 },  // 18: left exhaust center
    { x: 0.65, y: 0.0, z: -3.2 },   // 19: right exhaust center
  ];

  const cHull = '#38f2ff';
  const cCanopy = '#ffbe3b';
  const cGun = '#4dff91';

  const edges = [
    // Nose cone
    [0, 1, cHull], [0, 2, cHull], [0, 3, cHull], [0, 4, cHull],
    // Front bulkhead
    [1, 2, cHull], [2, 4, cHull], [4, 3, cHull], [3, 1, cHull],
    // Canopy
    [1, 5, cCanopy], [2, 5, cCanopy], [5, 6, cCanopy], [5, 7, cCanopy],
    // Fuselage rails
    [1, 6, cHull], [2, 7, cHull], [3, 8, cHull], [4, 9, cHull],
    // Rear bulkhead
    [6, 7, cHull], [7, 9, cHull], [9, 8, cHull], [8, 6, cHull],
    // Left wing
    [1, 11, cHull], [11, 10, cHull], [10, 6, cHull], [10, 8, cHull], [3, 11, cHull],
    // Right wing
    [2, 13, cHull], [13, 12, cHull], [12, 7, cHull], [12, 9, cHull], [4, 13, cHull],
    // Wingtip laser cannons
    [11, 14, cGun], [10, 14, cGun],
    [13, 15, cGun], [12, 15, cGun],
    // Tail fins
    [6, 16, cHull], [1, 16, cHull],
    [7, 17, cHull], [2, 17, cHull],
    // Thrusters
    [6, 18, cCanopy], [8, 18, cCanopy],
    [7, 19, cCanopy], [9, 19, cCanopy],
  ];

  return { verts, edges };
}

function buildUfoScout() {
  const segs = 10;
  const verts = [];
  const edges = [];

  const cRim = '#ff385c';
  const cDome = '#4dff91';
  const cCore = '#ffbe3b';

  const rim = makeRing(5.5, 0, segs);
  const midTop = makeRing(3.1, 1.35, segs);
  const midBot = makeRing(2.8, -1.1, segs);

  const iRim = 0;
  verts.push(...rim);
  const iMidTop = verts.length;
  verts.push(...midTop);
  const iMidBot = verts.length;
  verts.push(...midBot);

  const iTopPeak = verts.length;
  verts.push({ x: 0, y: 2.6, z: 0 });
  const iBotPeak = verts.length;
  verts.push({ x: 0, y: -2.0, z: 0 });

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    // Outer saucer rim
    edges.push([iRim + i, iRim + n, cRim]);
    // Upper dome ring & peak
    edges.push([iMidTop + i, iMidTop + n, cDome]);
    // Lower emitter ring
    edges.push([iMidBot + i, iMidBot + n, cCore]);
    // Radial struts (every 2nd to stay crisp & retro)
    if (i % 2 === 0) {
      edges.push([iRim + i, iMidTop + i, cRim]);
      edges.push([iMidTop + i, iTopPeak, cDome]);
      edges.push([iRim + i, iMidBot + i, cRim]);
      edges.push([iMidBot + i, iBotPeak, cCore]);
    }
  }

  return { verts, edges };
}

function buildUfoInterceptor() {
  const segs = 8;
  const verts = [];
  const edges = [];

  const cHull = '#ff47e0';
  const cAccent = '#38f2ff';
  const cCore = '#ffbe3b';

  const outer = makeRing(6.0, 0, segs);
  const upper = makeRing(2.8, 1.5, segs, Math.PI / segs);
  const lower = makeRing(2.8, -1.4, segs, Math.PI / segs);

  const iOuter = 0;
  verts.push(...outer);
  const iUpper = verts.length;
  verts.push(...upper);
  const iLower = verts.length;
  verts.push(...lower);
  const iApex = verts.length;
  verts.push({ x: 0, y: 2.8, z: 0 });
  const iNadir = verts.length;
  verts.push({ x: 0, y: -2.4, z: 0 });

  // 4 Swept outer razor blades
  const iFins = verts.length;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    verts.push({ x: Math.cos(a) * 8.6, y: 0.4, z: Math.sin(a) * 8.6 });
  }

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([iOuter + i, iOuter + n, cHull]);
    edges.push([iUpper + i, iUpper + n, cAccent]);
    edges.push([iLower + i, iLower + n, cCore]);
    edges.push([iOuter + i, iUpper + i, cHull]);
    edges.push([iOuter + i, iLower + i, cHull]);
    if (i % 2 === 0) {
      edges.push([iUpper + i, iApex, cAccent]);
      edges.push([iLower + i, iNadir, cCore]);
    }
  }

  for (let k = 0; k < 4; k++) {
    const oIdx = (k * 2) % segs;
    const oPrev = (oIdx + segs - 1) % segs;
    const oNext = (oIdx + 1) % segs;
    edges.push([iOuter + oPrev, iFins + k, cAccent]);
    edges.push([iOuter + oNext, iFins + k, cAccent]);
    edges.push([iOuter + oIdx, iFins + k, cCore]);
  }

  return { verts, edges };
}

function buildUfoHeavy() {
  const segs = 12;
  const verts = [];
  const edges = [];

  const cRim = '#ffbe3b';
  const cMid = '#ff385c';
  const cCore = '#ff47e0';

  const rimTop = makeRing(8.8, 0.9, segs);
  const rimBot = makeRing(8.8, -0.9, segs);
  const domeTop = makeRing(4.5, 2.8, segs);
  const domeBot = makeRing(4.5, -2.5, segs);

  const iRT = 0; verts.push(...rimTop);
  const iRB = verts.length; verts.push(...rimBot);
  const iDT = verts.length; verts.push(...domeTop);
  const iDB = verts.length; verts.push(...domeBot);
  const iTop = verts.length; verts.push({ x: 0, y: 4.3, z: 0 });
  const iBot = verts.length; verts.push({ x: 0, y: -3.9, z: 0 });

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([iRT + i, iRT + n, cRim]);
    edges.push([iRB + i, iRB + n, cRim]);
    edges.push([iDT + i, iDT + n, cMid]);
    edges.push([iDB + i, iDB + n, cCore]);
    if (i % 2 === 0) {
      edges.push([iRT + i, iRB + i, cRim]);
      edges.push([iRT + i, iDT + i, cMid]);
      edges.push([iRB + i, iDB + i, cCore]);
    }
    if (i % 3 === 0) {
      edges.push([iDT + i, iTop, cMid]);
      edges.push([iDB + i, iBot, cCore]);
    }
  }

  return { verts, edges };
}

function buildRepairDrone() {
  const verts = [
    // Inner glowing octahedron (0..5)
    { x: 0, y: 3.4, z: 0 },
    { x: 0, y: -3.4, z: 0 },
    { x: 3.2, y: 0, z: 0 },
    { x: -3.2, y: 0, z: 0 },
    { x: 0, y: 0, z: 3.2 },
    { x: 0, y: 0, z: -3.2 },
    // 3D Medical/Repair Cross bars (6..11)
    { x: -5.2, y: 0, z: 0 },
    { x: 5.2, y: 0, z: 0 },
    { x: 0, y: -5.2, z: 0 },
    { x: 0, y: 5.2, z: 0 },
    { x: 0, y: 0, z: -5.2 },
    { x: 0, y: 0, z: 5.2 },
  ];

  const cGreen = '#4dff91';
  const cCyan = '#38f2ff';
  const cWhite = '#e8ffff';

  const edges = [
    // Octahedron
    [0, 2, cGreen], [0, 3, cGreen], [0, 4, cGreen], [0, 5, cGreen],
    [1, 2, cGreen], [1, 3, cGreen], [1, 4, cGreen], [1, 5, cGreen],
    [2, 4, cCyan], [4, 3, cCyan], [3, 5, cCyan], [5, 2, cCyan],
    // Cross axes
    [6, 7, cWhite], [8, 9, cWhite], [10, 11, cWhite],
  ];

  // Outer beacon ring tilted 35 deg
  const segs = 12;
  const ringStart = verts.length;
  const tilt = 0.6;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * 6.5;
    const z0 = Math.sin(a) * 6.5;
    verts.push({
      x,
      y: z0 * Math.sin(tilt),
      z: z0 * Math.cos(tilt),
    });
  }
  for (let i = 0; i < segs; i++) {
    edges.push([ringStart + i, ringStart + ((i + 1) % segs), cGreen]);
  }

  return { verts, edges };
}

function buildMissile() {
  const verts = [
    { x: 0, y: 0, z: 2.8 },    // 0: nose
    { x: 0.4, y: 0.4, z: 0.8 },
    { x: -0.4, y: 0.4, z: 0.8 },
    { x: -0.4, y: -0.4, z: 0.8 },
    { x: 0.4, y: -0.4, z: 0.8 },
    { x: 0.4, y: 0.4, z: -2.2 },
    { x: -0.4, y: 0.4, z: -2.2 },
    { x: -0.4, y: -0.4, z: -2.2 },
    { x: 0.4, y: -0.4, z: -2.2 },
    // Fins
    { x: 1.5, y: 0, z: -2.4 },
    { x: -1.5, y: 0, z: -2.4 },
    { x: 0, y: 1.5, z: -2.4 },
    { x: 0, y: -1.5, z: -2.4 },
  ];
  const cBody = '#ffbe3b';
  const cFin = '#ff385c';
  const edges = [
    [0, 1, cBody], [0, 2, cBody], [0, 3, cBody], [0, 4, cBody],
    [1, 5, cBody], [2, 6, cBody], [3, 7, cBody], [4, 8, cBody],
    [5, 6, cBody], [6, 7, cBody], [7, 8, cBody], [8, 5, cBody],
    [1, 9, cFin], [5, 9, cFin], [8, 9, cFin],
    [2, 10, cFin], [6, 10, cFin], [7, 10, cFin],
    [1, 11, cFin], [5, 11, cFin], [6, 11, cFin],
    [4, 12, cFin], [8, 12, cFin], [7, 12, cFin],
  ];
  return { verts, edges };
}

function buildStarbaseRing() {
  // Massive alien space station outer ring + 4 radial spokes + docking superstructures
  const segs = 16;
  const verts = [];
  const edges = [];

  const cOuter = '#ff47e0';
  const cInner = '#38f2ff';
  const cSpoke = '#ffbe3b';

  const rOut = 92;
  const rIn = 68;
  const h = 11;

  const outTop = makeRing(rOut, h, segs);
  const outBot = makeRing(rOut, -h, segs);
  const inTop = makeRing(rIn, h * 0.7, segs);
  const inBot = makeRing(rIn, -h * 0.7, segs);
  const hubTop = makeRing(26, 14, 8);
  const hubBot = makeRing(26, -14, 8);

  const iOT = 0; verts.push(...outTop);
  const iOB = verts.length; verts.push(...outBot);
  const iIT = verts.length; verts.push(...inTop);
  const iIB = verts.length; verts.push(...inBot);
  const iHT = verts.length; verts.push(...hubTop);
  const iHB = verts.length; verts.push(...hubBot);

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([iOT + i, iOT + n, cOuter]);
    edges.push([iOB + i, iOB + n, cOuter]);
    edges.push([iIT + i, iIT + n, cInner]);
    edges.push([iIB + i, iIB + n, cInner]);
    if (i % 2 === 0) {
      edges.push([iOT + i, iOB + i, cOuter]);
      edges.push([iOT + i, iIT + i, cInner]);
      edges.push([iOB + i, iIB + i, cInner]);
      edges.push([iIT + i, iIB + i, cInner]);
    }
  }

  for (let i = 0; i < 8; i++) {
    const n = (i + 1) % 8;
    edges.push([iHT + i, iHT + n, cSpoke]);
    edges.push([iHB + i, iHB + n, cSpoke]);
    if (i % 2 === 0) {
      edges.push([iHT + i, iHB + i, cSpoke]);
    }
  }

  // 4 Major radial spokes connecting hub to inner ring
  for (let k = 0; k < 4; k++) {
    const ringIdx = k * 4;
    const hubIdx = k * 2;
    edges.push([iHT + hubIdx, iIT + ringIdx, cSpoke]);
    edges.push([iHB + hubIdx, iIB + ringIdx, cSpoke]);
    edges.push([iHT + ((hubIdx + 1) % 8), iIT + ((ringIdx + 1) % segs), cSpoke]);
    edges.push([iHB + ((hubIdx + 1) % 8), iIB + ((ringIdx + 1) % segs), cSpoke]);
  }

  // Tall upper & lower spire antennas on the hub
  const iSpireTop = verts.length;
  verts.push({ x: 0, y: 54, z: 0 });
  const iSpireBot = verts.length;
  verts.push({ x: 0, y: -54, z: 0 });

  for (let k = 0; k < 4; k++) {
    edges.push([iHT + k * 2, iSpireTop, cOuter]);
    edges.push([iHB + k * 2, iSpireBot, cOuter]);
  }

  return { verts, edges };
}

function buildStarbaseCore() {
  // Glowing icosahedron-like armored core
  const verts = [
    { x: 0, y: 20, z: 0 },
    { x: 0, y: -20, z: 0 },
  ];
  const segs = 8;
  const upper = makeRing(16, 8, segs);
  const lower = makeRing(16, -8, segs, Math.PI / segs);
  const iU = verts.length; verts.push(...upper);
  const iL = verts.length; verts.push(...lower);

  const edges = [];
  const cCore = '#ff385c';
  const cGlow = '#ffbe3b';

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([0, iU + i, cCore]);
    edges.push([1, iL + i, cCore]);
    edges.push([iU + i, iU + n, cGlow]);
    edges.push([iL + i, iL + n, cGlow]);
    edges.push([iU + i, iL + i, cCore]);
    edges.push([iU + n, iL + i, cCore]);
  }
  return { verts, edges };
}

function buildStarbaseShieldShell() {
  // Rotating energy barrier sphere around Starbase core
  const verts = [];
  const edges = [];
  const cShield = '#38f2ff';
  const segs = 12;
  const r = 30;

  const eq = makeRing(r, 0, segs);
  const top = makeRing(r * 0.72, r * 0.68, segs, Math.PI / segs);
  const bot = makeRing(r * 0.72, -r * 0.68, segs, Math.PI / segs);

  const iE = 0; verts.push(...eq);
  const iT = verts.length; verts.push(...top);
  const iB = verts.length; verts.push(...bot);
  const iNP = verts.length; verts.push({ x: 0, y: r, z: 0 });
  const iSP = verts.length; verts.push({ x: 0, y: -r, z: 0 });

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([iE + i, iE + n, cShield]);
    edges.push([iT + i, iT + n, cShield]);
    edges.push([iB + i, iB + n, cShield]);
    if (i % 2 === 0) {
      edges.push([iE + i, iT + i, cShield]);
      edges.push([iE + i, iB + i, cShield]);
      edges.push([iT + i, iNP, cShield]);
      edges.push([iB + i, iSP, cShield]);
    }
  }
  return { verts, edges };
}

function buildStarbaseGenerator() {
  // Shield generator pylon on Starbase spokes
  const segs = 6;
  const verts = [];
  const edges = [];
  const cPylon = '#38f2ff';
  const cCoil = '#4dff91';

  const base = makeRing(7.5, -7, segs);
  const mid = makeRing(5.5, 2, segs);
  const top = makeRing(4.0, 10, segs);

  const iB = 0; verts.push(...base);
  const iM = verts.length; verts.push(...mid);
  const iT = verts.length; verts.push(...top);
  const iTip = verts.length; verts.push({ x: 0, y: 15, z: 0 });

  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([iB + i, iB + n, cPylon]);
    edges.push([iM + i, iM + n, cCoil]);
    edges.push([iT + i, iT + n, cPylon]);
    edges.push([iB + i, iM + i, cPylon]);
    edges.push([iM + i, iT + i, cCoil]);
    edges.push([iT + i, iTip, cCoil]);
  }
  return { verts, edges };
}

function buildStarbaseTurret() {
  // Heavy alien laser battery
  const verts = [
    // Base octagon-ish box
    { x: -6, y: -4, z: -6 }, { x: 6, y: -4, z: -6 },
    { x: 6, y: -4, z: 6 }, { x: -6, y: -4, z: 6 },
    { x: -4.5, y: 4.5, z: -4.5 }, { x: 4.5, y: 4.5, z: -4.5 },
    { x: 4.5, y: 4.5, z: 4.5 }, { x: -4.5, y: 4.5, z: 4.5 },
    // Twin barrels pointing +Z
    { x: -2.2, y: 1.5, z: 4.5 }, { x: -2.2, y: 1.5, z: 14 },
    { x: 2.2, y: 1.5, z: 4.5 }, { x: 2.2, y: 1.5, z: 14 },
  ];
  const cTurret = '#ff385c';
  const cBarrel = '#ffbe3b';
  const edges = [
    [0, 1, cTurret], [1, 2, cTurret], [2, 3, cTurret], [3, 0, cTurret],
    [4, 5, cTurret], [5, 6, cTurret], [6, 7, cTurret], [7, 4, cTurret],
    [0, 4, cTurret], [1, 5, cTurret], [2, 6, cTurret], [3, 7, cTurret],
    [8, 9, cBarrel], [10, 11, cBarrel], [9, 11, cBarrel],
  ];
  return { verts, edges };
}

function buildShieldBubble() {
  const segs = 10;
  const verts = [];
  const edges = [];
  const r = 6.2;
  const eq = makeRing(r, 0, segs);
  const up = makeRing(r * 0.65, r * 0.65, segs, Math.PI / segs);
  const dn = makeRing(r * 0.65, -r * 0.65, segs, Math.PI / segs);
  const iE = 0; verts.push(...eq);
  const iU = verts.length; verts.push(...up);
  const iD = verts.length; verts.push(...dn);
  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    edges.push([iE + i, iE + n]);
    edges.push([iU + i, iU + n]);
    edges.push([iD + i, iD + n]);
    if (i % 2 === 0) {
      edges.push([iE + i, iU + i]);
      edges.push([iE + i, iD + i]);
    }
  }
  return { verts, edges };
}

export const MESHES = {
  HERO_SHIP: buildHeroShip(),
  UFO_SCOUT: buildUfoScout(),
  UFO_INTERCEPTOR: buildUfoInterceptor(),
  UFO_HEAVY: buildUfoHeavy(),
  REPAIR_DRONE: buildRepairDrone(),
  MISSILE: buildMissile(),
  STARBASE_RING: buildStarbaseRing(),
  STARBASE_CORE: buildStarbaseCore(),
  STARBASE_SHIELD_SHELL: buildStarbaseShieldShell(),
  STARBASE_GENERATOR: buildStarbaseGenerator(),
  STARBASE_TURRET: buildStarbaseTurret(),
  SHIELD_BUBBLE: buildShieldBubble(),
};
