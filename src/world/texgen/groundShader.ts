/** Fragment side of the ground: paints asphalt, markings, concrete, gravel, soil and lawn from the town plan. */
import { DELIVERY, LAYOUT_GLSL, PZ } from './groundGlsl.ts';
import { GAS, PIZZERIA } from '../layout.ts';
import { MAP_X, MAP_Z } from './marks.ts';

const f = (x: number) => { const s = String(Math.round(x * 1e5) / 1e5); return /[.e]/.test(s) ? s : s + '.0'; };
export const GROUND_PARS = /* glsl */`
uniform highp sampler2DArray uGA; uniform highp sampler2DArray uGN; uniform sampler2D uMarks; uniform sampler2D uStain; uniform sampler2D uDecal;
varying vec3 vGw;
${LAYOUT_GLSL}
vec3 gCol; vec2 gNm; float gR; float gAo;
vec4 tA; vec4 tN; vec2 gDx, gDy;
void tx(float layer, vec2 uv, float s){ tA = textureGrad(uGA, vec3(uv, layer), gDx*s, gDy*s); tN = textureGrad(uGN, vec3(uv, layer), gDx*s, gDy*s); }
void lay(vec3 c, float k, float n){ gCol = mix(gCol, c, k); gNm = mix(gNm, (tN.rg*2.0-1.0)*n, k); gR = mix(gR, tN.b, k); gAo = mix(gAo, tN.a, k); }
float cov(float d, float w){ return clamp(.5 - d/w, 0.0, 1.0); }
/** painted line: d = distance to its centre line, hw = half width, w = pixel size across */
float ln(float d, float hw, float w){ return clamp((hw - abs(d))/w + .5, 0.0, 1.0)*min(1.0, 2.0*hw/w); }
float span(float x, float a, float b, float w){ return clamp((x - a)/w + .5, 0.0, 1.0)*clamp((b - x)/w + .5, 0.0, 1.0); }

void groundSurface(){
  vec2 p = vGw.xz; gDx = dFdx(p); gDy = dFdy(p); vec2 fw = max(abs(gDx) + abs(gDy), vec2(1e-4)); float px = max(length(gDx), length(gDy)); Lay L = plan(p);
  float mw = px*1.4; vec4 M = texture(uMacro, p/47.0), M2 = texture(uMacro, p/9.3 + .31), M3 = texture(uMacro, p/1.7 + .13);
  #define FW(d) clamp(fwidth(d), 1e-4, mw)
  float fr = FW(L.road), fa = FW(L.asph), fc = FW(L.conc), fp = FW(L.pave), fg = FW(L.grav), fm = FW(L.mulch), H = hard(L), fh = FW(H);
  gCol = vec3(.1); gNm = vec2(0); gR = .9; gAo = 1.0; float gh = .5; float soft = 0.0; /* 1 where the ground is soft: grass, soil, chips, gravel */

  /* lawn, bare soil */
  float turf = 1.0 - cov(H + .02, fh);
  if (turf > .003) {
    float w, dry; vec3 lc = lawn(p, L, w, dry); vec2 q = vec2(p.x*.8 + p.y*.6, p.y*.8 - p.x*.6);
    tx(2.0, p/.83, 1.0/.83); vec4 a1 = tA, n1 = tN; tx(2.0, q/1.27 + .4, 1.0/1.27); float mx = S(.40,.60,M2.x); tA = mix(a1, tA, mx); tN = mix(n1, tN, mx); gh = tA.a;
    vec3 g = tA.rgb/vec3(.195,.270,.078); g = mix(vec3(1.0), g, .92); vec3 c = lc*g; lay(c, 1.0, .62); gR = .90; soft = 1.0;
    float edge = S(.16, .0, H - .03*M3.x); float bare = S(.735, .80, M2.y*.55 + M.z*.45 + .10*dry) + .75*edge*S(.40,.62,M2.z) ; bare = S(.30,.62, bare*1.1 - .35*(gh - .4));
    if (bare > .003) { tx(3.0, p/2.0, .5); lay(tA.rgb*(.8 + .4*M2.x), bare, 1.0); }
    gCol *= mix(.62, 1.0, S(-.01, .10, H)); /* shade where turf meets a hard edge */
  }
  if (L.mulch < .2) { float k = cov(L.mulch + .10*(M3.y - .5), max(fm, .03)); if (k > .003) { tx(7.0, p/1.2, 1.0/1.2); lay(tA.rgb*vec3(.50,.58,.66)*(.75 + .5*M2.x), k, 1.0); gCol *= mix(1.0, .75, S(-.25,.0,L.mulch)*k); soft = max(soft, k); } }
  if (L.grav < .2) { float k = cov(L.grav + .14*(M3.x - .5) , max(fg, .04)); if (k > .003) { tx(4.0, p/1.5, 1.0/1.5); lay(tA.rgb*(.82 + .36*M2.x)*mix(1.0, .86, S(.25,.0,abs(abs(L.grav + 1.0) - .45))), k, 1.0); soft = max(soft, k); } }
  if (L.pave < .1) { float k = cov(L.pave, fp); if (k > .003) { tx(5.0, p/1.6, 1.0/1.6); vec3 c = tA.rgb*(.80 + .40*M2.x); if (L.pave > -.12) { c = vec3(.36,.335,.30)*(.8 + .4*M3.x); tN = vec4(.5,.5,.9,1.); } c *= 1.0 - .5*ln(L.pave + .12, .006, fp); lay(c, k, 1.0); soft *= 1.0 - k; } }

  /* asphalt */
  float ka = cov(L.asph, fa); bool onRoad = L.road < 0.0;
  if (ka > .003) {
    tx(0.0, p/1.3, 1.0/1.3); vec4 A = tA; A.rgb = mix(vec3(.052,.050,.049), A.rgb, .72); float hh = A.a; vec3 c = A.rgb*(onRoad ? 1.0 : 1.12)*(.80 + .40*M.x)*(.90 + .20*M2.y); float rr = tN.b; vec2 rc = L.rc, ab = L.ab;
    /* wheel tracks polish the lanes, oil drips between them */
    bool xs = ab.x < 0.0 && ab.y > 0.0, zs = ab.y < 0.0 && ab.x > 0.0; if (onRoad) { float t = abs(xs ? rc.y : zs ? rc.x : 9.0); vec2 e = vec2(t - 1.25, t - 2.75)/.36; float tr = exp(-e.x*e.x) + exp(-e.y*e.y); c *= 1.0 - .13*tr*(.6 + .8*M2.z); rr -= .07*tr; float o = (t - 2.0)/.30; c *= 1.0 - .30*exp(-o*o)*S(.35,.65,M2.x); c = mix(c, vec3(.19,.165,.13), .42*S(-1.1,-.30,L.road)*S(.25,.75,M2.z + .25*M3.x)); }
    /* repairs: rectangular patches with a tar seam */
    vec2 gc = floor(p/8.5), gq = p - (gc + .5)*8.5; float gh1 = h21(gc + 3.7); if (gh1 < .36) { vec2 hs = .5*(vec2(.9,.7) + 2.6*h22(gc + 9.1)), o = (h22(gc + 5.3) - .5)*(8.5 - 2.0*hs.x - 1.0); float d = sdBox(gq - o, hs) + .03*(M3.x - .5); float k = cov(d, FW(d)); float nw = h21(gc + 1.3); c = mix(c, A.rgb*mix(.52, 1.22, nw), k*.88); c = mix(c, vec3(.018), .8*ln(d, .028, px)*S(.25,.5,M3.z)); }
    /* cracks, sealed cracks, oil */
    { vec4 a0 = tA, n0 = tN; tx(6.0, p/6.0, 1.0/6.0); float zone = S(.44,.60, M.y + .15*(M2.x - .5)); vec4 C = tA, Cn = tN; float ck = C.r*zone, se = C.g*S(.50,.40,M.z); c = mix(c, vec3(.020,.019,.018), .80*ck); c = mix(c, vec3(.022,.021,.022), .82*se); rr = mix(rr, .80, se); gh = hh; float oil = C.b*C.b*S(.40,.7,M.x)*(onRoad ? .55 : 1.0); c *= 1.0 - .72*oil; rr -= .30*oil; tA = a0; tN = n0; tN.rg = mix(tN.rg, Cn.rg, .7*ck); tN.rg = mix(tN.rg, vec2(.5), .6*se); tN.b = rr; }
    /* road paint */
    float pt = 0.0; vec3 pc = vec3(.62,.61,.57); float yel = 0.0;
    if (onRoad && L.road < -.3) {
      if (xs || zs) { float ac = xs ? rc.y : rc.x, alg = xs ? p.x : p.y, bb = xs ? ab.y : ab.x, wa = xs ? fw.y : fw.x, wl = xs ? fw.x : fw.y; float side = xs ? -rc.x*rc.y : rc.x*rc.y;
        float dash = abs(fract(alg/6.0) - .5)*6.0; yel = bb < 15.0 ? ln(abs(ac) - .11, .055, wa)*span(bb, 4.9, 15.0, wl) : ln(ac, .065, wa)*clamp((1.5 - dash)/wl + .5, 0.0, 1.0);
        pt = max(pt, span(bb, 4.0, 4.45, wl)*step(0.0, side)*span(abs(ac), .16, 3.5, wa));
        pt = max(pt, span(bb, 1.45, 3.35, wl)*span(abs(ac), 0.0, 3.5, wa)*clamp((.25 - abs(fract(ac/1.0 + .5) - .5))*1.0/wa + .5, 0.0, 1.0)); }
      if (yel > pt) { pt = yel; pc = vec3(.60,.38,.045); }
    }
    if (L.use > .5 && L.use < 1.5) {
      vec2 z = p - vec2(${f(PIZZERIA.x)},${f(PIZZERIA.z)}); float bz = (z.y - ${f(PZ.bay0)})/${f(PZ.bayW)}; float bays = ln((fract(bz + .5) - .5)*${f(PZ.bayW)}, .05, fw.y)*span(bz, -.2, ${f(PZ.bayN + 0.2)}, .02)*span(abs(z.x), ${f(PZ.bayX)}, ${f(PZ.bayX + 4.7)}, fw.x); pt = max(pt, bays);
      vec2 e = z - vec2(${f(DELIVERY.x)},${f(DELIVERY.z)}); float d = sdBox(e, vec2(2.75,1.30)); float bl = ln(d, .06, px); pt = max(pt, bl); if (d > .06 && d < .6) { float hz = ln(d - .5, .05, px); hz = max(hz, step(d,.5)*clamp((.25 - abs(fract((e.x + e.y)/.55) - .5))*.55/px + .5, 0.0, 1.0)); if (hz > pt) { pt = hz; pc = vec3(.50,.045,.03); } }
      vec2 t = e - vec2(5.55, 0.0); if (abs(t.x) < 2.1 && abs(t.y) < 2.1) { vec2 uv = vec2(t.y, t.x)/4.2 + .5; vec4 dc = textureGrad(uDecal, uv, gDx.yx/4.2, gDy.yx/4.2); if (dc.a > pt) { pt = dc.a; pc = dc.rgb/max(dc.a,.01)*.72; } }
      float ar = 0.0; for (int i = 0; i < 2; i++) { vec2 q = z - vec2(i == 0 ? ${f(PZ.entr[0])} : ${f(PZ.entr[1])}, 11.6); float s = i == 0 ? 1.0 : -1.0; q.y *= -s; ar = max(ar, ln(q.x, .09, fw.x)*span(q.y, -1.1, .3, fw.y)); ar = max(ar, clamp((.42*(1.1 - q.y)/.8 - abs(q.x))/px + .5, 0.0, 1.0)*step(.3,q.y)*step(q.y,1.1)); } pt = max(pt, ar);
    }
    if (pt > .003) { float wear = S(.16,.52, hh*.45 + M2.y*.55 + .18*M3.x - .02) * mix(.80, 1.0, S(.3,.6,M.z)); pt *= wear*.94; c = mix(c, pc*(.82 + .22*M3.w), pt); tN.rg = mix(tN.rg, vec2(.5), .5*pt); tN.b = mix(tN.b, .72, pt); }
    /* iron: manhole covers and gutter grates */
    if (xs) { float s = rc.x > 0.0 ? 1.0 : -1.0; float hq = h21(vec2(L.k.x*2.0 + s, L.k.y + 11.0)); vec2 mc = rc - vec2(s*(17.0 + 16.0*hq), hq*7.0 - floor(hq*7.0) > .5 ? 1.95 : -1.95); float r = length(mc); if (r < .62) { float col = cov(r - .53, px); c = mix(c, A.rgb*.62, col*.9); c = mix(c, vec3(.02), .7*ln(r - .53, .015, px)); float k = cov(r - .37, px); vec2 g = abs(fract(mc/.075) - .5); float bump = S(.30,.20,max(g.x,g.y))*step(r,.30); float ring = ln(r - .335, .016, px); vec3 ir = vec3(.105,.092,.082)*(.7 + .6*M3.x)*(.62 + .55*bump)*(1.0 - .6*ring); c = mix(c, ir, k); tN = mix(tN, vec4(.5 + .28*(fract(mc/.075) - .5)*step(r,.30)*(1.0 - bump), .50, 1.0 - .5*ring), k); } }
    lay(c, ka, 1.0); soft *= 1.0 - ka;
  }

  /* concrete: walks, kerbs, drives, forecourts */
  float kc = cov(L.conc + .018*(gh - .45)*turf, max(fc, .004));
  if (kc > .003) {
    vec2 cp = p + vGw.y*vec2(.9,.8); { vec2 ox = gDx, oy = gDy; gDx = dFdx(cp); gDy = dFdy(cp); tx(1.0, cp/2.0, .5); gDx = ox; gDy = oy; } float slab = L.road < .16 ? h11(floor((L.ab.x < L.ab.y ? p.x : p.y)/3.0 + .5)) : h21(floor(p/1.6)); vec3 c = tA.rgb*(.80 + .32*M.y)*(.88 + .24*M2.x)*(.93 + .14*slab); c = mix(c, c*vec3(.80,.74,.62), S(.50,.74,M2.z)*.6);
    float jt = ln(L.joint, .007, px), js = S(.05,.0,L.joint); c *= 1.0 - .62*jt - .10*js; if (L.road > .15 && L.use < 1.5) c = mix(c, vec3(.075,.105,.03), S(.62,.72, M2.y + .1*M3.x)*S(.022,.004,L.joint)); /* moss in the joints */
    if (L.road > .16) c *= 1.0 - .30*ln(L.conc + .035, .008, px); /* trowelled edge */
    if (L.road < .02) { c *= 1.0 - .18*S(.02,.0,L.road); c *= 1.0 - .42*S(-.10,-.005,L.road)*S(.016,.0,L.road); c = mix(c, vec3(.10,.085,.06), .5*S(.45,.7,M2.x)); float gs = abs(abs(L.ab.x < L.ab.y ? L.rc.x : L.rc.y) - 13.2); vec2 gq = vec2(gs, L.road + .185); float gr = sdBox(gq, vec2(.42,.15)); float k = cov(gr, px); float slot = clamp((.024 - abs(fract(gq.x/.085) - .5)*.085)/px + .5, 0.0, 1.0)*step(abs(gq.y), .12); c = mix(c, mix(vec3(.10,.085,.075), vec3(.006), slot), k); }
    if (L.use > 1.5 && L.use < 2.5 && L.road > ${f(3.2)}) { vec4 a0 = tA; vec4 C = textureGrad(uGA, vec3(p/6.0, 6.0), gDx/6.0, gDy/6.0); vec2 z = p - vec2(${f(GAS.x)},${f(GAS.z)}); float o = max(C.b*C.b*S(.50,.72,M2.y), S(.62,.95, M2.x*.8 + .35*exp(-dot(z*vec2(.18,.35), z*vec2(.18,.35))))); c *= 1.0 - .62*o; tN.b -= .30*o; c *= 1.0 - .6*C.r*S(.45,.6,M.y); }
    if (L.use > 2.5 || L.road < 4.0) { /* yellow tactile plates at crosswalk ramps */ float b1 = max(abs(L.ab.y - 2.4) - .72, abs(L.ab.x - .62) - .36), b2 = max(abs(L.ab.x - 2.4) - .72, abs(L.ab.y - .62) - .36); float tp = min(L.ab.x > 0.0 ? b1 : 9.0, L.ab.y > 0.0 ? b2 : 9.0); float k = cov(tp, px)*step(L.road, 1.2); if (k > 0.0) { vec2 g = fract(p/.06) - .5; float dm = S(.34,.18,length(g)); c = mix(c, vec3(.52,.33,.05)*(.62 + .38*M2.y)*(.80 + .30*dm), k*.93); tN.rg = mix(tN.rg, .5 + .5*g*S(.38,.25,length(g)), k*S(.05,.01,px)); } }
    lay(c, kc, 1.0); soft *= 1.0 - kc;
  }

  /* tyre marks and stains */
  vec2 mu = p/vec2(${f(MAP_X * 2)},${f(MAP_Z * 2)}) + .5; float mk = texture(uMarks, mu).r;
  if (mk > .012) {
    float hd = 1.0 - soft; float rub = S(.03,.85, mk*(.70 + .55*gh))*hd; gCol = mix(gCol, vec3(.014,.013,.013), rub*.86); gR = mix(gR, .62, rub*.6);
    float flat_ = S(.05,.30,mk)*soft; gCol *= 1.0 + .10*flat_; float torn = S(.44,.72, mk + .34*(M3.x - .5) + .22*(.5 - gh))*soft;
    if (torn > .003 || flat_ > .003) { float e = .05; vec2 g = vec2(texture(uMarks, mu + vec2(e/${f(MAP_X * 2)}, 0)).r - texture(uMarks, mu - vec2(e/${f(MAP_X * 2)}, 0)).r, texture(uMarks, mu + vec2(0, e/${f(MAP_Z * 2)})).r - texture(uMarks, mu - vec2(0, e/${f(MAP_Z * 2)})).r); tx(3.0, p/1.3, 1.0/1.3); lay(tA.rgb*vec3(.60,.52,.46), torn, 1.4); gNm += g*soft*(.35 + .5*torn); gR = mix(gR, .72, torn*.6); gAo *= 1.0 - .30*torn; }
  }
  /* craters and broken paving: plates of the surface around a hole that shows soil */
  float cq = texture(uStain, mu).a; if (cq > .015) {
    float hd = 1.0 - soft; vec2 cs = p/.46 + .30*(M3.xz - .5), ci = floor(cs), cf = cs - ci; float d1 = 9.0, d2 = 9.0; vec2 cc = vec2(0), id = vec2(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x,y), r = o + .15 + .7*h22(ci + o) - cf; float d = dot(r,r); if (d < d1) { d2 = d1; d1 = d; cc = r; id = ci + o; } else if (d < d2) d2 = d; }
    float bd = (sqrt(d2) - sqrt(d1))*.46, hs = h21(id + 2.7), ca = textureLod(uStain, mu + cc*.46/vec2(${f(MAP_X * 2)},${f(MAP_Z * 2)}), 0.0).a; float pl = 1.0 - S(.30, .34, ca + .26*(hs - .5)); /* 1 = this plate is still in place */ float loose = S(.06, .26, ca + .20*(hs - .5))*pl;
    float gw = .001 + .013*M3.y*M3.y; float gp = pl*S(gw, gw + max(.007, px), bd); float plate = mix(pl, gp, S(.05,.4,loose)); float hole = mix(S(.16, .34, cq + .16*(M3.x - .5) + .10*(gh - .5)), 1.0 - plate, hd);
    vec3 c0 = gCol*mix(1.0, .84 + .28*h21(id + 9.1), loose*hd); vec2 n0 = gNm + (h22(id + 4.4) - .5)*.34*loose*hd; float r0 = gR, a0 = gAo;
    vec2 e = vec2(.30)/vec2(${f(MAP_X * 2)},${f(MAP_Z * 2)}), g = vec2(texture(uStain, mu + vec2(e.x, 0)).a - texture(uStain, mu - vec2(e.x, 0)).a, texture(uStain, mu + vec2(0, e.y)).a - texture(uStain, mu - vec2(0, e.y)).a);
    tx(3.0, p/1.1, 1.0/1.1); vec3 sl = tA.rgb*vec3(.70,.62,.55)*(.72 + .5*M2.x); float sh = tA.a; vec4 sn = tN; tx(4.0, p/1.0, 1.0); float gk = S(.42,.62, tA.a*.55 + .45*M3.x)*mix(.35, .85, hd); sl = mix(sl, tA.rgb*vec3(.55,.52,.50), gk); sn = mix(sn, tN, gk);
    gCol = sl; gNm = (sn.rg*2.0 - 1.0)*1.35 + g*.85; gR = .97; gAo = sn.a*mix(1.0, .62, S(.25,.75,cq)); /* the bottom sees less sky */
    float rimd = hd*pl; gCol *= 1.0 - .35*rimd; gAo *= 1.0 - .40*rimd; /* dark in the gaps between plates */
    gCol = mix(c0, gCol, hole); gNm = mix(n0, gNm, hole); gR = mix(r0, gR, hole); gAo = mix(a0, gAo, hole); soft = max(soft, hole);
  }
  vec4 st = texture(uStain, mu + (M3.xy - .5)*vec2(.55/${f(MAP_X * 2)}, .55/${f(MAP_Z * 2)}));
  if (st.r + st.g + st.b > .01) { float s = S(.06,.75, st.r + .5*(M3.x - .5)*S(0.,.2,st.r)); gCol = mix(gCol, vec3(.012,.011,.010)*(1.0 + M3.y), s*mix(.94, .60, S(.2,.5,cq))); gCol = mix(gCol, vec3(.46,.42,.36), S(.05,1.0, st.g + .5*(M3.y - .5)*S(0.,.2,st.g))*.72); float wt = S(.10,.55, st.b + .4*(M2.y - .5)*S(0.,.2,st.b)); gCol *= 1.0 - .48*wt; gR = mix(gR, mix(.42, .06, S(.75,1.0,st.b + .5*(M2.x - .5))*(1.0 - soft)), wt); gNm *= 1.0 - .6*wt; }
}
`;
