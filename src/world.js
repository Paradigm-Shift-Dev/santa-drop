// One self-contained game world: its own scene, town, sleigh(s), presents, score and clock.
// Solo and co-op use one world; competition runs two of them side by side.
import * as THREE from './three.js';
import { sfx } from './audio.js';
import { createAurora } from './aurora.js';
import { vcMat, treeGeo, rabbitGeos, deerGeo, personGeos, legGeo, legMat, merge, M } from './models.js';

// ---------- Tunables ----------
export const SLEIGH_Y = 16;       // flight altitude
const DROP_Y = SLEIGH_Y + 1;      // presents start here
const CHIMNEY_TOP = 9;            // every chimney opening sits at this height
const HIT_RADIUS = 1.8;           // how close (horizontally) a present must pass the chimney centre
const LANES = [-14, -7, 0, 7, 14];
const ROW_SPACING = 16;
const X_LIMIT = 16;
const START_TIME = 60;            // seconds; the clock only runs while you're missing
const STREAK_BONUS_TIME = 5;      // seconds added for every full streak
const MAX_COMBO = 10;
const MISS_PENALTY = 2;           // seconds lost for each present that misses its chimney
export const BASE_SPEED = 8;
const SPEED_LIMIT = 60;
const GIFT_STEER = 9;             // co-pilot: how fast a falling gift can be nudged (units/s)
const DROP_COOLDOWN = 0.3;        // co-pilot: minimum time between two gifts
const SKY = 0x0b1530;
const RADIUS_PER_LEVEL = 0.25;    // the drop zone grows this much for every streak level…
const MAX_RADIUS_LEVELS = 6;      // …up to this many levels
// What each streak level (every 10 hits in a row; 20 in co-op) adds. Levels stack.
const LEVEL_NAMES = ['', 'Santa is dancing!', 'Reindeer party!', 'Sparkle trail!', 'Rainbow trail!', 'Fireworks!', 'Golden snow!', 'Unstoppable!'];

// Music sync: one row of houses lasts N beats. N halves as the sleigh gets faster, so the tempo stays musical.
export function beatsPerRow(speed) {
  let n = 4;
  while (n > 1 / 256 && (60 * n * speed) / ROW_SPACING >= 168) n /= 2;
  return n;
}
const PRESENT_COLORS = [0xe63946, 0x2a9d8f, 0xf4a261, 0x6a4c93, 0x3a86ff, 0xffbe0b];

// Speed grows with every delivery: quickly over the first 100, then more gently (up to a limit).
const soloSpeed = (d) => Math.min(BASE_SPEED + 0.26 * Math.min(d, 100) + 0.08 * Math.max(0, d - 100), SPEED_LIMIT);

// Rule sets. "free" = gifts are dropped by hand and can land in any chimney (co-pilot).
const RULES = {
  solo: { gravity: 24, bonusEvery: 10, speedFor: soloSpeed },
  coop: { gravity: 24, bonusEvery: 20, speedFor: (d) => soloSpeed(d / 2) },
  copilot: { gravity: 9, bonusEvery: 10, free: true, speedFor: (d) => Math.min(BASE_SPEED + 0.12 * d, 24) },
  // Santa's Helper: Santa steers by himself ("auto"); the players are elves who take turns ("turns") to throw.
  // No speed limit: every delivery adds the same amount, so the game keeps getting faster until someone slips.
  helper: { gravity: 24, bonusEvery: 10, auto: true, turns: true, speedFor: (d) => BASE_SPEED + 0.25 * d },
};

// Santa's Helper: one colour per elf. Elf number k is played with the number key helperKey(k).
export const HELPER_COLORS = ['#e63946', '#f4832b', '#ffd23f', '#a7e34b', '#2fbf71', '#27c4c4', '#6fb7ff', '#3d5afe', '#b06cff', '#ff6fb5'];
export const helperKey = (k) => (k + 1) % 10; // elves 1–9 use keys 1–9, the tenth elf uses 0

// Team colours: 0 = red, 1 = green.
const TEAM = [
  { sleigh: 0xc1121f, wall: 0xc8102e, candy: 0xd62839, star: 0xff4d5e },
  { sleigh: 0x178a45, wall: 0x1c8a4a, candy: 0x1fa055, star: 0x4dff88 },
];

// ---------- Shared helpers, geometries and materials ----------
const geoCache = new Map();
const cached = (key, make) => geoCache.get(key) || (geoCache.set(key, make()), geoCache.get(key));
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const half = (v) => Math.round(v * 2) / 2;
// Small seeded generator, so both competition players get the same chimney path.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ordinary houses avoid red and green so the gingerbread targets stand out.
const houseMats = [0x5c7a99, 0x9a8c6e, 0x7d6b8f, 0x4f6d7a, 0x8a7a66].map((c) => mat(c));
const wallMats = TEAM.map((t) => mat(t.wall, { roughness: 0.6 }));
const candyMats = TEAM.map((t) => mat(t.candy, { roughness: 0.4 }));
const icingMat = mat(0xffffff, { roughness: 0.5 });
const roofMat = mat(0x3d2b2b);
const snowMat = mat(0xffffff, { roughness: 1 });
const windowMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb84d, emissiveIntensity: 1.2 });
const doorMat = mat(0x4a2c1a);
const holeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
const litHoleMat = new THREE.MeshBasicMaterial({ color: 0xffd84d });
const goldStarMat = new THREE.MeshStandardMaterial({ color: 0xffd84d, emissive: 0xffb300, emissiveIntensity: 1.5 });
const teamStarMats = TEAM.map((t) => new THREE.MeshStandardMaterial({ color: t.star, emissive: t.star, emissiveIntensity: 1.3 }));
const starGeo = new THREE.OctahedronGeometry(0.55);
const holeGeo = new THREE.PlaneGeometry(1.0, 1.0);
const presentMats = PRESENT_COLORS.map((c) => mat(c, { roughness: 0.5 }));
const ribbonMat = mat(0xffe27a, { roughness: 0.4 });
const chuteMat = mat(0xffffff, { roughness: 0.6, side: THREE.DoubleSide });
const chuteGeo = new THREE.ConeGeometry(1.0, 0.7, 8, 1, true);
const sparkGeo = new THREE.SphereGeometry(0.12, 6, 4);

