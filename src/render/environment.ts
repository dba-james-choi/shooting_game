import * as THREE from 'three';
import { Rng } from '../core/rng';
import { CURB_W, LANE_HALF } from '../sim/constants';

export const PALETTE = {
  skyTop: new THREE.Color('#1d2766'),
  skyHorizon: new THREE.Color('#f7b089'),
  skyBottom: new THREE.Color('#6d5ea8'),
  fog: new THREE.Color('#d3a0ae'),
  sun: new THREE.Color('#ffd6a8'),
};

const SUN_DIR = new THREE.Vector3(-0.35, 0.12, -1).normalize();

/** Shared sky gradient (also used by the cloud sea so the horizon blends seamlessly). */
const SKY_FN = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uSunDir;
uniform vec3 uSun;
vec3 skyColor(vec3 d) {
  float h = d.y;
  vec3 col = h > 0.0
    ? mix(uHorizon, uTop, pow(smoothstep(0.0, 0.55, h), 0.75))
    : mix(uHorizon, uBottom, smoothstep(0.0, 0.25, -h));
  float s = max(dot(d, uSunDir), 0.0);
  col += uSun * (pow(s, 600.0) * 6.0 + pow(s, 60.0) * 0.9 + pow(s, 7.0) * 0.3);
  return col;
}`;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FRAG = /* glsl */ `
${SKY_FN}
varying vec3 vDir;
void main() {
  gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Water surface height below the deck (the bridge deck top is y = 0). */
export const WATER_Y = -6;

const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * Open water under the bridge: summed directional waves plus fine noise ripples for the normal,
 * Fresnel reflection of the sunset sky, an HDR sun glitter path and a haze into the horizon.
 */
const WATER_FRAG = /* glsl */ `
${SKY_FN}
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
varying vec3 vWorld;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec2 waveGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  // (direction, frequency, amplitude, speed)
  vec2 d1 = normalize(vec2(0.3, 1.0));
  vec2 d2 = normalize(vec2(-0.8, 0.6));
  vec2 d3 = normalize(vec2(0.9, -0.2));
  vec2 d4 = normalize(vec2(-0.2, -1.0));
  g += d1 * 0.32 * 0.18 * cos(dot(d1, p) * 0.32 + t * 0.9);
  g += d2 * 0.55 * 0.10 * cos(dot(d2, p) * 0.55 + t * 1.3);
  g += d3 * 0.9 * 0.06 * cos(dot(d3, p) * 0.9 + t * 1.7);
  g += d4 * 1.6 * 0.035 * cos(dot(d4, p) * 1.6 + t * 2.3);
  // fine ripples
  vec2 q = p * 1.7 + vec2(t * 0.35, -t * 0.25);
  float e = 0.08;
  float n0 = noise(q);
  g += vec2(noise(q + vec2(e, 0.0)) - n0, noise(q + vec2(0.0, e)) - n0) / e * 0.045;
  return g;
}
void main() {
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag);
  vec3 dir = toFrag / dist;
  // ripples fade with distance (avoids shimmering aliasing far away)
  float detail = 1.0 - smoothstep(60.0, 320.0, dist);
  vec2 g = waveGrad(vWorld.xz, uTime) * mix(0.25, 1.0, detail);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = -dir;
  vec3 r = reflect(dir, n);
  r.y = max(r.y, 0.02);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  float depthTint = 0.5 + 0.5 * n.z;
  vec3 base = mix(uDeep, uShallow, clamp(depthTint * 0.6 + 0.2, 0.0, 1.0));
  vec3 col = mix(base, skyColor(normalize(r)), clamp(fres * 0.9 + 0.08, 0.0, 1.0));
  // sun glitter (HDR, so it sparkles through the bloom pass)
  float s = max(dot(normalize(r), uSunDir), 0.0);
  col += uSun * (pow(s, 380.0) * 7.0 + pow(s, 40.0) * 0.25);
  // haze into the horizon
  col = mix(col, skyColor(dir), smoothstep(110.0, 620.0, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/**
 * Concrete deck covering the full bridge width (curbs included) and one width of length:
 * albedo, a normal map derived from a height field, and a roughness map.
 */
function deckTextures(fullW: number): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const S = 1024;
  const pxPerM = S / fullW;
  const rng = new Rng(42);
  const [ac, a] = canvas(S, S);
  const H = 512;
  const [hc, h] = canvas(H, H);
  const [rc, r] = canvas(256, 256);
  const hs = H / S;

  // --- albedo: concrete with aggregate, stains and tire wear
  a.fillStyle = '#a3a6b0';
  a.fillRect(0, 0, S, S);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, H, H);
  r.fillStyle = 'rgb(0,225,0)';
  r.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const x = rng.range(0, S);
    const y = rng.range(0, S);
    const rad = rng.range(30, 140);
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    const dark = rng.chance(0.6);
    g.addColorStop(0, dark ? 'rgba(60,58,72,0.10)' : 'rgba(255,250,240,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // tire wear streaks along the lane
  for (let i = 0; i < 26; i++) {
    const x = rng.range(0.15, 0.85) * S;
    a.fillStyle = `rgba(40,40,52,${rng.range(0.02, 0.05)})`;
    a.fillRect(x, 0, rng.range(8, 26), S);
  }
  for (let i = 0; i < 26000; i++) {
    const x = rng.range(0, S);
    const y = rng.range(0, S);
    const v = rng.chance(0.5);
    a.fillStyle = v ? `rgba(30,30,40,${rng.range(0.05, 0.16)})` : `rgba(255,255,255,${rng.range(0.05, 0.14)})`;
    const s = rng.range(1, 3);
    a.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 9000; i++) {
    const x = rng.range(0, H);
    const y = rng.range(0, H);
    const v = Math.floor(rng.range(100, 170));
    h.fillStyle = `rgb(${v},${v},${v})`;
    const s = rng.range(1, 2.5);
    h.fillRect(x, y, s, s);
  }

  // --- slab joints across the lane, and along the curb lines
  for (const y of [0, S / 2]) {
    a.fillStyle = 'rgba(40,38,50,0.55)';
    a.fillRect(0, y - 2, S, 4);
    a.fillStyle = 'rgba(255,255,255,0.18)';
    a.fillRect(0, y + 2, S, 2);
    h.fillStyle = '#202020';
    h.fillRect(0, (y - 2) * hs, H, 4 * hs + 1);
    r.fillStyle = 'rgb(0,255,0)';
    r.fillRect(0, (y / S) * 256 - 1, 256, 2);
  }
  a.fillRect(0, S - 2, S, 2);
  h.fillRect(0, H - 1, H, 1);
  const laneL = (fullW / 2 - LANE_HALF) * pxPerM;
  const laneR = S - laneL;
  for (const x of [laneL, laneR]) {
    a.fillStyle = 'rgba(40,38,50,0.5)';
    a.fillRect(x - 2, 0, 4, S);
    h.fillStyle = '#303030';
    h.fillRect((x - 2) * hs, 0, 4 * hs + 1, H);
  }

  // --- painted lines: solid edge lines and dashed lane dividers (slightly worn)
  const paint = (x: number, y: number, w: number, hh: number) => {
    a.fillStyle = 'rgba(246,244,236,0.92)';
    a.fillRect(x, y, w, hh);
    h.fillStyle = '#a8a8a8';
    h.fillRect(x * hs, y * hs, Math.max(1, w * hs), Math.max(1, hh * hs));
    r.fillStyle = 'rgb(0,150,0)';
    r.fillRect((x / S) * 256, (y / S) * 256, Math.max(1, (w / S) * 256), Math.max(1, (hh / S) * 256));
  };
  const lineW = 0.14 * pxPerM;
  paint(laneL + 0.28 * pxPerM, 0, lineW, S);
  paint(laneR - 0.28 * pxPerM - lineW, 0, lineW, S);
  for (const fx of [-1 / 3, 1 / 3]) {
    const x = S / 2 + fx * LANE_HALF * 2 * pxPerM - lineW / 2;
    for (const y0 of [0.08, 0.58]) paint(x, y0 * S, lineW, 0.27 * S);
  }
  // wear on paint
  for (let i = 0; i < 4000; i++) {
    a.fillStyle = `rgba(150,150,160,${rng.range(0.2, 0.6)})`;
    a.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 3), rng.range(1, 3));
  }
  // curb area (under the curb meshes) a bit darker
  a.fillStyle = 'rgba(40,40,60,0.25)';
  a.fillRect(0, 0, laneL, S);
  a.fillRect(laneR, 0, S - laneR, S);

  // --- normal map from the height field (central differences)
  const src = h.getImageData(0, 0, H, H).data;
  const out = h.createImageData(H, H);
  const hAt = (x: number, y: number) => src[(((y + H) % H) * H + ((x + H) % H)) * 4] / 255;
  const strength = 2.2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < H; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * H + x) * 4;
      out.data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
      out.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      out.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  h.putImageData(out, 0, 0);

  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(hc);
  const rough = new THREE.CanvasTexture(rc);
  for (const t of [map, normal, rough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
  }
  return { map, normal, rough };
}

/** Horizontal soft-edged band (bridge shadow on the water). */
function bandTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 4);
  const g = x.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 4);
  return new THREE.CanvasTexture(c);
}

/** Soft radial spot used for lamp light pools. */
function spotTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function skyUniforms() {
  return {
    uTop: { value: PALETTE.skyTop },
    uHorizon: { value: PALETTE.skyHorizon },
    uBottom: { value: PALETTE.skyBottom },
    uSunDir: { value: SUN_DIR },
    uSun: { value: PALETTE.sun },
  };
}

/** Sky, lighting, the bridge and background decor. Sim z maps to three.js -z. */
export class Environment {
  readonly sun: THREE.DirectionalLight;
  private readonly scene: THREE.Scene;
  private readonly sky: THREE.Mesh;
  private readonly water: THREE.Mesh;
  private readonly waterTime = { value: 0 };
  private readonly fullW = LANE_HALF * 2 + CURB_W * 2;
  private readonly deck = deckTextures(LANE_HALF * 2 + CURB_W * 2);
  private readonly spotTex = spotTexture();
  private readonly bandTex = bandTexture();
  private readonly beacons = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.3), toneMapped: false });
  private bridge: THREE.Group | null = null;
  private clouds: THREE.InstancedMesh | null = null;
  private cloudBase: Float32Array = new Float32Array(0);
  private readonly tmpM = new THREE.Matrix4();

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    scene.background = PALETTE.fog.clone();
    scene.fog = new THREE.Fog(PALETTE.fog, 70, 190);

    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: skyUniforms(),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    const waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: {
        ...skyUniforms(),
        uTime: this.waterTime,
        uDeep: { value: new THREE.Color('#123a5c') },
        uShallow: { value: new THREE.Color('#2f7d8f') },
      },
      fog: false,
    });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), waterMat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = WATER_Y;
    this.water.frustumCulled = false;
    this.water.renderOrder = -5;
    scene.add(this.water);

    // image-based lighting from the same sky: gives metals and glossy paint something to reflect
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: skyUniforms(),
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    envScene.add(envSky);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.035, 0.1, 100).texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();
    envSky.geometry.dispose();
    (envSky.material as THREE.Material).dispose();

    scene.add(new THREE.HemisphereLight('#dfe7ff', '#6b5480', 0.85));
    this.sun = new THREE.DirectionalLight('#fff0dc', 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -18;
    sc.right = 18;
    sc.top = 42;
    sc.bottom = -42;
    sc.near = 1;
    sc.far = 140;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.025;
    scene.add(this.sun);
    scene.add(this.sun.target);
  }

  /** (Re)builds the bridge for a level of the given length. */
  build(length: number): void {
    if (this.bridge) {
      this.scene.remove(this.bridge);
      const mats = new Set<THREE.Material>();
      this.bridge.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      mats.delete(this.beacons);
      for (const m of mats) m.dispose(); // shared textures are kept
    }
    if (this.clouds) {
      this.scene.remove(this.clouds);
      this.clouds.geometry.dispose();
      (this.clouds.material as THREE.Material).dispose();
      this.clouds.dispose();
    }
    const g = new THREE.Group();
    const start = -40;
    const end = length + 160;
    const len = end - start;
    const midZ = -(start + end) / 2;
    const fullW = this.fullW;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (const t of [this.deck.map, this.deck.normal, this.deck.rough]) t.repeat.set(1, len / fullW);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(fullW, 1.2, len),
      new THREE.MeshStandardMaterial({
        map: this.deck.map,
        normalMap: this.deck.normal,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughnessMap: this.deck.rough,
        roughness: 1,
        metalness: 0,
      }),
    );
    deck.position.set(0, -0.6, midZ);
    deck.receiveShadow = true;
    g.add(deck);

    // steel box girder under the deck
    const steel = new THREE.MeshStandardMaterial({ color: '#4b5272', roughness: 0.45, metalness: 0.7 });
    const under = new THREE.Mesh(new THREE.BoxGeometry(fullW + 0.8, 1.4, len), steel);
    under.position.set(0, -1.85, midZ);
    g.add(under);

    const curbMat = new THREE.MeshStandardMaterial({ color: '#636a86', roughness: 0.6, metalness: 0.1 });
    // HDR cyan: brighter than white, so the bloom pass makes it glow
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.4, 2.9), toneMapped: false });
    const railMat = new THREE.MeshStandardMaterial({ color: '#c3cad8', roughness: 0.28, metalness: 0.9 });
    for (const s of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(CURB_W, 0.34, len), curbMat);
      curb.position.set(s * (LANE_HALF + CURB_W / 2), 0.17, midZ);
      curb.receiveShadow = true;
      curb.castShadow = true;
      g.add(curb);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, len), glowMat);
      glow.position.set(s * (LANE_HALF + 0.07), 0.355, midZ);
      g.add(glow);
      // guard rail along the outer edge
      const railX = s * (LANE_HALF + CURB_W - 0.08);
      for (const [y, r] of [
        [1.12, 0.045],
        [0.72, 0.03],
      ] as const) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), railMat);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(railX, y, midZ);
        rail.castShadow = y > 1;
        g.add(rail);
      }
    }
    const railEvery = 2.4;
    const nRail = Math.ceil(len / railEvery) * 2;
    const railPosts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.8, 0.07), railMat, nRail);
    let ri = 0;
    for (let z = start; z < end && ri < nRail; z += railEvery) {
      for (const s of [-1, 1]) {
        if (ri >= nRail) break;
        m.makeTranslation(s * (LANE_HALF + CURB_W - 0.08), 0.74, -z);
        railPosts.setMatrixAt(ri++, m);
      }
    }
    railPosts.count = ri;
    g.add(railPosts);

    // lamp posts with glowing heads and warm light pools
    const lampEvery = 14;
    const nLamps = Math.ceil(len / lampEvery) * 2;
    const postMat = new THREE.MeshStandardMaterial({ color: '#3a4160', roughness: 0.4, metalness: 0.75 });
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.08, 2.2, 8), postMat, nLamps);
    const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.06, 0.1), postMat, nLamps);
    const heads = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.09, 0.26, 2, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 2.0), toneMapped: false }),
      nLamps,
    );
    const pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.spotTex,
        color: new THREE.Color('#ffb36b'),
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      nLamps,
    );
    pools.renderOrder = 1;
    let li = 0;
    for (let z = start + 6; z < end && li < nLamps; z += lampEvery) {
      for (const s of [-1, 1]) {
        if (li >= nLamps) break;
        const x = s * (LANE_HALF + CURB_W / 2);
        m.makeTranslation(x, 0.34 + 1.1, -z);
        posts.setMatrixAt(li, m);
        m.makeTranslation(x - s * 0.28, 0.34 + 2.18, -z);
        arms.setMatrixAt(li, m);
        m.makeRotationZ(Math.PI / 2).setPosition(x - s * 0.5, 0.34 + 2.1, -z);
        heads.setMatrixAt(li, m);
        m.makeRotationX(-Math.PI / 2).scale(v.set(4.2, 4.2, 1)).setPosition(x - s * 1.6, 0.015, -z);
        pools.setMatrixAt(li, m);
        li++;
      }
    }
    posts.count = arms.count = heads.count = pools.count = li;
    posts.castShadow = true;
    g.add(posts, arms, heads, pools);

    // support pillars standing in the water
    const pillarEvery = 36;
    const nP = Math.ceil(len / pillarEvery) * 2;
    const concrete = new THREE.MeshStandardMaterial({ color: '#5a5f86', roughness: 0.85, metalness: 0.05 });
    const pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.9, 1.1, 60, 12), concrete, nP);
    let pi = 0;
    for (let z = start + 10; z < end && pi < nP; z += pillarEvery) {
      for (const s of [-1, 1]) {
        if (pi >= nP) break;
        m.makeTranslation(s * 3.4, -32, -z);
        pillars.setMatrixAt(pi++, m);
      }
    }
    pillars.count = pi;
    g.add(pillars);

    // cable-stayed pylons beside the deck, with fans of stay cables and blinking beacons
    const pylonEvery = 130;
    const pylonX = fullW / 2 + 1.25;
    const nPy = Math.max(1, Math.ceil(len / pylonEvery)) * 2;
    const pylons = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 70, 1.5), concrete, nPy);
    const caps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 8), this.beacons, nPy);
    const cablesPer = 8;
    const cableMat = new THREE.MeshStandardMaterial({ color: '#e4e2ee', roughness: 0.5, metalness: 0.2 });
    const cables = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 5), cableMat, nPy * cablesPer);
    const top = new THREE.Vector3();
    const bottom = new THREE.Vector3();
    const scale = new THREE.Vector3();
    let yi = 0;
    let ci = 0;
    for (let z = start + 70; z < end && yi < nPy; z += pylonEvery) {
      for (const s of [-1, 1]) {
        if (yi >= nPy) break;
        const x = s * pylonX;
        m.makeTranslation(x, -9, -z);
        pylons.setMatrixAt(yi, m);
        m.makeTranslation(x, 26.25, -z);
        caps.setMatrixAt(yi, m);
        yi++;
        for (let k = 0; k < cablesPer; k++) {
          const dir = k % 2 === 0 ? 1 : -1;
          const step = Math.floor(k / 2);
          top.set(x, 24.5 - step * 1.6, -z);
          bottom.set(s * (fullW / 2 + 0.25), 0.2, -(z + dir * (14 + step * 10)));
          v.subVectors(bottom, top);
          const l = v.length();
          q.setFromUnitVectors(up, v.normalize());
          m.compose(top.lerp(bottom, 0.5), q, scale.set(1, l, 1));
          cables.setMatrixAt(ci++, m);
        }
      }
    }
    pylons.count = caps.count = yi;
    cables.count = ci;
    pylons.castShadow = true;
    g.add(pylons, caps, cables);

    this.bridge = g;
    this.scene.add(g);

    // soft shadow of the bridge on the water
    const band = new THREE.Mesh(
      new THREE.PlaneGeometry(fullW + 5, len),
      new THREE.MeshBasicMaterial({ map: this.bandTex, color: '#06101c', transparent: true, opacity: 0.55, depthWrite: false }),
    );
    band.rotation.x = -Math.PI / 2;
    band.position.set(2.2, WATER_Y + 0.03, midZ);
    band.renderOrder = -4;
    g.add(band);

    // distant puffy clouds floating in the sunset sky
    const rng = new Rng(Math.floor(length));
    const nClouds = Math.min(60, Math.floor(len / 14));
    const cloudGeo = new THREE.IcosahedronGeometry(1, 2);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#f6dde8',
      emissive: '#8d72b0',
      emissiveIntensity: 0.18,
      roughness: 1,
    });
    const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, nClouds);
    this.cloudBase = new Float32Array(nClouds * 6);
    for (let i = 0; i < nClouds; i++) {
      const side = rng.sign();
      const x = side * rng.range(80, 260);
      const z = rng.range(start - 20, end + 80);
      const sx = rng.range(14, 36);
      const sy = sx * rng.range(0.35, 0.55);
      const y = rng.range(24, 70);
      const base = [x, y, z, sx, sy, sx * rng.range(0.6, 0.95)];
      this.cloudBase.set(base, i * 6);
      m.makeScale(base[3], base[4], base[5]);
      m.setPosition(x, y, -z);
      clouds.setMatrixAt(i, m);
    }
    clouds.instanceMatrix.needsUpdate = true;
    this.clouds = clouds;
    this.scene.add(clouds);
  }

  update(camera: THREE.Camera, focusZ: number, time: number): void {
    this.sky.position.copy(camera.position);
    this.water.position.x = camera.position.x;
    this.water.position.z = camera.position.z - 300;
    this.waterTime.value = time;
    const blink = Math.sin(time * 3.2) > 0.2 ? 1 : 0.08;
    this.beacons.color.setRGB(6 * blink, 0.4 * blink, 0.3 * blink);
    // keep the shadow frustum centered just ahead of the squad
    const tz = -(focusZ + 14);
    this.sun.target.position.set(0, 0, tz);
    this.sun.position.set(-16, 30, tz + 16);
    if (this.clouds) {
      const m = this.tmpM;
      const n = this.clouds.count;
      // gentle drift for clouds near the camera only (cheap)
      for (let i = 0; i < n; i++) {
        const b = this.cloudBase;
        const z = b[i * 6 + 2];
        if (Math.abs(z - focusZ) > 120) continue;
        const dx = Math.sin(time * 0.05 + i) * 1.5;
        m.makeScale(b[i * 6 + 3], b[i * 6 + 4], b[i * 6 + 5]);
        m.setPosition(b[i * 6] + dx, b[i * 6 + 1], -z);
        this.clouds.setMatrixAt(i, m);
      }
      this.clouds.instanceMatrix.needsUpdate = true;
    }
  }
}
