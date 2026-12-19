// Shared, pre-merged low-poly models. Each model is a single geometry with vertex colors,
// so every tree/animal/person costs only one or a few draw calls.
import * as THREE from './three.js';

export const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });

export const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

export function merge(parts) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color();
  for (const [g0, color, m] of parts) {
    const g = (g0.index ? g0.toNonIndexed() : g0.clone()).applyMatrix4(m);
    c.set(color);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
    for (let i = 0; i < p.length / 3; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const Box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const Sphere = (r, a = 10, b = 8) => new THREE.SphereGeometry(r, a, b);
const Cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);

export const treeGeo = merge([
  [Box(0.4, 1, 0.4), 0x5a3a22, M(0, 0.5, 0)],
  [Cone(1.6, 2), 0x1f5f3a, M(0, 1.6, 0)],
  [Cone(1.2, 1.7), 0x24683f, M(0, 2.8, 0)],
  [Cone(0.8, 1.4), 0x2a7346, M(0, 3.8, 0)],
  [Cone(0.42, 0.5), 0xffffff, M(0, 4.35, 0)],
]);

function rabbit(fur) {
  return merge([
    [Sphere(0.35), fur, M(0, 0.32, 0, 0, 0, 0, 1, 0.9, 1.3)],
    [Sphere(0.22), fur, M(0, 0.62, -0.38)],
    [Box(0.08, 0.38, 0.05), fur, M(-0.08, 0.95, -0.36, 0.2, 0, -0.15)],
    [Box(0.08, 0.38, 0.05), fur, M(0.08, 0.95, -0.36, 0.2, 0, 0.15)],
    [Sphere(0.12, 6, 4), 0xffffff, M(0, 0.4, 0.45)],
    [Sphere(0.04, 4, 3), 0x111111, M(-0.12, 0.68, -0.52)],
    [Sphere(0.04, 4, 3), 0x111111, M(0.12, 0.68, -0.52)],
  ]);
}
export const rabbitGeos = [rabbit(0xf4f4f4), rabbit(0xb08560), rabbit(0x9a9a9a)];

const deerBrown = 0x8b5a2b, antler = 0xd9c3a0;
export const deerGeo = merge([
  [Box(0.7, 0.7, 1.7), deerBrown, M(0, 1.3, 0)],
  ...[[-0.25, -0.65], [0.25, -0.65], [-0.25, 0.65], [0.25, 0.65]].map(([x, z]) => [Box(0.14, 1.0, 0.14), deerBrown, M(x, 0.5, z)]),
  [Box(0.3, 0.8, 0.3), deerBrown, M(0, 1.9, -0.8, 0.4)],
  [Box(0.35, 0.35, 0.65), deerBrown, M(0, 2.3, -1.1)],
  [Box(0.06, 0.6, 0.06), antler, M(-0.15, 2.7, -1.0, 0, 0, 0.3)],
  [Box(0.06, 0.6, 0.06), antler, M(0.15, 2.7, -1.0, 0, 0, -0.3)],
  [Sphere(0.12, 6, 4), 0xffffff, M(0, 1.5, 0.9)],
]);

const COATS = [0xd62828, 0x2a9d8f, 0x3a86ff, 0x6a4c93, 0xf4a261, 0x2b9348];
const SKIN = [0xf2c7a5, 0xc68863, 0x8d5524, 0xe0ac69];
export const personGeos = COATS.map((coat, i) => merge([
  [Box(0.7, 0.9, 0.45), coat, M(0, 1.35, 0)],
  [Box(0.18, 0.75, 0.18), coat, M(-0.45, 1.35, 0, 0, 0, 0.15)],
  [Box(0.18, 0.75, 0.18), coat, M(0.45, 1.35, 0, 0, 0, -0.15)],
  [Box(0.72, 0.14, 0.5), 0xffffff, M(0, 1.84, 0)],
  [Sphere(0.27), SKIN[i % SKIN.length], M(0, 2.13, 0)],
  [Cone(0.28, 0.5, 8), COATS[(i + 2) % COATS.length], M(0, 2.5, 0)],
  [Sphere(0.08, 6, 4), 0xffffff, M(0, 2.77, 0)],
]));
export const legGeo = (() => {
  const g = new THREE.BoxGeometry(0.22, 0.9, 0.22);
  g.translate(0, -0.45, 0); // pivot at the hip
  return g;
})();
export const legMat = new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.9 });
