import * as THREE from 'three';

const VERT = `in vec3 position; out vec2 uv; void main(){ uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow; precision highp sampler3D;\nin vec2 uv; out vec4 o;\n`;

/** Fullscreen shader pass. */
export function pass(frag: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: HEAD + frag, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
}

export class Quad {
  private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private mesh: THREE.Mesh;
  constructor(readonly r: THREE.WebGLRenderer) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(g); this.mesh.frustumCulled = false; this.scene.add(this.mesh); this.scene.matrixWorldAutoUpdate = false;
  }
  draw(mat: THREE.Material, target: THREE.WebGLRenderTarget | null) { this.mesh.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  /** Hands passes to the driver without waiting, so that it can compile them in the background. */
  passes(mats: THREE.Material[]): THREE.Scene { const s = new THREE.Scene(); for (const m of mats) s.add(new THREE.Mesh(this.mesh.geometry, m)); return s; }
  warm(mats: THREE.Material[]) { this.r.compile(this.passes(mats), this.cam); }
  dispose() { this.mesh.geometry.dispose(); }
}

export const target = (w: number, h: number, format: THREE.PixelFormat = THREE.RGBAFormat, type: THREE.TextureDataType = THREE.HalfFloatType, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter) =>
  new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { format, type, minFilter: filter, magFilter: filter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
