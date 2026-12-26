// 3D Vector & Orthonormal Basis Math for Vector Starship
// Coordinate frame: +X = Right, +Y = Up, +Z = Forward (right-handed: right x up = forward)

export function vec3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

export function clone3(v) {
  return { x: v.x, y: v.y, z: v.z };
}

export function add3(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(v, s) {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function addScaled3(a, b, s) {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
}

export function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function lenSq3(v) {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function len3(v) {
  return Math.hypot(v.x, v.y, v.z);
}

export function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function norm3(v) {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l < 1e-8) return { x: 0, y: 0, z: 1 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function lerp3(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function createBasis() {
  return {
    right: { x: 1, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    forward: { x: 0, y: 0, z: 1 },
  };
}

export function cloneBasis(b) {
  return {
    right: clone3(b.right),
    up: clone3(b.up),
    forward: clone3(b.forward),
  };
}

export function orthonormalizeBasis(b) {
  b.forward = norm3(b.forward);
  let r = cross3(b.up, b.forward);
  if (lenSq3(r) < 1e-8) {
    // Fallback if up aligns with forward
    const fallback = Math.abs(b.forward.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    r = cross3(fallback, b.forward);
  }
  b.right = norm3(r);
  b.up = norm3(cross3(b.forward, b.right));
  return b;
}

export function basisFromForward(forwardDir, upHint = { x: 0, y: 1, z: 0 }) {
  const b = {
    forward: norm3(forwardDir),
    up: clone3(upHint),
    right: { x: 1, y: 0, z: 0 },
  };
  return orthonormalizeBasis(b);
}

// Local rotations preserving right x up = forward
export function rotateBasisYaw(b, angle) {
  if (Math.abs(angle) < 1e-9) return;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const f = b.forward;
  const r = b.right;
  b.forward = {
    x: f.x * c + r.x * s,
    y: f.y * c + r.y * s,
    z: f.z * c + r.z * s,
  };
  b.right = {
    x: r.x * c - f.x * s,
    y: r.y * c - f.y * s,
    z: r.z * c - f.z * s,
  };
}

export function rotateBasisPitch(b, angle) {
  // Positive angle pitches nose UP (+Y)
  if (Math.abs(angle) < 1e-9) return;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const f = b.forward;
  const u = b.up;
  b.forward = {
    x: f.x * c + u.x * s,
    y: f.y * c + u.y * s,
    z: f.z * c + u.z * s,
  };
  b.up = {
    x: u.x * c - f.x * s,
    y: u.y * c - f.y * s,
    z: u.z * c - f.z * s,
  };
}

export function rotateBasisRoll(b, angle) {
  // Positive angle rolls clockwise (right wing down)
  if (Math.abs(angle) < 1e-9) return;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const r = b.right;
  const u = b.up;
  b.right = {
    x: r.x * c - u.x * s,
    y: r.y * c - u.y * s,
    z: r.z * c - u.z * s,
  };
  b.up = {
    x: u.x * c + r.x * s,
    y: u.y * c + r.y * s,
    z: u.z * c + r.z * s,
  };
}

export function lerpBasis(a, b, t) {
  const out = {
    forward: lerp3(a.forward, b.forward, t),
    up: lerp3(a.up, b.up, t),
    right: lerp3(a.right, b.right, t),
  };
  return orthonormalizeBasis(out);
}

export function localToWorld(local, pos, basis, scale = 1) {
  const lx = local.x * scale;
  const ly = local.y * scale;
  const lz = local.z * scale;
  return {
    x: pos.x + basis.right.x * lx + basis.up.x * ly + basis.forward.x * lz,
    y: pos.y + basis.right.y * lx + basis.up.y * ly + basis.forward.y * lz,
    z: pos.z + basis.right.z * lx + basis.up.z * ly + basis.forward.z * lz,
  };
}

export function worldToCamera(worldPos, camPos, camBasis) {
  const dx = worldPos.x - camPos.x;
  const dy = worldPos.y - camPos.y;
  const dz = worldPos.z - camPos.z;
  return {
    x: dx * camBasis.right.x + dy * camBasis.right.y + dz * camBasis.right.z,
    y: dx * camBasis.up.x + dy * camBasis.up.y + dz * camBasis.up.z,
    z: dx * camBasis.forward.x + dy * camBasis.forward.y + dz * camBasis.forward.z,
  };
}

// Clip a 3D camera-space segment against the near plane z = nearZ.
// Returns null if fully behind camera, otherwise { a, b }.
export function clipSegmentNear(a, b, nearZ = 1.2) {
  const aIn = a.z >= nearZ;
  const bIn = b.z >= nearZ;
  if (!aIn && !bIn) return null;
  if (aIn && bIn) return { a, b };

  const t = (nearZ - a.z) / (b.z - a.z);
  const clipped = {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: nearZ,
  };
  return aIn ? { a, b: clipped } : { a: clipped, b };
}

export function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

export function randomUnitVec3() {
  const z = Math.random() * 2 - 1;
  const theta = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: r * Math.cos(theta), y: r * Math.sin(theta), z };
}