// Gingerbread trim for target houses: icing edges, gumdrops on the eaves and candy canes,
// merged into one vertex-coloured mesh per house size and colour (cached, so it's cheap).
const ICING = 0xffffff;
const gumdropGeo = new THREE.SphereGeometry(0.22, 6, 4);
const caneGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.27, 6);
function gingerTrim(w, h, d, hs, team) {
  const CANDY = TEAM[team].candy;
  return cached(`ginger${w},${h},${d},${hs},${team}`, () => {
    const B = (a, b, c) => new THREE.BoxGeometry(a, b, c);
    const parts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([B(0.25, h, 0.25), ICING, M(sx * w / 2, h / 2, sz * d / 2)]);
    for (const sz of [-1, 1]) parts.push([B(w + 0.3, 0.25, 0.25), ICING, M(0, h, sz * d / 2)]);
    for (const sx of [-1, 1]) parts.push([B(0.25, 0.25, d + 0.3), ICING, M(sx * w / 2, h, 0)]);
    for (const wx of [-w / 4, w / 4]) parts.push([B(1.2, 1.2, 0.04), ICING, M(wx, h * 0.6, d / 2 + 0.01)]);
    parts.push([B(0.04, 1.2, 1.2), ICING, M(w / 2 + 0.01, h * 0.6, 0)]);
    parts.push([B(0.04, 1.2, 1.2), ICING, M(-w / 2 - 0.01, h * 0.6, 0)]);
    parts.push([B(1.3, 2.05, 0.04), ICING, M(0, 1.0, d / 2 + 0.01)]);
    const n = Math.max(3, Math.round((hs * 2) / 0.75));
    let k = 0;
    for (let i = 0; i < n; i++) {
      const u = -hs + (i + 0.5) * ((2 * hs) / n);
      for (const [x, z] of [[u, hs], [u, -hs], [hs, u], [-hs, u]]) parts.push([gumdropGeo, k++ % 2 ? CANDY : ICING, M(x, h + 0.12, z)]);
    }
    for (const cx of [-0.95, 0.95]) {
      for (let s = 0; s < 6; s++) parts.push([caneGeo, s % 2 ? CANDY : ICING, M(cx, 0.135 + s * 0.27, d / 2 + 0.35)]);
      parts.push([B(0.4, 0.16, 0.16), CANDY, M(cx - Math.sign(cx) * 0.16, 1.68, d / 2 + 0.35)]);
      parts.push([B(0.16, 0.3, 0.16), ICING, M(cx - Math.sign(cx) * 0.36, 1.55, d / 2 + 0.35)]);
    }
    return merge(parts);
  });
}

function buildSleigh(bodyColor) {
  const g = new THREE.Group();
  const body = mat(bodyColor, { roughness: 0.5 });
  const red = mat(0xc1121f, { roughness: 0.5 });
  const gold = mat(0xffc94a, { metalness: 0.6, roughness: 0.3 });
  const white = mat(0xffffff);

  g.add(box(2.4, 0.9, 3.4, body, 0, 0.6, 0));
  g.add(box(2.4, 1.0, 0.6, body, 0, 1.3, 1.4));
  g.add(box(0.15, 0.15, 4.2, gold, -1.0, 0, -0.2));
  g.add(box(0.15, 0.15, 4.2, gold, 1.0, 0, -0.2));
  g.add(box(0.15, 0.6, 0.15, gold, -1.0, -0.2, -2.2));
  g.add(box(0.15, 0.6, 0.15, gold, 1.0, -0.2, -2.2));

  const add = (geo, m, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  // Santa is his own group (pivot at the seat) so he can dance.
  const santa = new THREE.Group();
  santa.position.set(0, 1.0, 0.6);
  add(new THREE.CylinderGeometry(0.55, 0.7, 1.3, 16), red, 0, 0.6, 0, santa);
  santa.add(box(1.25, 0.18, 1.25, mat(0x222222), 0, 0.35, 0));
  add(new THREE.SphereGeometry(0.42, 16, 12), mat(0xf2c7a5), 0, 1.55, 0, santa);
  add(new THREE.SphereGeometry(0.38, 16, 12), white, 0, 1.38, -0.25, santa).scale.set(1, 1.1, 0.7);
  add(new THREE.ConeGeometry(0.42, 0.9, 16), red, 0, 2.1, 0.05, santa).rotation.x = 0.35;
  add(new THREE.SphereGeometry(0.14, 10, 8), white, 0, 2.5, 0.25, santa);
  santa.userData.arms = [-1, 1].map((side) => {
    const arm = new THREE.Group(); // pivot at the shoulder
    arm.position.set(side * 0.62, 1.05, 0);
    arm.add(box(0.22, 0.75, 0.22, red, 0, -0.32, 0));
    arm.add(box(0.26, 0.2, 0.26, white, 0, -0.75, 0));
    santa.add(arm);
    return arm;
  });
  g.add(santa);
  g.userData.santa = santa;
  g.userData.deer = [];
  add(new THREE.SphereGeometry(0.8, 16, 12), mat(0x7a4a2a), 0.3, 1.5, 1.6).scale.set(1, 1.15, 0.9);

  const deerMat = mat(0x8b5a2b);
  for (const [i, z] of [[0, -4.5], [1, -7.5]]) {
    for (const x of [-0.8, 0.8]) {
      const d = new THREE.Group();
      d.add(box(0.6, 0.6, 1.6, deerMat, 0, 0.6, 0));
      d.add(box(0.4, 0.4, 0.6, deerMat, 0, 1.1, -0.9));
      for (const lx of [-0.2, 0.2]) for (const lz of [-0.6, 0.6]) d.add(box(0.12, 0.6, 0.12, deerMat, lx, 0.05, lz));
      for (const ax of [-0.15, 0.15]) d.add(box(0.06, 0.5, 0.06, mat(0xd9c3a0), ax, 1.5, -0.9));
      if (i === 1) {
        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
        nose.position.set(0, 1.05, -1.25);
        d.add(nose);
      }
      d.position.set(x, 0, z);
      d.userData.phase = Math.random() * Math.PI * 2;
      d.userData.row = i;
      g.userData.deer.push(d);
      g.add(d);
    }
  }
  g.add(box(0.05, 0.05, 6.5, gold, -0.8, 0.9, -4));
  g.add(box(0.05, 0.05, 6.5, gold, 0.8, 0.9, -4));
  return g;
}

const _color = new THREE.Color(), _v = new THREE.Vector3(); // scratch objects

// An elf in a tunic and pointed hat of the given colour, arms up (ready to catch, throw or hold up a friend).
function elfGeo(color) {
  return cached(`elf${color}`, () => {
    const B = (a, b, c) => new THREE.BoxGeometry(a, b, c);
    const SKIN = 0xf2c7a5, WHITE = 0xffffff;
    const parts = [
      [B(0.5, 0.55, 0.34), color, M(0, 0.68, 0)],
      [B(0.52, 0.08, 0.36), 0x1a1a1a, M(0, 0.55, 0)],
      [B(0.56, 0.1, 0.4), WHITE, M(0, 0.97, 0)],
      [new THREE.SphereGeometry(0.2, 10, 8), SKIN, M(0, 1.2, 0)],
      [new THREE.ConeGeometry(0.2, 0.5, 8), color, M(0, 1.6, 0)],
      [new THREE.SphereGeometry(0.07, 6, 4), WHITE, M(0, 1.87, 0)],
    ];
    for (const side of [-1, 1]) {
      parts.push([B(0.14, 0.42, 0.14), WHITE, M(side * 0.11, 0.21, 0)]);
      parts.push([B(0.12, 0.45, 0.12), color, M(side * 0.36, 1.05, 0, 0, 0, -side * 0.5)]);
      parts.push([new THREE.ConeGeometry(0.06, 0.2, 4), SKIN, M(side * 0.23, 1.22, 0, 0, 0, -side * 1.2)]);
    }
    return merge(parts);
  });
}

// A round badge with the elf's key number in the elf's colour (floats over houses and over the thrower).
const numberMats = [];
function numberMat(k) {
  if (!numberMats[k]) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = HELPER_COLORS[k];
    g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#ffffff'; g.stroke();
    g.font = '900 84px Impact, "Arial Black", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = '#0a0a0d'; g.strokeText(helperKey(k), 64, 70);
    g.fillStyle = '#ffffff'; g.fillText(helperKey(k), 64, 70);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    numberMats[k] = new THREE.SpriteMaterial({ map, fog: false });
  }
  return numberMats[k];
}
function numberBadge(k, size) {
  const s = new THREE.Sprite(numberMat(k));
  s.scale.setScalar(size);
  return s;
}

