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

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uSunDir;
uniform vec3 uSun;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0
    ? mix(uHorizon, uTop, pow(smoothstep(0.0, 0.55, h), 0.75))
    : mix(uHorizon, uBottom, smoothstep(0.0, 0.25, -h));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSun * (pow(s, 90.0) * 1.1 + pow(s, 7.0) * 0.28);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function deckTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(42);
  ctx.fillStyle = '#9ea4b4';
  ctx.fillRect(0, 0, 512, 512);
  const tile = 128;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = 182 + Math.floor(rng.range(-10, 10));
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 12})`;
      ctx.fillRect(x * tile + 3, y * tile + 3, tile - 6, tile - 6);
      // subtle bevel
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(x * tile + 3, y * tile + 3, tile - 6, 6);
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.fillRect(x * tile + 3, y * tile + tile - 9, tile - 6, 6);
    }
  }
  for (let i = 0; i < 1400; i++) {
    const a = rng.range(0.03, 0.08);
    ctx.fillStyle = rng.chance(0.5) ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
    ctx.fillRect(rng.range(0, 512), rng.range(0, 512), 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Sky, lighting, the bridge and background decor. Sim z maps to three.js -z. */
export class Environment {
  readonly sun: THREE.DirectionalLight;
  private readonly scene: THREE.Scene;
  private readonly sky: THREE.Mesh;
  private readonly deckTex = deckTexture();
  private bridge: THREE.Group | null = null;
  private clouds: THREE.InstancedMesh | null = null;
  private cloudBase: Float32Array = new Float32Array(0);
  private readonly tmpM = new THREE.Matrix4();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.background = PALETTE.fog.clone();
    scene.fog = new THREE.Fog(PALETTE.fog, 60, 175);

    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uTop: { value: PALETTE.skyTop },
        uHorizon: { value: PALETTE.skyHorizon },
        uBottom: { value: PALETTE.skyBottom },
        uSunDir: { value: new THREE.Vector3(-0.35, 0.12, -1) },
        uSun: { value: PALETTE.sun },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    scene.add(new THREE.HemisphereLight('#dfe7ff', '#5b4870', 1.25));
    this.sun = new THREE.DirectionalLight('#fff0dc', 2.3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -18;
    sc.right = 18;
    sc.top = 42;
    sc.bottom = -42;
    sc.near = 1;
    sc.far = 140;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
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
      for (const m of mats) m.dispose(); // the shared deck texture itself is kept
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
    const fullW = LANE_HALF * 2 + CURB_W * 2;

    this.deckTex.repeat.set(fullW / 5.7, len / 5.7);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(fullW, 1.2, len),
      new THREE.MeshStandardMaterial({ map: this.deckTex, roughness: 0.92, metalness: 0.02 }),
    );
    deck.position.set(0, -0.6, midZ);
    deck.receiveShadow = true;
    g.add(deck);

    const under = new THREE.Mesh(
      new THREE.BoxGeometry(fullW + 0.8, 1.1, len),
      new THREE.MeshStandardMaterial({ color: '#3d4468', roughness: 0.8 }),
    );
    under.position.set(0, -1.6, midZ);
    g.add(under);

    const curbMat = new THREE.MeshStandardMaterial({ color: '#59617f', roughness: 0.7 });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#4fe8ff' });
    for (const s of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(CURB_W, 0.34, len), curbMat);
      curb.position.set(s * (LANE_HALF + CURB_W / 2), 0.17, midZ);
      curb.receiveShadow = true;
      curb.castShadow = true;
      g.add(curb);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, len), glowMat);
      glow.position.set(s * (LANE_HALF + 0.07), 0.36, midZ);
      g.add(glow);
      const outer = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, len), glowMat);
      outer.position.set(s * (LANE_HALF + CURB_W - 0.07), 0.36, midZ);
      g.add(outer);
    }

    // lamp posts on the curbs
    const lampEvery = 14;
    const nLamps = Math.ceil(len / lampEvery) * 2;
    const posts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.09, 2.1, 6),
      new THREE.MeshStandardMaterial({ color: '#3a4160', roughness: 0.6 }),
      nLamps,
    );
    const heads = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.2, 1),
      new THREE.MeshBasicMaterial({ color: '#ffd9a0' }),
      nLamps,
    );
    const m = new THREE.Matrix4();
    let li = 0;
    for (let z = start + 6; z < end && li < nLamps; z += lampEvery) {
      for (const s of [-1, 1]) {
        if (li >= nLamps) break;
        const x = s * (LANE_HALF + CURB_W / 2);
        m.makeTranslation(x, 0.34 + 1.05, -z);
        posts.setMatrixAt(li, m);
        m.makeTranslation(x, 0.34 + 2.2, -z);
        heads.setMatrixAt(li, m);
        li++;
      }
    }
    posts.count = heads.count = li;
    posts.castShadow = true;
    g.add(posts, heads);

    // support pillars disappearing into the clouds
    const pillarEvery = 36;
    const nP = Math.ceil(len / pillarEvery) * 2;
    const pillars = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.5, 60, 1.5),
      new THREE.MeshStandardMaterial({ color: '#4a5180', roughness: 0.85 }),
      nP,
    );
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

    this.bridge = g;
    this.scene.add(g);

    // clouds
    const rng = new Rng(Math.floor(length));
    const nClouds = Math.min(320, Math.floor(len / 3));
    const cloudGeo = new THREE.IcosahedronGeometry(1, 2);
    const cloudMat = new THREE.MeshLambertMaterial({
      color: '#f8e1ec',
      emissive: '#9c7fb8',
      emissiveIntensity: 0.45,
    });
    const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, nClouds);
    this.cloudBase = new Float32Array(nClouds * 6);
    for (let i = 0; i < nClouds; i++) {
      const side = rng.sign();
      const under = rng.chance(0.3);
      const x = under ? rng.range(-30, 30) : side * rng.range(16, 85);
      const y = under ? rng.range(-55, -38) : rng.range(-46, -22);
      const z = rng.range(start - 20, end + 40);
      const sx = rng.range(5, 13);
      const base = [x, y, z, sx, sx * rng.range(0.3, 0.45), sx * rng.range(0.6, 0.95)];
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
