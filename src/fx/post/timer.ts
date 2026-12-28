import type * as THREE from 'three';

/** Averaged GPU timings through EXT_disjoint_timer_query_webgl2. Costs nothing while disabled. */
export class GpuTimer {
  enabled = false; readonly ms: Record<string, number> = {};
  private gl: WebGL2RenderingContext; private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; private wait: { q: WebGLQuery; n: string }[] = []; private free: WebGLQuery[] = []; private open = false;
  constructor(r: THREE.WebGLRenderer) { this.gl = r.getContext() as WebGL2RenderingContext; this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
  get supported() { return !!this.ext; }
  begin(n: string) { if (!this.enabled || !this.ext || this.open || this.wait.length > 60) return; const q = this.free.pop() ?? this.gl.createQuery()!; this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.wait.push({ q, n }); this.open = true; }
  end() { if (!this.open || !this.ext) return; this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.open = false; }
  poll() {
    if (!this.ext) return; const bad = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.wait.length && !this.open) { const w = this.wait[0]; if (!this.gl.getQueryParameter(w.q, this.gl.QUERY_RESULT_AVAILABLE)) break; const v = this.gl.getQueryParameter(w.q, this.gl.QUERY_RESULT) / 1e6; if (!bad) this.ms[w.n] = this.ms[w.n] === undefined ? v : this.ms[w.n] * 0.92 + v * 0.08; this.free.push(w.q); this.wait.shift(); }
  }
}