// Where the elves who are not throwing stand: a human pyramid, bottom row first.
function pyramidSlots(count) {
  let base = 1;
  while ((base * (base + 1)) / 2 < count) base++;
  const slots = [];
  for (let row = 0; row < base && slots.length < count; row++) {
    const n = base - row;
    for (let i = 0; i < n && slots.length < count; i++) slots.push(new THREE.Vector3((i - (n - 1) / 2) * 0.74, 2.05 + row * 1.12, 1.55));
  }
  return slots;
}
const THROWER_SPOT = new THREE.Vector3(-1.0, 1.05, -0.9); // on the sleigh's left side, next to Santa

function makeRing() {
  const ring = new THREE.Mesh(
    cached('ring', () => new THREE.RingGeometry(HIT_RADIUS - 0.35, HIT_RADIUS, 40)),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }),
  );
  ring.renderOrder = 10;
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  return ring;
}

export class World {
  // hooks: { popup(text, color), over() }
  constructor(hooks = {}) {
    this.hooks = hooks;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(SKY, 70, 200);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 700);
    this.camera.position.set(0, SLEIGH_Y + 13, 17);
    // Top-down "gift cam" used in co-pilot mode.
    this.pipCamera = new THREE.PerspectiveCamera(46, 1.25, 0.1, 200);
    this.pipCamera.up.set(0, 0, -1);

    scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x223355, 0.9));
    this.moon = new THREE.DirectionalLight(0xcfe0ff, 1.6);
    this.moon.shadow.mapSize.set(2048, 2048);
    Object.assign(this.moon.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 150 });
    scene.add(this.moon, this.moon.target);

    this.ground = new THREE.Mesh(cached('ground', () => new THREE.PlaneGeometry(900, 900)), mat(0xe8f0ff, { roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    scene.add(this.ground);

    const starPts = [];
    for (let i = 0; i < 1500; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(450);
      starPts.push(v.x, Math.abs(v.y) + 10, v.z);
    }
    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPts, 3));
    this.stars = new THREE.Points(starsGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, fog: false }));
    this.moonDisc = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff6d8, fog: false }));
    scene.add(this.stars, this.moonDisc);

    this.aurora = createAurora(scene, 5);

    const SNOW_MAX = 5000;
    this.snowCount = 2500;
    this.snowPos = new Float32Array(SNOW_MAX * 3);
    for (let i = 0; i < SNOW_MAX; i++) {
      this.snowPos[i * 3] = rand(-60, 60);
      this.snowPos[i * 3 + 1] = rand(0, 40);
      this.snowPos[i * 3 + 2] = rand(-110, 25);
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snow = new THREE.Points(this.snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.25, transparent: true, opacity: 0.85 }));
    this.snow.frustumCulled = false;
    scene.add(this.snow);

    this.sleighMeshes = TEAM.map((t) => buildSleigh(t.sleigh));
    this.aimRings = TEAM.map(() => makeRing());
    this.giftRing = makeRing();   // co-pilot: where the falling gift will land
    scene.add(...this.sleighMeshes, ...this.aimRings, this.giftRing);

    // Santa's Helper extras, all riding on the red sleigh: a plank for the pyramid, the present the thrower holds, the thrower's number.
    this.elves = [];     // { mesh }
    this.plank = box(3.1, 0.12, 1.1, mat(0x8b5a2b), 0, 1.95, 1.55);
    this.heldPresent = new THREE.Group();
    this.heldPresent.add(box(0.5, 0.5, 0.5, presentMats[0]), box(0.52, 0.52, 0.1, ribbonMat), box(0.1, 0.52, 0.52, ribbonMat));
    this.turnBadge = numberBadge(0, 1.5);
    this.sleighMeshes[0].add(this.plank, this.heldPresent, this.turnBadge);

    this.targets = [];   // chimneys to deliver to: { z, x, house, owner, crossed, done, helper, armed }
    this.houses = [];    // all house objects (for roof collision)
    this.critters = [];  // animated people/animals: { obj, update(dt,t) }
    this.props = [];     // static decoration (trees)
    this.presents = [];
    this.sparks = [];
    this.detail = { trees: 4, rabbits: 1, deer: 1, people: 2 };
    this.s = {};
    this.reset();
  }

  applyDetail(L) {
    this.detail = L;
    this.moon.castShadow = L.shadow > 0;
    if (L.shadow && this.moon.shadow.mapSize.x !== L.shadow) {
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
      this.moon.shadow.mapSize.set(L.shadow, L.shadow);
    }
    this.snowCount = L.snow;
    this.snowGeo.setDrawRange(0, L.snow);
    this.aurora.setVisibleCount(L.aurora);
  }

  setAspect(aspect) {
    if (this.camera.aspect === aspect) return;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.1 ? 76 : 62; // narrow split-screen halves get a wider lens
    this.camera.updateProjectionMatrix();
  }

  // kind: 'solo' | 'coop' | 'copilot'. colors: one team colour per sleigh.
  // seed: same seed = same chimney path. playing: false = attract-mode autopilot.
  // helpers: number of elves (players) in Santa's Helper.
  // demo: Santa's Helper played by itself, perfectly (the elves never miss).
  reset({ kind = 'solo', colors = [0], seed = 0, playing = false, helpers = 0, demo = false } = {}) {
    const { scene } = this;
    for (const h of this.houses) scene.remove(h.group);
    for (const c of this.critters) scene.remove(c.obj);
    for (const p of this.props) scene.remove(p);
    for (const p of this.presents) scene.remove(p.mesh);
    for (const s of this.sparks) { s.items.forEach((i) => scene.remove(i.mesh)); s.material.dispose(); }
    this.targets = []; this.houses = []; this.critters = []; this.props = []; this.presents = []; this.sparks = [];

    this.kind = kind;
    this.rules = RULES[kind];
    this.fallTime = Math.sqrt((2 * (DROP_Y - CHIMNEY_TOP)) / this.rules.gravity);
    this.rng = seed ? seeded(seed) : Math.random;
    this.z = 0;
    this.nextRowZ = -50;
    this.rowIndex = 0;
    this.weave = 3;
    this.activeGift = null;
    this.pipTimer = 0;
    this.lastDrop = -1;
    this.now = 0;
    this.level = 0;            // streak level: +1 for every full streak
    this.hitRadius = HIT_RADIUS;
    this.trailTimer = 0;
    this.fireworkTimer = 0;
    this.demo = demo;
    this.lastBurst = -1;
    this.helperCount = RULES[kind].turns ? Math.max(1, Math.min(10, helpers)) : 0;
    this.turn = 0;             // how many throws have been handed out so far
    for (const e of this.elves) this.sleighMeshes[0].remove(e.mesh);
    this.elves = [];
    for (let k = 0; k < this.helperCount; k++) {
      const mesh = new THREE.Mesh(elfGeo(HELPER_COLORS[k]), vcMat);
      mesh.castShadow = true;
      mesh.position.set(0, 2, 1.5);
      this.sleighMeshes[0].add(mesh);
      this.elves.push({ mesh });
    }
    this.plank.visible = this.helperCount > 1;
    this.heldPresent.visible = this.turnBadge.visible = this.helperCount > 0;

    [...this.sleighMeshes, ...this.aimRings, this.giftRing].forEach((m) => { m.visible = false; });
    const two = colors.length === 2;
    this.pilots = colors.map((color, i) => {
      const mesh = this.sleighMeshes[color];
      const lane = two ? (i ? 3 : 1) : 2;
      mesh.visible = true;
      mesh.position.set(LANES[lane], SLEIGH_Y, 0);
      mesh.rotation.set(0, 0, 0);
      return { mesh, color, ring: this.aimRings[color], vx: 0, missing: false, lane, dest: lane, lift: 0, groove: 0, roll: 0 };
    });

    Object.assign(this.s, {
      phase: playing ? 'playing' : 'idle', score: 0, delivered: 0, missed: 0, combo: 1, streak: 0, bestStreak: 0,
      time: START_TIME, speed: playing ? BASE_SPEED : 10,
    });
  }

  get ticking() { return this.pilots.some((p) => p.missing); }

  // --- Rhythm: the music follows these so that a beat lands exactly when a present drops ---
  get beatsPerRow() { return beatsPerRow(this.s.speed); }
  get bpm() { return (60 * this.beatsPerRow * this.s.speed) / ROW_SPACING; }
  get aimZ() { return this.z - this.s.speed * this.fallTime; } // the depth a present dropped right now would land at
  // Seconds until the next row of chimneys reaches the drop point (null if there is none).
  get dropIn() {
    const aimZ = this.aimZ, next = this.targets.find((t) => t.z <= aimZ);
    return next ? (aimZ - next.z) / this.s.speed : null;
  }
  // Position in the music, counted in beats; whole numbers fall on the drops.
  get beat() { return ((-50 - this.aimZ) / ROW_SPACING) * this.beatsPerRow; }
  get pipActive() { return this.s.phase === 'playing' && (!!this.activeGift || this.pipTimer > 0); }

  // ---------- Town ----------
  // star: the marker floating over a target chimney (a spinning star, or a number badge in Santa's Helper).
  spawnHouse(x, z, team, star) {
    const target = team >= 0;
    const w = half(rand(4, 5.2)), d = half(rand(4, 5.5)), h = half(rand(3.5, 5.5)), rh = 2.6;
    const halfSize = Math.max(w, d) / 2 + 0.4;
    // The chimney sits exactly on (x, z); the house body is shifted around it.
    const offX = target ? rand(-0.5, 0.5) * (halfSize - 1.3) : 0;
    const offZ = target ? rand(-0.5, 0.5) * (halfSize - 1.3) : 0;
    const g = new THREE.Group();
    g.position.set(x - offX, 0, z - offZ);
    g.add(box(w, h, d, target ? wallMats[team] : pick(houseMats), 0, h / 2, 0));

    const roof = new THREE.Mesh(cached(`roof${halfSize}`, () => new THREE.ConeGeometry(halfSize * Math.SQRT2, rh, 4)), target ? icingMat : roofMat);
    roof.rotation.y = Math.PI / 4; roof.position.y = h + rh / 2; roof.castShadow = true;
    g.add(roof);
    const roofSnow = new THREE.Mesh(cached(`rs${halfSize}`, () => new THREE.ConeGeometry(halfSize * Math.SQRT2 * 0.55, rh * 0.55, 4)), target ? candyMats[team] : snowMat);
    roofSnow.rotation.y = Math.PI / 4; roofSnow.position.y = h + rh - (rh * 0.55) / 2 + 0.05;
    g.add(roofSnow);

    for (const wx of [-w / 4, w / 4]) g.add(box(0.9, 0.9, 0.05, windowMat, wx, h * 0.6, d / 2 + 0.03));
    g.add(box(0.05, 0.9, 0.9, windowMat, w / 2 + 0.03, h * 0.6, 0));
    g.add(box(0.05, 0.9, 0.9, windowMat, -w / 2 - 0.03, h * 0.6, 0));
    g.add(box(1, 1.8, 0.05, doorMat, 0, 0.9, d / 2 + 0.03));

    const house = { group: g, x: g.position.x, z: g.position.z, w, d, h, rh, half: halfSize, cx: x, cz: z, delivered: false };
    if (target) {
      const chH = CHIMNEY_TOP - h;
      g.add(box(1.4, chH, 1.4, icingMat, offX, h + chH / 2, offZ));
      g.add(box(1.5, 0.35, 1.5, candyMats[team], offX, CHIMNEY_TOP - 0.7, offZ));
      const trim = new THREE.Mesh(gingerTrim(w, h, d, halfSize, team), vcMat);
      trim.castShadow = true;
      g.add(trim);
      g.add(box(1.6, 0.2, 1.6, snowMat, offX, CHIMNEY_TOP - 0.05, offZ));
      house.hole = new THREE.Mesh(holeGeo, holeMat);
      house.hole.rotation.x = -Math.PI / 2;
      house.hole.position.set(offX, CHIMNEY_TOP + 0.06, offZ);
      g.add(house.hole);
      house.star = star;
      house.star.position.set(offX, CHIMNEY_TOP + 2.2, offZ);
      g.add(house.star);
    }
    this.scene.add(g);
    this.houses.push(house);
    return house;
  }

  spawnTree(x, z) {
    const t = new THREE.Mesh(treeGeo, vcMat);
    t.position.set(x, 0, z);
    t.scale.setScalar(rand(0.8, 1.5));
    t.rotation.y = rand(0, Math.PI * 2);
    t.castShadow = true;
    this.scene.add(t);
    this.props.push(t);
  }

  spawnRabbit(x, z) {
    const m = new THREE.Mesh(pick(rabbitGeos), vcMat);
    m.position.set(x, 0, z);
    m.castShadow = true;
    this.scene.add(m);
    let wait = rand(0, 2), hop = -1, dir = rand(0, Math.PI * 2);
    const from = new THREE.Vector3();
    this.critters.push({ obj: m, update(dt) {
      if (hop < 0) {
        wait -= dt;
        if (wait <= 0) { hop = 0; dir += rand(-1.2, 1.2); from.copy(m.position); m.rotation.y = -dir - Math.PI / 2; }
        return;
      }
      hop += dt * 2.5;
      const p = Math.min(hop, 1);
      m.position.x = from.x + Math.cos(dir) * 1.6 * p;
      m.position.z = from.z + Math.sin(dir) * 1.6 * p;
      m.position.y = Math.sin(Math.PI * p) * 0.7;
      if (hop >= 1) { m.position.y = 0; from.copy(m.position); hop = Math.random() < 0.6 ? 0 : -1; wait = rand(0.5, 2.5); }
    } });
  }

  spawnDeer(x, z) {
    const m = new THREE.Mesh(deerGeo, vcMat);
    m.position.set(x, 0, z);
    m.rotation.y = rand(0, Math.PI * 2);
    m.castShadow = true;
    this.scene.add(m);
    const phase = rand(0, 10);
    this.critters.push({ obj: m, update(dt, t) {
      // Graze, then wander a few steps.
      const s = Math.sin(t * 0.4 + phase);
      if (s > 0.6) {
        m.translateZ(-dt * 1.2);
        m.rotation.y += dt * 0.3;
      }
      m.rotation.x = s < -0.2 ? 0.2 : 0; // lean down while grazing
    } });
  }

  spawnPerson(z) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(pick(personGeos), vcMat));
    const legs = [-0.18, 0.18].map((lx) => {
      const l = new THREE.Mesh(legGeo, legMat);
      l.position.set(lx, 0.9, 0);
      g.add(l);
      return l;
    });
    g.children.forEach((c) => { c.castShadow = true; });
    g.scale.setScalar(1.3);
    g.position.set(rand(-18, 18), 0, z + rand(-2, 2));
    let dir = Math.random() < 0.5 ? -1 : 1;
    const speed = rand(1.2, 2.2), phase = rand(0, 10);
    g.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.scene.add(g);
    this.critters.push({ obj: g, update(dt, t) {
      g.position.x += dir * speed * dt;
      if (Math.abs(g.position.x) > 19) { dir = -Math.sign(g.position.x); g.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
      const swing = Math.sin(t * speed * 5 + phase) * 0.6;
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
      g.children[0].position.y = Math.abs(Math.sin(t * speed * 5 + phase)) * 0.06;
    } });
  }

  // One path: a random walk across lanes, so the next chimney is always reachable in time.
  stepSinglePath() {
    const p = this.pilots[0];
    if (this.rowIndex === 0) return;
    const maxJump = this.rowIndex < 25 ? 2 : 1;
    const opts = [];
    for (let d = -maxJump; d <= maxJump; d++) if (p.lane + d >= 0 && p.lane + d < LANES.length) opts.push(p.lane + d);
    p.lane = opts[Math.floor(this.rng() * opts.length)];
  }

  // Co-op: two paths that keep weaving through each other. Every few rows the paths are
  // sent to opposite sides, so they (and the two sleighs) must cross. Never the same lane at once.
  stepCoopPaths() {
    const [a, b] = this.pilots;
    const rng = this.rng;
    if (this.rowIndex === 0) return;
    if (--this.weave <= 0) {
      this.weave = 4 + Math.floor(rng() * 4);
      const lo = Math.floor(rng() * 2), hi = 3 + Math.floor(rng() * 2);
      [a.dest, b.dest] = a.dest < b.dest ? [hi, lo] : [lo, hi];
    }
    let na = a.lane + Math.sign(a.dest - a.lane), nb = b.lane + Math.sign(b.dest - b.lane);
    if (na === nb) {
      if (na === b.lane) nb = a.lane;        // a steps onto b's lane: swap places
      else if (nb === a.lane) na = b.lane;
      else if (rng() < 0.5) na = a.lane;     // both want the lane between them: one waits a row
      else nb = b.lane;
    }
    a.lane = na; b.lane = nb;
  }

  // Santa's Helper: the sleigh's ideal side-to-side position. It sits exactly over each chimney while passing
  // it and glides smoothly to the next one in between, so it works at any speed.
  perfectX() {
    const aimZ = this.aimZ, list = this.targets;
    const i = list.findIndex((t) => t.z < aimZ);
    if (i < 0) return list.length ? list[list.length - 1].x : 0;
    if (i === 0) return list[0].x;
    const prev = list[i - 1], next = list[i];
    const u = THREE.MathUtils.clamp(((prev.z - aimZ) / (prev.z - next.z) - 0.2) / 0.6, 0, 1);
    return prev.x + (next.x - prev.x) * u * u * (3 - 2 * u);
  }

  // Santa's Helper: who throws next. The first three rounds go 1, 2, 3, …; after that more and more
  // throws go to a random elf instead (12% more per round), until the order is completely mixed up.
  nextHelper() {
    const n = this.helperCount, i = this.turn++;
    const chaos = Math.min(1, Math.max(0, Math.floor(i / n) - 2) * 0.12);
    return n > 1 && Math.random() < chaos ? Math.floor(Math.random() * n) : i % n;
  }
  // The next few throws: { helpers: [elf, elf, …], armed: has the first one pressed their key yet }
  turnQueue(count) {
    const next = this.targets.filter((t) => !t.crossed).slice(0, count);
    return { helpers: next.map((t) => t.helper), armed: !!next[0]?.armed };
  }

  spawnRow() {
    const z = this.nextRowZ;
    const coop = this.pilots.length === 2;
    if (coop) this.stepCoopPaths(); else this.stepSinglePath();

    this.pilots.forEach((p, i) => {
      const helper = this.rules.turns ? this.nextHelper() : -1; // whose throw this house is (Santa's Helper)
      const star = helper >= 0 ? numberBadge(helper, 2.4) : new THREE.Mesh(starGeo, coop ? teamStarMats[p.color] : goldStarMat);
      const house = this.spawnHouse(LANES[p.lane], z, p.color, star);
      this.targets.push({ z, x: house.cx, house, owner: this.rules.free ? -1 : i, crossed: false, done: false, helper, armed: false });
    });
    // Filler houses (no chimney) in the other lanes
    const used = this.pilots.map((p) => p.lane);
    const free = LANES.map((_, i) => i).filter((i) => !used.includes(i)).sort(() => Math.random() - 0.5);
    const fillers = coop ? 1 : Math.random() < 0.5 ? 1 : 2;
    for (let i = 0; i < fillers; i++) this.spawnHouse(LANES[free[i]] + rand(-0.4, 0.4), z + rand(-1.5, 1.5), -1);

    // Forest edges and life, scaled by the current detail level
    const L = this.detail;
    for (let i = 0; i < L.trees; i++) this.spawnTree(pick([-1, 1]) * rand(21, 60), z + rand(-8, 8));
    for (let i = 0; i < L.rabbits; i++) this.spawnRabbit(pick([-1, 1]) * rand(21, 45), z + rand(-8, 8));
    for (let i = 0; i < L.deer; i++) if (Math.random() < 0.5) this.spawnDeer(pick([-1, 1]) * rand(24, 50), z + rand(-8, 8));
    for (let i = 0; i < L.people; i++) this.spawnPerson(z + ROW_SPACING / 2);

    this.rowIndex++;
    this.nextRowZ -= ROW_SPACING;
  }

  // ---------- Presents & sparkles ----------
  // x: where the present leaves the sleigh (Santa's Helper passes the chimney's own x: Santa never misses).
  dropPresent(pilot, target, x = pilot.mesh.position.x) {
    const free = !target;
    const g = new THREE.Group();
    g.add(box(0.9, 0.9, 0.9, pick(presentMats)));
    g.add(box(0.92, 0.92, 0.15, ribbonMat));
    g.add(box(0.15, 0.92, 0.92, ribbonMat));
    const vel = new THREE.Vector3(0, 0, -this.s.speed);
    if (free) {
      const chute = new THREE.Mesh(chuteGeo, chuteMat);
      chute.position.y = 1.3;
      g.add(chute);
      g.position.set(pilot.mesh.position.x, DROP_Y, this.z);
    } else {
      // Start exactly where it needs to be to arrive at the row's depth.
      g.position.set(x, DROP_Y, target.z + this.s.speed * this.fallTime);
      // Inside the drop zone the present curves into the chimney, so a near miss still looks right.
      const dx = target.x - g.position.x;
      if (Math.abs(dx) < this.hitRadius) vel.x = dx / this.fallTime;
    }
    this.scene.add(g);
    const spin = free ? new THREE.Vector3(0, rand(-2, 2), 0) : new THREE.Vector3(rand(-3, 3), rand(-3, 3), rand(-3, 3));
    const present = { mesh: g, target, pilot, free, vel, spin, landed: false, life: 0, start: g.position.clone() };
    this.presents.push(present);
    if (free) { this.activeGift = present; this.lastDrop = this.now; }
    sfx.drop();
  }

  // style: 'fountain' (default) sprays upwards, 'firework' explodes in all directions, 'trail' drifts gently.
  burst(pos, color, n, style = 'fountain') {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, fog: style !== 'firework' });
    const group = { material, items: [], life: 1 };
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(sparkGeo, material);
      m.position.copy(pos);
      let vel;
      if (style === 'firework') { vel = new THREE.Vector3().randomDirection().multiplyScalar(rand(7, 13)); m.scale.setScalar(4.5); }
      else if (style === 'trail') vel = new THREE.Vector3(rand(-1.5, 1.5), rand(1, 4), rand(-1, 3));
      else vel = new THREE.Vector3(rand(-4, 4), rand(4, 10), rand(-4, 4));
      this.scene.add(m);
      group.items.push({ mesh: m, vel });
    }
    this.sparks.push(group);
  }

  popup(text, color) { this.hooks.popup?.(text, color); }

  miss(pilot, target, text) {
    if (this.s.phase !== 'playing' || target?.done) return;
    if (target) target.done = true;
    const s = this.s;
    s.missed++;
    s.combo = 1;
    s.streak = 0;
    pilot.missing = true; // the clock runs until this sleigh's next hit
    this.popup(text, '#ff8a8a');
    sfx.miss();
  }

  deliver(present, target) {
    const h = target.house, s = this.s;
    h.delivered = true;
    target.done = true;
    h.hole.material = litHoleMat;
    h.group.remove(h.star);
    if (this.now - this.lastBurst > 0.06) { // at extreme speed, not every delivery gets its own sparkles
      this.lastBurst = this.now;
      this.burst(new THREE.Vector3(h.cx, CHIMNEY_TOP + 0.5, h.cz), 0xffe27a, 30);
    }
    if (s.phase !== 'playing') return;
    const pts = 100 * s.combo;
    s.score += pts;
    s.delivered++;
    present.pilot.missing = false; // a hit freezes the clock
    s.streak++;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    if (s.streak % this.rules.bonusEvery === 0) {
      s.time += STREAK_BONUS_TIME;
      const level = s.streak / this.rules.bonusEvery;
      this.popup(`${s.streak} in a row! +${STREAK_BONUS_TIME}s · ${LEVEL_NAMES[Math.min(level, LEVEL_NAMES.length - 1)]}`, '#7fffb0');
      this.pilots.forEach((p) => { p.roll = 1; }); // every new level is celebrated with a barrel roll
    } else {
      this.popup(s.combo > 1 ? `+${pts}  x${s.combo}!` : `+${pts}`);
    }
    s.combo = Math.min(s.combo + 1, MAX_COMBO);
    sfx.deliver();
  }

  roofHeightAt(h, x, z) {
    const dx = Math.abs(x - h.x), dz = Math.abs(z - h.z);
    if (dx > h.half || dz > h.half) return 0;
    return h.h + h.rh * (1 - Math.max(dx, dz) / h.half);
  }

  nextTarget(i) { return this.targets.find((t) => !t.crossed && (t.owner === i || t.owner < 0)); }
  openChimneyNear(x, z) { return this.targets.find((t) => !t.house.delivered && Math.hypot(x - t.x, z - t.z) < this.hitRadius); }
  // Where a falling present will be (depth) when it reaches chimney height, if nobody steers it.
  landingZ(p) {
    const G = this.rules.gravity, vy = p.vel.y, y = p.mesh.position.y;
    return p.mesh.position.z + p.vel.z * ((vy + Math.sqrt(vy * vy + 2 * G * Math.max(y - CHIMNEY_TOP, 0))) / G);
  }

  updateDrops(inputs) {
    const s = this.s, playing = s.phase === 'playing';
    if (this.rules.free) {
      const p = this.pilots[0];
      if (playing && inputs[0].dropNow && this.now - this.lastDrop >= DROP_COOLDOWN) this.dropPresent(p, null);
      // A house counts as missed once every gift dropped before passing it has landed.
      for (const tg of this.targets) {
        if (tg.crossed || this.z > tg.z - s.speed * this.fallTime - 3) continue;
        tg.crossed = true;
        if (!tg.done) this.miss(p, tg, 'Missed a house!');
      }
      return;
    }
    if (this.rules.turns) {
      // Santa's Helper: the elf whose turn it is must press their key before the sleigh reaches the house.
      const p = this.pilots[0];
      if (this.demo) { // the perfect elves press their key half a house before it's needed
        const cur = this.nextTarget(0);
        if (cur && !cur.armed && this.dropIn < (0.5 * ROW_SPACING) / this.s.speed) cur.armed = true;
      }
      for (const k of (playing && !this.demo && inputs[0].digits) || []) {
        if (k >= this.helperCount) continue;
        const cur = this.nextTarget(0);
        if (cur && cur.helper === k) { if (!cur.armed) { cur.armed = true; sfx.ready(); } }
        else this.miss(p, null, `Not your turn, helper ${helperKey(k)}!`);
      }
      for (const tg of this.targets) {
        if (tg.crossed || this.aimZ > tg.z) continue;
        tg.crossed = true;
        if (!playing) continue;
        if (tg.armed || this.demo) this.dropPresent(p, tg, tg.x);
        else this.miss(p, tg, `Helper ${helperKey(tg.helper)} missed the throw!`);
      }
      return;
    }
    // The depth a present dropped right now would reach at chimney height.
    const aimZ = this.aimZ;
    for (const tg of this.targets) {
      if (tg.crossed || aimZ > tg.z) continue;
      tg.crossed = true;
      if (!playing) continue;
      const p = this.pilots[tg.owner];
      if (inputs[tg.owner].drop) this.dropPresent(p, tg);
      else this.miss(p, tg, 'Missed a house!');
    }
  }

  updatePresents(dt, inputs) {
    const s = this.s;
    for (const p of this.presents) {
      p.life += dt;
      if (p.landed) { if (p.life > 2) p.dead = true; continue; }
      const pos = p.mesh.position, prevY = pos.y;
      if (p.free) {
        p.vel.y -= this.rules.gravity * dt;
        pos.addScaledVector(p.vel, dt);
      } else {
        // Computed exactly from the time since the drop (no step-by-step error), so hits stay exact even at huge speeds.
        const t = p.life;
        pos.set(p.start.x + p.vel.x * t, DROP_Y - 0.5 * this.rules.gravity * t * t, p.start.z + p.vel.z * t);
      }
      if (p === this.activeGift && s.phase === 'playing') {
        pos.x += (inputs[0].gx || 0) * GIFT_STEER * dt;
        pos.z -= (inputs[0].gz || 0) * GIFT_STEER * dt;
      }
      // Streak reward in co-pilot: a gift that is inside the (bigger) drop zone drifts towards the chimney.
      if (p.free && this.level > 0 && pos.y < DROP_Y - 2) {
        const lz = this.landingZ(p), tg = this.openChimneyNear(pos.x, lz);
        if (tg) {
          pos.x += THREE.MathUtils.clamp(tg.x - pos.x, -3 * dt, 3 * dt);
          pos.z += THREE.MathUtils.clamp(tg.z - lz, -3 * dt, 3 * dt);
        }
      }
      p.mesh.rotation.x += p.spin.x * dt; p.mesh.rotation.y += p.spin.y * dt; p.mesh.rotation.z += p.spin.z * dt;

      if (prevY >= CHIMNEY_TOP && pos.y < CHIMNEY_TOP) {
        const tg = p.free ? this.openChimneyNear(pos.x, pos.z) : p.target;
        // Where it crossed chimney height (for normal presents: exactly, not where it is this frame).
        const hx = p.free ? pos.x : p.start.x + p.vel.x * this.fallTime, hz = p.free ? pos.z : p.start.z + p.vel.z * this.fallTime;
        if (tg && !tg.house.delivered && Math.hypot(hx - tg.x, hz - tg.z) < this.hitRadius) {
          p.dead = true;
          this.deliver(p, tg);
          continue;
        }
      }

      let floor = 0.45;
      for (const h of this.houses) if (Math.abs(h.z - pos.z) < 6) floor = Math.max(floor, this.roofHeightAt(h, pos.x, pos.z) + 0.45);
      if (pos.y <= floor) {
        pos.y = floor;
        p.landed = true;
        p.life = 0;
        if (s.phase === 'playing') {
          s.time = Math.max(0, s.time - MISS_PENALTY);
          this.miss(p.pilot, p.target, `Missed! −${MISS_PENALTY}s`);
        }
        this.burst(pos.clone(), 0xffffff, 10);
      }
    }
    if (this.activeGift && (this.activeGift.dead || this.activeGift.landed)) { this.activeGift = null; this.pipTimer = 0.7; }
    this.presents = this.presents.filter((p) => (p.dead ? (this.scene.remove(p.mesh), false) : true));
  }

  updateSparks(dt) {
    for (const s of this.sparks) {
      s.life -= dt * 1.2;
      s.material.opacity = Math.max(s.life, 0);
      for (const i of s.items) { i.vel.y -= 15 * dt; i.mesh.position.addScaledVector(i.vel, dt); }
    }
    this.sparks = this.sparks.filter((s) => (s.life <= 0 ? (s.items.forEach((i) => this.scene.remove(i.mesh)), s.material.dispose(), false) : true));
  }

  updateTown(dt, t) {
    const z = this.z, scene = this.scene;
    while (this.nextRowZ > z - 230) this.spawnRow();
    const behind = z + 45;
    this.targets = this.targets.filter((r) => r.z < behind);
    this.houses = this.houses.filter((h) => (h.z > behind ? (scene.remove(h.group), false) : true));
    this.props = this.props.filter((p) => (p.position.z > behind ? (scene.remove(p), false) : true));
    this.critters = this.critters.filter((c) => (c.obj.position.z > behind ? (scene.remove(c.obj), false) : true));
    for (const c of this.critters) if (c.obj.position.z > z - 160) c.update(dt, t); // only animate what's near
    for (const h of this.houses) {
      if (h.star && !h.delivered) {
        h.star.rotation.y = t * 2;
        h.star.position.y = CHIMNEY_TOP + 2.2 + Math.sin(t * 3 + h.cz) * 0.25;
      }
    }
  }

  // Aim rings: where a present would cross chimney height. Green = on target.
  updateRings() {
    const s = this.s, playing = s.phase === 'playing';
    this.pilots.forEach((p, i) => {
      const x = p.mesh.position.x;
      let z, onTarget;
      if (this.rules.free) {
        z = this.aimZ;
        onTarget = !!this.openChimneyNear(x, z);
      } else {
        const next = this.nextTarget(i);
        if (!next) { p.ring.visible = false; return; }
        z = next.z;
        onTarget = Math.abs(x - next.x) < this.hitRadius;
      }
      p.ring.visible = playing;
      p.ring.scale.setScalar(this.hitRadius / HIT_RADIUS); // the ring shows the real size of the drop zone
      p.ring.position.set(x, CHIMNEY_TOP + 0.15, z);
      if (this.rules.turns) { // the ring shows whose throw it is; it turns green once they have pressed their key
        const next = this.nextTarget(i);
        p.ring.material.color.set(next.armed ? 0x4dff88 : HELPER_COLORS[next.helper]);
      } else p.ring.material.color.set(onTarget ? 0x4dff88 : this.pilots.length === 2 ? TEAM[p.color].star : 0xffffff);
    });

    // Co-pilot: mark where the steerable gift will land and park the gift cam above that spot.
    const g = this.activeGift;
    this.giftRing.visible = !!g;
    if (g) {
      const pos = g.mesh.position, lz = this.landingZ(g);
      this.giftRing.position.set(pos.x, CHIMNEY_TOP + 0.2, lz);
      this.giftRing.scale.setScalar(this.hitRadius / HIT_RADIUS);
      this.giftRing.material.color.set(this.openChimneyNear(pos.x, lz) ? 0x4dff88 : 0xffd84d);
      this.pipCamera.position.set(pos.x, CHIMNEY_TOP + 24, lz);
      this.pipCamera.lookAt(pos.x, 0, lz);
    }
  }

  // Santa's Helper: the elf who throws next stands beside Santa holding the present; the others form a pyramid.
  updateElves(dt, beat) {
    const cur = this.nextTarget(0), thrower = cur ? cur.helper : -1;
    const slots = pyramidSlots(this.elves.length - (thrower >= 0 ? 1 : 0));
    const ease = Math.min(dt * 9, 1), bounce = Math.abs(Math.sin(beat * Math.PI));
    let slot = 0;
    this.elves.forEach((e, k) => {
      const m = e.mesh, throwing = k === thrower;
      _v.copy(throwing ? THROWER_SPOT : slots[slot++]);
      if (throwing) _v.y += bounce * (cur.armed ? 0.5 : 0.2);
      m.position.lerp(_v, ease);
      m.scale.setScalar(m.scale.x + ((throwing ? 1.25 : 0.8) - m.scale.x) * ease);
      m.rotation.z = throwing ? 0 : Math.sin(beat * Math.PI + k) * 0.07; // the pyramid wobbles in time
      m.rotation.y = throwing && cur.armed ? m.rotation.y + dt * 12 : 0;    // a happy spin once the key is pressed
      if (throwing) {
        this.heldPresent.position.set(m.position.x, m.position.y + 2.65, m.position.z);
        this.heldPresent.rotation.y += dt * 2;
        this.heldPresent.scale.setScalar(cur.armed ? 1.3 : 1);
        this.turnBadge.material = numberMat(k);
        this.turnBadge.position.set(m.position.x, m.position.y + 4.0, m.position.z);
      }
    });
  }

  // Extra effects from streak level 3 up: sparkle trail, rainbow trail, fireworks (more of them at higher levels).
  updateParty(dt, level) {
    if (level < 3) return;
    const z = this.z;
    if ((this.trailTimer -= dt) <= 0) {
      this.trailTimer = 0.07;
      for (const p of this.pilots) {
        const pos = p.mesh.position;
        const color = level >= 4 ? _color.setHSL((this.now * 0.9) % 1, 1, 0.6).getHex() : 0xffe27a;
        this.burst(_v.set(pos.x + rand(-0.8, 0.8), pos.y + 0.4, pos.z + 2.4), color, 2, 'trail');
      }
    }
    if (level >= 5 && (this.fireworkTimer -= dt) <= 0) {
      this.fireworkTimer = Math.max(0.35, 1.5 - (level - 5) * 0.3);
      const color = _color.setHSL(Math.random(), 1, 0.6).getHex();
      this.burst(_v.set(rand(-40, 40), rand(15, 30), z - rand(60, 120)), color, 48, 'firework');
    }
  }

  // inputs: one entry per sleigh — { steer: -1..1, drop: bool } or, for co-pilot,
  // { steer, dropNow: bool, gx: -1..1, gz: -1..1 }. Ignored unless playing.
  update(dt, t, inputs) {
    const s = this.s, playing = s.phase === 'playing';
    this.now = t;
    this.pipTimer -= dt;
    // Streak level: every full streak adds one. It widens the drop zone and switches on the party effects.
    const level = this.level = playing ? Math.floor(s.streak / this.rules.bonusEvery) : 0;
    this.hitRadius = HIT_RADIUS + Math.min(level, MAX_RADIUS_LEVELS) * RADIUS_PER_LEVEL;
    const beat = this.beat;

    // Speed grows with every present delivered.
    const targetSpeed = playing ? this.rules.speedFor(s.delivered) : 10;
    s.speed += (targetSpeed - s.speed) * Math.min(dt * 1.5, 1);
    this.z -= s.speed * dt;

    // Steering speed scales with forward speed so the path stays reachable.
    const maxVx = 6 + 0.9 * s.speed;
    const [a, b] = this.pilots;
    const gap = b ? Math.abs(a.mesh.position.x - b.mesh.position.x) : 99;
    this.pilots.forEach((p, i) => {
      let steer;
      if (playing && this.rules.auto) steer = null; // Santa flies the perfect path (below)
      else if (playing) steer = inputs[i].steer;
      else {
        const next = this.nextTarget(i);
        steer = next ? THREE.MathUtils.clamp((next.x - p.mesh.position.x) * 0.4, -1, 1) : 0; // autopilot
      }
      const m = p.mesh;
      if (steer === null) {
        const x = this.perfectX(), moved = (x - m.position.x) / Math.max(dt, 1e-3);
        p.vx = THREE.MathUtils.clamp(moved, -30, 30); // only used for the tilt
        m.position.x = x;
      } else {
        p.vx += (steer * maxVx - p.vx) * Math.min(dt * 10, 1);
        m.position.x = THREE.MathUtils.clamp(m.position.x + p.vx * dt, -X_LIMIT, X_LIMIT);
      }
      // Two sleighs crossing paths: the first one hops over the second.
      p.lift += ((i === 0 && gap < 4.5 ? 2.6 : 0) - p.lift) * Math.min(dt * 8, 1);
      m.position.y = SLEIGH_Y + Math.sin(t * 2 + i * 1.7) * 0.25 + p.lift;
      m.position.z = this.z;
      p.roll = Math.max(0, p.roll - dt * 1.3);
      m.rotation.z = -p.vx * 0.02 + (1 - (1 - p.roll) ** 2) * Math.PI * 2; // barrel roll eases out
      m.rotation.y = -p.vx * 0.01;

      // Party moves, in time with the music. "groove" fades them in and out.
      p.groove += ((level >= 1 ? 1 : 0) - p.groove) * Math.min(dt * 4, 1);
      const swing = Math.sin(beat * Math.PI), bounce = Math.abs(swing), big = Math.min(level, 3) / 3;
      const santa = m.userData.santa, g = p.groove;
      santa.position.y = 1.0 + bounce * 0.35 * g;
      santa.rotation.z = swing * 0.3 * g;
      santa.rotation.y = Math.sin(beat * Math.PI * 0.5) * (0.5 + big * 0.7) * g;
      santa.userData.arms.forEach((arm, k) => { arm.rotation.z = (k ? 1 : -1) * (0.25 + (0.6 + 1.6 * bounce) * g); });
      const party = level >= 2 ? g : 0; // from level 2 the reindeer leap and twist, front and back pair in turn
      for (const d of m.userData.deer) {
        const hop = Math.abs(Math.sin((beat + d.userData.row) * Math.PI * 0.5));
        d.position.y = Math.sin(t * (4 + s.speed * 0.3) + d.userData.phase) * 0.15 + hop * 1.3 * party;
        d.rotation.z = Math.sin((beat + d.userData.row) * Math.PI) * 0.55 * party * Math.sign(d.position.x);
        d.rotation.x = -hop * 0.35 * party;
      }
    });
    this.updateParty(dt, level);
    if (this.helperCount) this.updateElves(dt, beat);

    this.updateTown(dt, t);
    this.updateDrops(inputs);
    this.updatePresents(dt, inputs);
    this.updateSparks(dt);
    this.updateRings();

    if (playing && this.ticking) {
      s.time -= dt;
      if (s.time <= 0) { s.time = 0; s.phase = 'over'; this.hooks.over?.(); }
    }

    // Ambient: snow, sky, lights
    const cx = this.pilots.reduce((sum, p) => sum + p.mesh.position.x, 0) / this.pilots.length;
    const z = this.z, snowPos = this.snowPos;
    for (let i = 0; i < this.snowCount; i++) {
      const k = i * 3;
      snowPos[k + 1] -= dt * (2 + (i % 5));
      snowPos[k] += Math.sin(t + i) * dt * 0.5;
      if (snowPos[k + 1] < 0) snowPos[k + 1] += 40;
    }
    this.snowGeo.attributes.position.needsUpdate = true;
    this.snow.position.set(cx, 0, z);
    this.ground.position.set(cx, 0, z - 150);
    this.stars.position.set(cx, 0, z);
    this.moonDisc.position.set(cx - 150, 70, z - 380);
    // Northern lights start very slow (10%) and speed up steeply as the game speeds up.
    // Their colours move round the colour wheel with every streak level; the stars pick up a tint too.
    this.aurora.update(dt, Math.min(20, 0.1 * (s.speed / BASE_SPEED) ** 2), cx, z, level * 0.19);
    this.stars.material.color.lerp(_color.setHSL((0.36 + level * 0.19) % 1, level ? 0.7 : 0, level ? 0.8 : 1), Math.min(dt * 2, 1));
    this.snow.material.color.lerp(_color.set(level >= 6 ? 0xffd84d : 0xffffff), Math.min(dt * 2, 1));
    this.moon.position.set(cx - 30, 60, z - 10);
    this.moon.target.position.set(cx, 0, z - 20);

    // Chase camera (a little higher and further back when two sleighs share the screen)
    // …and a little closer in Santa's Helper, so the elves are easy to see.
    const wide = this.pilots.length === 2 ? 1 : this.helperCount ? -0.8 : 0;
    // Sideways and up/down it follows smoothly; forwards it stays locked to the sleigh, or at high speed it would fall far behind.
    this.camera.position.lerp(_v.set(cx * 0.7, SLEIGH_Y + 13 + wide * 3, this.camera.position.z), Math.min(dt * 4, 1));
    this.camera.position.z = z + 17 + wide * 4;
    this.camera.lookAt(cx * 0.85, CHIMNEY_TOP - 1, z - 26);
  }
}
