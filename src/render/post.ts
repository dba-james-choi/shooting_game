import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Linear-HDR color grade: gentle contrast, saturation, warm highlights / cool shadows, vignette. */
const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.32 },
    uSaturation: { value: 1.08 },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uVignette;
uniform float uSaturation;
uniform float uAspect;
varying vec2 vUv;
void main() {
  vec4 tex = texture2D(tDiffuse, vUv);
  vec3 c = tex.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uSaturation), 0.0);
  // split toning
  float hl = smoothstep(0.25, 1.2, l);
  c *= mix(vec3(0.96, 0.98, 1.05), vec3(1.04, 1.0, 0.95), hl);
  // vignette (elliptical, stronger at the top/bottom corners)
  vec2 p = (vUv - 0.5) * vec2(uAspect > 1.0 ? 1.0 : uAspect, uAspect > 1.0 ? 1.0 / uAspect : 1.0) * 2.0;
  float v = 1.0 - uVignette * smoothstep(0.55, 1.45, length(p));
  gl_FragColor = vec4(c * v, tex.a);
}`,
};

/**
 * Post-processing chain: scene -> HDR (MSAA) target -> bloom -> grade -> tone map + sRGB.
 * Tone mapping happens once, in the output pass.
 *
 * Needs float color buffers; on GPUs without them `supported` is false and the renderer
 * falls back to drawing straight to the canvas (same as the low quality setting).
 */
export class PostFX {
  readonly supported: boolean;
  private composer: EffectComposer | null = null;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly renderPass: RenderPass;
  private readonly maxSamples: number;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    samples: number,
  ) {
    const ext = renderer.extensions;
    this.supported = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    this.maxSamples = renderer.capabilities.maxSamples ?? 0;
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.32, 1.0);
    this.grade = new ShaderPass(GradeShader);
    if (this.supported) this.composer = this.makeComposer(samples);
  }

  private makeComposer(samples: number): EffectComposer {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      samples: Math.max(0, Math.min(samples, this.maxSamples)),
    });
    const c = new EffectComposer(this.renderer, rt);
    c.addPass(this.renderPass);
    c.addPass(this.bloom);
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    return c;
  }

  /** Rebuilds the targets with a different MSAA sample count. */
  setSamples(samples: number): void {
    const old = this.composer;
    if (!old || old.renderTarget1.samples === Math.max(0, Math.min(samples, this.maxSamples))) return;
    old.passes.at(-1)?.dispose(); // the output pass is per composer; the others are shared
    old.dispose(); // render targets + internal copy pass
    this.composer = this.makeComposer(samples);
  }

  setBloom(strength: number): void {
    this.bloom.strength = strength;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.grade.uniforms.uAspect.value = width / Math.max(1, height);
    if (!this.composer) return;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  render(dt: number): void {
    this.composer?.render(dt);
  }
}
