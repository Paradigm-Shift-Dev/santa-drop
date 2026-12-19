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
const PRESENT_COLORS = [0xe63946, 0x2a9d8f, 0xf4a261, 0x6a4c93, 0x3a86ff, 0xffbe0b];

// Speed grows with every delivery: quickly over the first 100, then more gently (up to a limit).
const soloSpeed = (d) => Math.min(BASE_SPEED + 0.26 * Math.min(d, 100) + 0.08 * Math.max(0, d - 100), SPEED_LIMIT);

// Rule sets. "free" = gifts are dropped by hand and can land in any chimney (co-pilot).
const RULES = {
  solo: { gravity: 24, bonusEvery: 10, speedFor: soloSpeed },
  coop: { gravity: 24, bonusEvery: 20, speedFor: (d) => soloSpeed(d / 2) },
  copilot: { gravity: 9, bonusEvery: 10, free: true, speedFor: (d) => Math.min(BASE_SPEED + 0.12 * d, 24) },
};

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

  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  add(new THREE.CylinderGeometry(0.55, 0.7, 1.3, 16), red, 0, 1.6, 0.6);
  g.add(box(1.25, 0.18, 1.25, mat(0x222222), 0, 1.35, 0.6));
  add(new THREE.SphereGeometry(0.42, 16, 12), mat(0xf2c7a5), 0, 2.55, 0.6);
  add(new THREE.SphereGeometry(0.38, 16, 12), white, 0, 2.38, 0.35).scale.set(1, 1.1, 0.7);
  add(new THREE.ConeGeometry(0.42, 0.9, 16), red, 0, 3.1, 0.65).rotation.x = 0.35;
  add(new THREE.SphereGeometry(0.14, 10, 8), white, 0, 3.5, 0.85);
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
      g.add(d);
    }
  }
  g.add(box(0.05, 0.05, 6.5, gold, -0.8, 0.9, -4));
  g.add(box(0.05, 0.05, 6.5, gold, 0.8, 0.9, -4));
  return g;
}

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

    this.targets = [];   // chimneys to deliver to: { z, x, house, owner, crossed, done }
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
  reset({ kind = 'solo', colors = [0], seed = 0, playing = false } = {}) {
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

    [...this.sleighMeshes, ...this.aimRings, this.giftRing].forEach((m) => { m.visible = false; });
    const two = colors.length === 2;
    this.pilots = colors.map((color, i) => {
      const mesh = this.sleighMeshes[color];
      const lane = two ? (i ? 3 : 1) : 2;
      mesh.visible = true;
      mesh.position.set(LANES[lane], SLEIGH_Y, 0);
      mesh.rotation.set(0, 0, 0);
      return { mesh, color, ring: this.aimRings[color], vx: 0, missing: false, lane, dest: lane, lift: 0 };
    });

    Object.assign(this.s, {
      phase: playing ? 'playing' : 'idle', score: 0, delivered: 0, missed: 0, combo: 1, streak: 0, bestStreak: 0,
      time: START_TIME, speed: playing ? BASE_SPEED : 10,
    });
  }

  get ticking() { return this.pilots.some((p) => p.missing); }
  get pipActive() { return this.s.phase === 'playing' && (!!this.activeGift || this.pipTimer > 0); }

  // ---------- Town ----------
  spawnHouse(x, z, team, starMat) {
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
      house.star = new THREE.Mesh(starGeo, starMat);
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

  spawnRow() {
    const z = this.nextRowZ;
    const coop = this.pilots.length === 2;
    if (coop) this.stepCoopPaths(); else this.stepSinglePath();

    this.pilots.forEach((p, i) => {
      const house = this.spawnHouse(LANES[p.lane], z, p.color, coop ? teamStarMats[p.color] : goldStarMat);
      this.targets.push({ z, x: house.cx, house, owner: this.rules.free ? -1 : i, crossed: false, done: false });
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
  dropPresent(pilot, target) {
    const free = !target;
    const g = new THREE.Group();
    g.add(box(0.9, 0.9, 0.9, pick(presentMats)));
    g.add(box(0.92, 0.92, 0.15, ribbonMat));
    g.add(box(0.15, 0.92, 0.92, ribbonMat));
    if (free) {
      const chute = new THREE.Mesh(chuteGeo, chuteMat);
      chute.position.y = 1.3;
      g.add(chute);
      g.position.set(pilot.mesh.position.x, DROP_Y, this.z);
    } else {
      // Start exactly where it needs to be to arrive at the row's depth.
      g.position.set(pilot.mesh.position.x, DROP_Y, target.z + this.s.speed * this.fallTime);
    }
    this.scene.add(g);
    const spin = free ? new THREE.Vector3(0, rand(-2, 2), 0) : new THREE.Vector3(rand(-3, 3), rand(-3, 3), rand(-3, 3));
    const present = { mesh: g, target, pilot, free, vel: new THREE.Vector3(0, 0, -this.s.speed), spin, landed: false, life: 0 };
    this.presents.push(present);
    if (free) { this.activeGift = present; this.lastDrop = this.now; }
    sfx.drop();
  }

  burst(pos, color, n) {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true });
    const group = { material, items: [], life: 1 };
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(sparkGeo, material);
      m.position.copy(pos);
      this.scene.add(m);
      group.items.push({ mesh: m, vel: new THREE.Vector3(rand(-4, 4), rand(4, 10), rand(-4, 4)) });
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
    this.burst(new THREE.Vector3(h.cx, CHIMNEY_TOP + 0.5, h.cz), 0xffe27a, 30);
    if (s.phase !== 'playing') return;
    const pts = 100 * s.combo;
    s.score += pts;
    s.delivered++;
    present.pilot.missing = false; // a hit freezes the clock
    s.streak++;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    if (s.streak % this.rules.bonusEvery === 0) {
      s.time += STREAK_BONUS_TIME;
      this.popup(`${s.streak} in a row! +${STREAK_BONUS_TIME}s`, '#7fffb0');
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
  openChimneyNear(x, z) { return this.targets.find((t) => !t.house.delivered && Math.hypot(x - t.x, z - t.z) < HIT_RADIUS); }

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
    // The depth a present dropped right now would reach at chimney height.
    const aimZ = this.z - s.speed * this.fallTime;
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
      p.vel.y -= this.rules.gravity * dt;
      pos.addScaledVector(p.vel, dt);
      if (p === this.activeGift && s.phase === 'playing') {
        pos.x += (inputs[0].gx || 0) * GIFT_STEER * dt;
        pos.z -= (inputs[0].gz || 0) * GIFT_STEER * dt;
      }
      p.mesh.rotation.x += p.spin.x * dt; p.mesh.rotation.y += p.spin.y * dt; p.mesh.rotation.z += p.spin.z * dt;

      if (prevY >= CHIMNEY_TOP && pos.y < CHIMNEY_TOP) {
        const tg = p.free ? this.openChimneyNear(pos.x, pos.z) : p.target;
        if (tg && !tg.house.delivered && Math.hypot(pos.x - tg.x, pos.z - tg.z) < HIT_RADIUS) {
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
        z = this.z - s.speed * this.fallTime;
        onTarget = !!this.openChimneyNear(x, z);
      } else {
        const next = this.nextTarget(i);
        if (!next) { p.ring.visible = false; return; }
        z = next.z;
        onTarget = Math.abs(x - next.x) < HIT_RADIUS;
      }
      p.ring.visible = playing;
      p.ring.position.set(x, CHIMNEY_TOP + 0.15, z);
      p.ring.material.color.set(onTarget ? 0x4dff88 : this.pilots.length === 2 ? TEAM[p.color].star : 0xffffff);
    });

    // Co-pilot: mark where the steerable gift will land and park the gift cam above that spot.
    const g = this.activeGift;
    this.giftRing.visible = !!g;
    if (g) {
      const pos = g.mesh.position, G = this.rules.gravity, vy = g.vel.y;
      const tRem = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(pos.y - CHIMNEY_TOP, 0))) / G;
      const lz = pos.z + g.vel.z * tRem;
      this.giftRing.position.set(pos.x, CHIMNEY_TOP + 0.2, lz);
      this.giftRing.material.color.set(this.openChimneyNear(pos.x, lz) ? 0x4dff88 : 0xffd84d);
      this.pipCamera.position.set(pos.x, CHIMNEY_TOP + 24, lz);
      this.pipCamera.lookAt(pos.x, 0, lz);
    }
  }

  // inputs: one entry per sleigh — { steer: -1..1, drop: bool } or, for co-pilot,
  // { steer, dropNow: bool, gx: -1..1, gz: -1..1 }. Ignored unless playing.
  update(dt, t, inputs) {
    const s = this.s, playing = s.phase === 'playing';
    this.now = t;
    this.pipTimer -= dt;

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
      if (playing) steer = inputs[i].steer;
      else {
        const next = this.nextTarget(i);
        steer = next ? THREE.MathUtils.clamp((next.x - p.mesh.position.x) * 0.4, -1, 1) : 0; // autopilot
      }
      p.vx += (steer * maxVx - p.vx) * Math.min(dt * 10, 1);
      // Two sleighs crossing paths: the first one hops over the second.
      p.lift += ((i === 0 && gap < 4.5 ? 2.6 : 0) - p.lift) * Math.min(dt * 8, 1);
      const m = p.mesh;
      m.position.x = THREE.MathUtils.clamp(m.position.x + p.vx * dt, -X_LIMIT, X_LIMIT);
      m.position.y = SLEIGH_Y + Math.sin(t * 2 + i * 1.7) * 0.25 + p.lift;
      m.position.z = this.z;
      m.rotation.z = -p.vx * 0.02;
      m.rotation.y = -p.vx * 0.01;
      m.children.forEach((c) => { if (c.userData.phase !== undefined) c.position.y = Math.sin(t * (4 + s.speed * 0.3) + c.userData.phase) * 0.15; });
    });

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
    this.aurora.update(dt, 0.1 * (s.speed / BASE_SPEED) ** 2, cx, z);
    this.moon.position.set(cx - 30, 60, z - 10);
    this.moon.target.position.set(cx, 0, z - 20);

    // Chase camera (a little higher and further back when two sleighs share the screen)
    const wide = this.pilots.length === 2 ? 1 : 0;
    this.camera.position.lerp(new THREE.Vector3(cx * 0.7, SLEIGH_Y + 13 + wide * 3, z + 17 + wide * 4), Math.min(dt * 4, 1));
    this.camera.lookAt(cx * 0.85, CHIMNEY_TOP - 1, z - 26);
  }
}
