// Northern lights: wavy additive curtains driven by one shared clock.
// The game advances that clock faster as it speeds up, so all curtains speed up together.
import * as THREE from './three.js';

const vertexShader = `
  uniform float uTime; uniform float uPhase;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    float t = uTime + uPhase;
    p.z += sin(p.x * 0.011 + t * 0.6) * 35.0 + sin(p.x * 0.029 - t * 0.9) * 12.0;
    p.y += sin(p.x * 0.02 + t * 0.4) * 8.0 * uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const fragmentShader = `
  uniform float uTime; uniform float uHue; uniform float uPhase; uniform float uShift;
  varying vec2 vUv;
  vec3 hue(float h) { return 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67))); }
  void main() {
    float t = uTime + uPhase;
    float x = vUv.x, v = vUv.y;
    float rays = 0.55 + 0.45 * sin(x * 260.0 + sin(x * 40.0 + t * 1.3) * 4.0 + t * 2.0);
    rays *= 0.6 + 0.4 * sin(x * 70.0 - t * 0.7);
    float band = 0.5 + 0.5 * sin(x * 16.0 + t * 0.5 + uPhase);
    float fade = smoothstep(0.0, 0.12, v) * pow(1.0 - v, 1.6);
    float edges = smoothstep(0.0, 0.1, x) * smoothstep(1.0, 0.9, x);
    vec3 base = mix(hue(0.36 + uShift), hue(uHue + uShift + x * 2.5 + t * 0.06), 0.8);
    vec3 top = hue(uHue + uShift + 0.55 + x * 1.8 - t * 0.05) * 1.2;
    vec3 col = mix(base, top, smoothstep(0.2, 0.85, v));
    float a = fade * rays * (0.3 + 0.7 * band) * edges * 0.85;
    gl_FragColor = vec4(col * a, 1.0);
  }`;

export function createAurora(scene, count) {
  const time = { value: 0 };
  const shift = { value: 0 }; // moves every colour around the colour wheel (changes with the streak level)
  const curtains = [];
  for (let i = 0; i < count; i++) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uShift: shift, uHue: { value: i * 0.21 }, uPhase: { value: i * 1.7 } },
      vertexShader, fragmentShader,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 75, 160, 1), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    scene.add(mesh);
    curtains.push(mesh);
  }
  return {
    // speedFactor: 1 at the starting speed, grows as the game gets faster.
    // hueShift: target colour shift (0 = the normal greens); it glides there over a second or so.
    update(dt, speedFactor, x, z, hueShift = 0) {
      time.value += dt * speedFactor;
      shift.value += (hueShift - shift.value) * Math.min(dt * 1.5, 1);
      curtains.forEach((m, i) => {
        m.position.set(x * 0.3 + (i % 2 ? 60 : -60), 12 + i * 7, z - 235 - i * 22);
        m.rotation.x = -0.12;
      });
    },
    setVisibleCount(n) { curtains.forEach((m, i) => { m.visible = i < n; }); },
  };
}
