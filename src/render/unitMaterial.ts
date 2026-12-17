import * as THREE from 'three';

/** Shared animation clock for every unit material. */
export const unitClock = { value: 0 };

/**
 * PBR material for baked unit geometry. Per-vertex attributes drive the look and the motion:
 *  - `rme` (vec4): roughness, metalness, emissive strength, limb id (0 body, 1/2 legs, 3/4 arms)
 *  - `pivot` (float): hinge height of the limb
 *  - `iAnim` (vec3, per instance): phase, swing amplitude, speed. Non-instanced meshes use `uAnim`.
 * Limbs swing in the vertex shader, so thousands of instanced units walk for free on the GPU.
 */
let warned = false;

/** Replaces a shader chunk, warning (once) if three.js renamed it so the effect is lost silently. */
function inject(src: string, chunk: string, code: string): string {
  if (!src.includes(chunk)) {
    if (!warned) console.warn(`unitMaterial: shader chunk ${chunk} not found; unit animation/material disabled`);
    warned = true;
    return src;
  }
  return src.replace(chunk, code);
}

export function createUnitMaterial(anim?: { value: THREE.Vector3 }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 0.9 });
  const uAnim = anim ?? { value: new THREE.Vector3(0, 0, 1) };
  m.userData.uAnim = uAnim;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = unitClock;
    shader.uniforms.uAnim = uAnim;
    shader.vertexShader = inject(shader.vertexShader, '#include <common>',
        /* glsl */ `#include <common>
attribute vec4 rme;
attribute float pivot;
#ifdef USE_INSTANCING
attribute vec3 iAnim;
#endif
uniform float uTime;
uniform vec3 uAnim;
varying vec3 vRME;
varying float vFlash;
float limbAngle() {
  float part = rme.w;
  if (part < 0.5) return 0.0;
#ifdef USE_INSTANCING
  vec3 a = iAnim;
#else
  vec3 a = uAnim;
#endif
  float side = (part < 1.5 || (part > 2.5 && part < 3.5)) ? 1.0 : -1.0;
  float k = part < 2.5 ? 0.65 : -0.45;
  return sin(uTime * 11.0 * a.z + a.x) * a.y * side * k;
}
vec3 swingAround(vec3 p, float ang, float py) {
  float c = cos(ang);
  float s = sin(ang);
  float y = p.y - py;
  return vec3(p.x, py + y * c - p.z * s, y * s + p.z * c);
}`,);
    shader.vertexShader = inject(shader.vertexShader, '#include <beginnormal_vertex>',
        /* glsl */ `#include <beginnormal_vertex>
float limbA = limbAngle();
objectNormal = swingAround(objectNormal, limbA, 0.0);`,);
    shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
transformed = swingAround(transformed, limbA, pivot);
vRME = rme.xyz;
#ifdef USE_INSTANCING_COLOR
vFlash = max(instanceColor.r - 1.0, 0.0);
#else
vFlash = 0.0;
#endif`,);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vRME;\nvarying float vFlash;');
    shader.fragmentShader = inject(shader.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vRME.x;');
    shader.fragmentShader = inject(shader.fragmentShader, '#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vRME.y;');
    shader.fragmentShader = inject(shader.fragmentShader, '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vRME.z / (1.0 + vFlash) + vec3(1.0, 0.92, 0.8) * vFlash * 0.35;',);
  };
  m.customProgramCacheKey = () => 'unit-pbr-anim-v1';
  return m;
}
