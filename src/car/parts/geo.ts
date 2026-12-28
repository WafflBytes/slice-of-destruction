/** Triangle accumulator shared by cars and people, plus the small primitives everything is assembled from. */
import * as THREE from 'three';
import type { V2, V3 } from '../../core/math.ts';

/** Surface look, stored per vertex so a whole car is one draw call. c = sRGB hex. */
export interface Style {
  c: number; r?: number; m?: number; cc?: number;
  /** emissive channel, see Glow in paint.ts */ glow?: number;
  /** take the colour from the car's paint uniform */ paint?: boolean;
  /** 0 = rigid (engine, driver), 1 = crumples freely */ flex?: number;
  /** free fourth channel of the material attribute */ x?: number;
}
export const NOUV: V2 = [0.998, 0.002];
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m3 = new THREE.Matrix3();

export class Buf {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = []; mat: number[] = []; flex: number[] = []; idx: number[] = [];
  /** skinning, only filled by people */ si: number[] = []; sw: number[] = [];
  get count() { return this.pos.length / 3; }
  v(p: V3, n: V3, s: Style, uv: V2 = NOUV): number {
    const i = this.pos.length / 3; this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]);
    this.col.push(s.c >> 16, (s.c >> 8) & 255, s.c & 255, (s.glow ?? 0) * 16);
    this.mat.push((s.r ?? 0.5) * 255, (s.m ?? 0) * 255, (s.cc ?? 0) * 255, s.x !== undefined ? s.x * 255 : s.paint ? 255 : 0); this.flex.push(s.flex ?? 1); return i;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }
  geo(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, s: Style | ((p: V3, n: V3) => Style), uv?: (p: V3, u: number, v: number) => V2) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, b = this.count; if (m) _m3.getNormalMatrix(m);
    const flip = !!m && m.determinant() < 0;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i); _n.fromBufferAttribute(N, i); const l: V3 = [_v.x, _v.y, _v.z];
      if (m) { _v.applyMatrix4(m); _n.applyMatrix3(_m3).normalize(); } const p: V3 = [_v.x, _v.y, _v.z], n: V3 = [_n.x, _n.y, _n.z];
      this.v(p, n, typeof s === 'function' ? s(p, n) : s, uv ? uv(l, U ? U.getX(i) : 0, U ? U.getY(i) : 0) : NOUV);
    }
    const I = g.index, n = I ? I.count : P.count; for (let i = 0; i < n; i += 3) { const a = I ? I.getX(i) : i, c = I ? I.getX(i + 1) : i + 1, d = I ? I.getX(i + 2) : i + 2; if (flip) this.idx.push(b + a, b + d, b + c); else this.idx.push(b + a, b + c, b + d); }
    g.dispose(); return this;
  }
  merge(o: Buf) { const b = this.count; for (const k of ['pos', 'nrm', 'uv', 'col', 'mat', 'flex', 'si', 'sw'] as const) { const A = this[k], B = o[k]; for (let i = 0; i < B.length; i++) A.push(B[i]); } for (const i of o.idx) this.idx.push(i + b); return this; }
  /** Append a copy mirrored in x. */
  mirrored(): Buf { const r = new Buf(); r.merge(this); for (let i = 0; i < r.pos.length; i += 3) { r.pos[i] *= -1; r.nrm[i] *= -1; } for (let i = 0; i < r.idx.length; i += 3) { const t = r.idx[i + 1]; r.idx[i + 1] = r.idx[i + 2]; r.idx[i + 2] = t; } return r; }
}

/* ---------- placement ---------- */
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/* ---------- primitives ---------- */
/** Box with softly rounded edges. seg = subdivisions of the bevel (1 is plenty). */
export function rbox(w: number, h: number, d: number, r = 0.01, mid = 1): THREE.BufferGeometry {
  const H = [w / 2, h / 2, d / 2]; r = Math.min(r, H[0], H[1], H[2]); const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  const line = (a: number) => { const L = [-a]; for (let i = 0; i <= mid; i++) L.push(-a + r + (2 * a - 2 * r) * i / mid); L.push(a); return L; };
  for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, A = line(H[u]), B = line(H[v]), b = pos.length / 3;
    for (const y of B) for (const x of A) {
      const p = [0, 0, 0]; p[ax] = s * H[ax]; p[u] = x; p[v] = y; const q = p.map((c, i) => Math.max(-H[i] + r, Math.min(H[i] - r, c))); const e = p.map((c, i) => c - q[i]); const l = Math.hypot(...e) || 1;
      for (let i = 0; i < 3; i++) { pos.push(q[i] + e[i] / l * r); nrm.push(e[i] / l); } uv.push(x / (2 * H[u]) + 0.5, y / (2 * H[v]) + 0.5);
    }
    const n = A.length; for (let j = 0; j < B.length - 1; j++) for (let i = 0; i < n - 1; i++) { const a = b + j * n + i; if (s > 0) idx.push(a, a + 1, a + n + 1, a, a + n + 1, a + n); else idx.push(a, a + n + 1, a + 1, a, a + n, a + n + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
export const cyl = (r0: number, r1: number, h: number, n = 16, open = false) => new THREE.CylinderGeometry(r0, r1, h, n, 1, open);
export const ball = (r: number, w = 12, h = 8) => new THREE.SphereGeometry(r, w, h);
/** Revolve a [radius, x] profile around the X axis. The surface faces outwards when x increases along the profile at constant radius. */
export function latheX(prof: V2[], seg: number, a0 = 0, a1 = Math.PI * 2): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(Math.max(p[0], 1e-4), p[1])), seg, a0, a1 - a0); g.rotateZ(-Math.PI / 2); return g;
}
/** Tube through points. */
export function tube(pts: V3[], r: number, n = 6, seg = pts.length * 3, closed = false) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed, 'centripetal'), seg, r, n, closed); }
/** Prism from a convex-ish 2D outline (x, y) extruded along z with a small bevel. */
export function extrude(shape: V2[], depth: number, bevel = 0, bevelSeg = 1, curve = 6) {
  const s = new THREE.Shape(shape.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: bevelSeg, curveSegments: curve, steps: 1 }); g.translate(0, 0, -depth / 2 + bevel); return g;
}
/** Outline of a polygon with rounded corners. */
export function rounded(pts: V2[], r: number | number[], n = 4): V2[] {
  const out: V2[] = []; const N = pts.length;
  for (let i = 0; i < N; i++) {
    const p = pts[i], a = pts[(i + N - 1) % N], b = pts[(i + 1) % N]; const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const R = Math.min(Array.isArray(r) ? r[i] : r, la * 0.49, lb * 0.49); const A: V2 = [p[0] + (a[0] - p[0]) / la * R, p[1] + (a[1] - p[1]) / la * R], B: V2 = [p[0] + (b[0] - p[0]) / lb * R, p[1] + (b[1] - p[1]) / lb * R];
    for (let k = 0; k <= n; k++) { const t = n ? k / n : 0.5, u = 1 - t; out.push([u * u * A[0] + 2 * u * t * p[0] + t * t * B[0], u * u * A[1] + 2 * u * t * p[1] + t * t * B[1]]); }
  }
  return out;
}
