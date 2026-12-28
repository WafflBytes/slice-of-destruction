import { Tex, TEX_SCALE } from '../../core/materials.ts';

/**
 * One GLSL body per surface. Colours are authored in sRGB, height h in millimetres, so normals come out at true scale.
 * al is a TINT MASK for opaque layers (1 = takes the palette colour, 0 = keeps its own: mortar, grout, bare wood, chipped metal)
 * and coverage for foliage layers.
 */
export interface LayerDef { body: string; /** metres per repeat */ size: number; /** normal exaggeration */ gain?: number; /** cavity strength */ cav?: number; canvas?: 'books' | 'painting' | 'sign' | 'broad' | 'pine' | 'hedge' | 'flower'; foliage?: boolean }

/** Wood figure: y = ring coordinate, k = knot 0..1, w = 0..1 ring darkness, fb = fibre noise. */
const WOOD = /* glsl */`
  #define WOOD(UV, RINGS, KN, KS, SEED) float y = (UV).y*RINGS + 1.9*fbm(UV, vec2(1.,4.), 2, SEED) + .20*g1(UV, vec2(5.,22.), SEED+1.); float k = 0.0; float kr = 0.0; \
  for (int i = 0; i < KN; i++){ vec4 q = rnd(vec2(float(i),3.), v2(256.), SEED+9.); vec2 d = (UV) - q.xy; d -= round(d); d *= KS*(0.8+0.5*q.z); float e = exp(-dot(d,d)); y += (q.w > .5 ? 1. : -1.)*RINGS*0.075*e*(1.0+0.15*g1(UV, v2(40.), 2.)); float dk = length(d); k = max(k, S(.62,.42,dk)); kr = max(kr, S(.75,.6,dk)*S(.4,.58,dk)); } \
  float w = fract(y); w = S(0.0,0.8,w)*S(1.0,0.9,w); float fb = g1(UV, vec2(9.,380.), SEED+3.)*.6 + g1(UV, vec2(24.,512.), SEED+5.)*.5;
`;

const L: Partial<Record<Tex, LayerDef>> = {};
const def = (t: Tex, body: string, o: Partial<LayerDef> = {}) => { L[t] = { body, size: TEX_SCALE[t], ...o }; };

def(Tex.Plaster, /* glsl */`
  float n = fbm(uv, v2(150.), 3, 1.), m = fbm(uv, v2(5.), 5, 2.), st = g1(uv, vec2(60.,6.), 5.);
  h = .30*S(-.5,.7,n) + .5*m + .05*st; col = vec3(.912,.906,.893)*(1. + .018*m + .012*n); r = .80 + .06*n;`, { gain: 1.3 });

def(Tex.Gypsum, /* glsl */`
  float a = fbm(uv, v2(8.), 6, 1.), g = fbm(uv, v2(70.), 4, 2.), fb = g1(uv + .02*a, vec2(50.,260.), 4.) + .6*g1(uv, vec2(300.,60.), 6.);
  float pit = S(.33,.12, voro(uv, v2(60.), 3., 1.).x) * step(.55, rnd(floor(uv*60.), v2(60.), 8.).x);
  col = mix(vec3(.915,.905,.875), vec3(.80,.79,.755), sat(.45 - .9*g - .5*a)); h = 3.2*a + 1.5*g - 1.4*pit; col *= 1. - .18*pit;
  float pm = fbm(uv, v2(4.), 6, 11.) + .12*fb*.4; float p = S(.30,.33,pm), fr = S(.21,.295,pm)*(1.-p);
  col = mix(col, vec3(.955,.945,.92), fr*.8*(.6+.4*fb)); col = mix(col, vec3(.79,.75,.675) + .045*fb + .05*a, p); h += 1.1*p + .5*fr*fb + .12*p*fb; r = .95;`, { gain: 1.1 });

def(Tex.Siding, /* glsl */`
  float b = uv.y*6., row = floor(b), f = fract(b); vec4 q = rnd(vec2(row,0.), vec2(256.,6.), 2.); q = rnd(vec2(row,7.), v2(256.), 2.);
  row = mod(row, 6.); q = rnd(vec2(row,7.), v2(256.), 2.); vec2 gu = uv + vec2(q.x, q.y);
  float gr = g1(gu, vec2(7.,190.), 3.)*.6 + g1(gu, vec2(22.,420.), 4.)*.4, m = fbm(uv, vec2(3.,6.), 5, 5.);
  float jd = abs(fract(uv.x - q.x + .5) - .5)*1200.;
  h = (1.-f)*11. + .22*gr + .25*m; h -= 3.5*pow(sat(1. - f/.035), 2.);
  float sh = S(.90,1.,f); ao = 1. - .62*sh; col = vec3(.905,.90,.885)*(1. + .035*(q.z-.5) + .02*gr + .03*m); col *= 1. - .30*sh; col *= 1. - .06*S(.25,.0,f)*S(-.2,.5,m);
  float w = S(.60,.66, fbm(uv, vec2(6.,22.), 5, 8.) + .16*S(.14,.0,f) + .10*gr + .16*S(30.,0.,jd));
  col = mix(col, vec3(.60,.53,.45)*(1.+.16*gr), w); h -= .35*w; al = 1. - w;
  float jn = S(1.5,.5,jd); col *= 1. - .6*jn; h -= 3.*jn; ao *= 1. - .5*jn;
  float nx = abs(fract(uv.x*3. - q.x + .5) - .5)*400., ny = (f - .13)*200.; float nl = length(vec2(nx,ny)); col *= 1. - .20*S(3.4,2.2,nl); h -= .5*S(3.4,1.5,nl);
  float dr = S(.1,.7, g1(uv, vec2(40.,2.), 12.))*S(.1,.6,m+.3); col *= 1. - .035*dr; r = .55 + .08*gr + .3*w;`, { gain: .8 });

def(Tex.Brick, /* glsl */`
  vec2 p = uv*vec2(6.,18.); float row = floor(p.y); p.x += .5*mod(row,2.); vec2 c = floor(p), per = vec2(6.,18.); vec4 q = rnd(c,per,1.), q2 = rnd(c,per,5.);
  vec2 f = (fract(p)-.5)*vec2(200.,66.67); f += 1.3*vec2(g1(uv,v2(30.),3.), g1(uv,v2(30.),4.)); f *= rot((q.w-.5)*.02); f.y += (q2.z-.5)*1.6;
  float rough = fbm(uv, v2(48.), 4, 6.), fine = fbm(uv, v2(170.), 2, 9.);
  float d = box(f, vec2(95.,28.), 3.5) + 2.6*rough + 1.0*fine; vec2 cq = vec2(q2.x > .5 ? 95. : -95., q2.y > .5 ? 28. : -28.); d = max(d, (q2.w > .72 ? 15. : 0.)*(1.+.5*rough) - length(f - cq));
  float bm = S(1.2,-1.2,d), tone = mix(.70,1.,q.x); tone *= q.y > .86 ? .66 : 1.; float pits = S(.36,.16, voro(uv, v2(90.), 7., 1.).x)*step(.72, rnd(floor(uv*90.), v2(90.), 4.).y);
  vec3 bc = vec3(.93,.90,.87)*tone*mix(vec3(1.), q.z > .5 ? vec3(1.03,.97,.92) : vec3(.96,.98,1.03), .9); bc *= 1. + .16*rough + .10*fine; bc *= 1. - .28*pits; bc *= 1. - .16*S(-7.,-.5,d);
  bc = mix(bc, vec3(.93), .16*S(.15,.6, fbm(uv, v2(7.), 4, 21.)));
  vec3 mc = vec3(.79,.785,.77)*(1. + .13*fine + .10*rough + .05*g1(uv,v2(6.),2.)); float mh = -7.5 + 1.0*rough + .5*fine;
  col = mix(mc, bc, bm); h = mix(mh, (q.z-.5)*1.8 + dot(f, q2.xy-.5)*.018 + .9*rough + .35*fine - .9*pits, S(2.2,-3.2,d)); ao = mix(.62 + .1*rough, 1., S(4.,-3.,d)); al = bm; r = mix(.96,.88,bm);`, { gain: .85, cav: 1.2 });

def(Tex.BrickCore, /* glsl */`
  float a = fbm(uv + .03*fbm(uv,v2(9.),3,8.), v2(9.), 6, 1.), g = fbm(uv, v2(90.), 3, 2.); vec4 v = voro(uv + .008*g, v2(56.), 3., 1.); vec4 q = rnd(v.zw, v2(56.), 5.);
  col = mix(vec3(.70,.36,.25), vec3(.54,.25,.17), sat(.5 - a)); col *= 1. + .16*g; float s = S(.42,.30,v.x)*step(.62,q.x); vec3 sc = q.y > .6 ? vec3(.80,.62,.48) : q.y > .3 ? vec3(.36,.19,.15) : vec3(.66,.45,.36);
  col = mix(col, sc, s*.5); float hole = S(.36,.2,v.x)*step(q.x,.14); col *= 1. - .55*hole; h = 9.*a + 1.8*g + 1.1*s - 3.5*hole; ao = sat(.80 + .5*a); r = .97;`, { cav: 1.3 });

def(Tex.WoodRaw, WOOD + /* glsl */`
  WOOD(uv, 34., 4, vec2(17.,34.), 3.)
  float m = fbm(uv, vec2(2.,9.), 4, 14.); col = mix(vec3(.875,.74,.545), vec3(.765,.59,.395), w*.75); col *= 1. + .055*fb + .06*m; col = mix(col, vec3(.48,.31,.19), k*.85); col = mix(col, vec3(.40,.25,.15), kr*.7);
  float spl = S(.55,.8, g1(uv, vec2(5.,150.), 21.)); col *= 1. - .22*spl; float saw = g1(uv, vec2(190.,3.), 17.); h = .35*fb - .35*w - .6*spl + .25*k + .10*saw; col *= 1. + .015*saw; r = .86 - .1*k;`, { gain: 1.2 });

def(Tex.WoodFine, WOOD + /* glsl */`
  WOOD(uv, 24., 2, vec2(7.,24.), 6.)
  k *= .35; float m = fbm(uv, vec2(2.,6.), 4, 14.), pore = S(.42,.8, g1(uv, vec2(22.,330.), 31.))*(.4 + .6*w);
  col = mix(vec3(.935,.915,.885), vec3(.735,.69,.63), w*.72); col *= 1. + .05*fb + .07*m; col *= 1. - .26*pore; col *= 1. - .35*k; h = .06*fb - .22*pore - .05*w; r = .40 + .16*pore + .05*m + .04*w;`, { gain: 1.2 });

def(Tex.WoodFloor, WOOD + /* glsl */`
  float ro = floor(uv.y*12.), fy = fract(uv.y*12.); vec4 rq = rnd(vec2(ro,1.), vec2(256.), 4.); float px = uv.x*2. + rq.x; vec2 id = vec2(mod(floor(px),2.), ro); vec4 q = rnd(id, v2(256.), 9.); float fx = fract(px);
  vec2 gu = vec2(uv.x + q.x, uv.y*.8 + q.y); { vec2 g2 = vec2(uv.x + q.x, uv.y + q.y); gu = g2; }
  WOOD(gu, 30., 3, vec2(16.,60.), 5.)
  float ex = min(fx,1.-fx)*800., ey = min(fy,1.-fy)*133.3, e = min(ex,ey); float m = fbm(gu, vec2(3.,8.), 4, 14.), pore = S(.45,.85, g1(gu, vec2(26.,420.), 31.));
  float tone = mix(.72,1.,q.z)*(q.w > .85 ? .86 : 1.); col = mix(vec3(.93,.90,.865), vec3(.72,.665,.60), w*.7)*tone; col *= mix(vec3(1.), q.w > .5 ? vec3(1.02,.985,.94) : vec3(.985,1.,1.02), .8); col *= 1. + .055*fb + .07*m; col *= 1. - .2*pore; col = mix(col, col*.42, k*.8);
  float gp = S(1.3,.45,e); col *= 1. - .80*gp; ao = 1. - .5*S(3.,.5,e); h = -1.5*pow(sat(1.-e/3.4),2.) - 1.2*gp + .07*fb - .15*pore - .05*w + (q.y-.5)*.35; float sc = S(.8,.95, g1(uv*rot(0.), vec2(9.,130.), 41.)); r = .33 + .12*pore + .10*m + .5*gp + .08*sc;`, { gain: 1.0 });

def(Tex.Plywood, /* glsl */`
  float best = -1.; vec4 bq = vec4(0.); vec2 bl = vec2(0.); float be = 0.;
  for (int l = 0; l < 3; l++){ vec2 per = v2(l == 0 ? 11. : l == 1 ? 15. : 22.); vec2 p = uv*per, i = floor(p);
    for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++){ vec2 c = i + vec2(xx,yy); vec4 q = rnd(c,per,float(l)*3.+1.), z = rnd(c,per,float(l)*3.+2.); vec2 d = p - c - q.xy; d *= rot((q.z-.5)*PI*(z.x > .3 ? .8 : 2.)); vec2 hs = vec2(.92, .24+.18*z.y); hs.x -= .12*z.z*abs(d.y/hs.y);
      float e = min(hs.x-abs(d.x), hs.y-abs(d.y))/per.x*1200.; float pr = q.w + float(l)*.33; if (e > 0. && pr > best){ best = pr; bq = z; bl = d/per.x + z.xy; be = e; } } }
  float fb = g1(bl, vec2(10.,190.), 7.), m = fbm(uv, v2(4.), 4, 3.); vec3 c0 = mix(vec3(.84,.70,.47), vec3(.69,.52,.32), bq.w); c0 = mix(c0, vec3(.90,.79,.57), step(.8,bq.z)*.8); c0 = mix(c0, vec3(.52,.36,.22), step(bq.z,.08)*.7);
  if (best < 0.){ c0 = vec3(.56,.41,.26); be = 0.; } col = c0*(1. + .10*fb + .05*m); col *= mix(.70,1.,S(0.,2.2,be)); h = best*.9 + .12*fb - .5*S(2.,0.,be); r = .72 + .1*fb; ao = mix(.75,1.,S(0.,3.,be));`, { gain: 1.1 });

def(Tex.Shingle, /* glsl */`
  float b = uv.y*12., row = floor(b), f = fract(b); vec4 rq = rnd(vec2(row,2.), vec2(256.,12.), 3.); float ro = mod(row,12.); rq = rnd(vec2(ro,3.), v2(256.), 3.);
  float x = uv.x*5. + .5*mod(ro,2.) + (rq.x-.5)*.18; vec2 id = vec2(mod(floor(x),5.), ro); vec4 q = rnd(id, v2(256.), 6.); float fx = fract(x); float sx = min(fx,1.-fx)*320.;
  float n = fbm(uv, v2(14.), 5, 4.), e = 2.2*g1(uv, vec2(50.,6.), 8.); f = fract(b + e/133.); float g = rnd(floor(uv*640.), v2(640.), 2.).x, g2 = rnd(floor(uv*330.), v2(330.), 7.).y;
  float lam = step(.55, fract(q.w*7.)) * S(.0,.02, abs(fx-.5) - .18 - .1*q.y) ; float slot = S(5.,2.6,sx)*S(1.,.93,f);
  float tone = mix(.66,.93,q.x)*(1. - .16*lam); col = vec3(.90,.885,.87)*tone*(.72 + .34*g*g + .20*g2); col *= 1. + .12*n; col = mix(col, vec3(.95,.93,.90), .5*step(.965,g)); col *= mix(vec3(1.), q.z > .6 ? vec3(1.06,.98,.92) : vec3(.95,1.,1.04), .8);
  float lip = S(.86,1.,f); col *= 1. - .62*lip; col *= 1. - .10*S(.35,.0,f); col *= 1. - .72*slot; h = 6.5*(1.-f) + 1.8*lam + .55*g + .3*g2 + .5*n - 4.*slot - 3.*pow(sat(1.-f/.06),2.); ao = (1.-.55*lip)*(1.-.5*slot); r = .94;`, { gain: .75 });

def(Tex.RoofTile, /* glsl */`
  float b = uv.y*5., ro = mod(floor(b),5.), x = uv.x*8.; vec2 id = vec2(mod(floor(x),8.), ro); vec4 q = rnd(id, v2(256.), 2.), qv = rnd(vec2(mod(floor(x+.5),8.),ro), v2(256.), 12.); float n = fbm(uv, v2(9.), 6, 3.), g = fbm(uv, v2(120.), 2, 5.);
  float f = fract(b + .018*(q.y-.5) + .006*n); float fx = fract(x) - .5; float wd = .40 - .035*f; float t = fx/wd; float barrel = sqrt(max(0.,1.-t*t)); float on = S(1.,.95,abs(t)); float vx = (.5-abs(fx))/(.5-wd+.08);
  h = on > 0. && abs(t) < 1. ? 44.*barrel + 13.*(1.-f) : 9.*(1.-sqrt(max(0.,1.-min(vx,1.)*min(vx,1.)))) + 8.*(1.-f); h -= 9.*pow(sat(1.-f/.035),2.); h += .8*n + .4*g;
  float tone = mix(.70,1.,on > .5 ? q.x : qv.x*.7); tone *= q.z > .86 ? .74 : 1.; col = vec3(.93,.885,.84)*tone*(1. + .10*g + .12*n); col *= mix(vec3(1.), q.w > .5 ? vec3(1.05,.96,.88) : vec3(.96,1.,1.04), .8);
  col = mix(col, vec3(.70,.70,.62), .45*S(.18,.5, fbm(uv, v2(16.), 5, 9.))); float lip = S(.88,1.,f); col *= 1. - .55*lip; float val = S(.70,1.04,abs(t)); col *= 1. - .30*val; ao = (1.-.5*lip)*(1.-.5*val); r = .86;`, { gain: .8, cav: .5 });

def(Tex.Tile, /* glsl */`
  vec2 p = uv*6., c = floor(p), f = (fract(p)-.5)*133.33; vec4 q = rnd(c, v2(6.), 1.); float n = fbm(uv, v2(7.), 5, 2.), g = fbm(uv, v2(200.), 2, 6.); float d = box(f, v2(65.2), 2.6);
  float t = S(.5,-.5,d); col = vec3(.915,.912,.90)*(.955 + .06*q.x)*(1. + .022*n); col = mix(vec3(.66,.645,.615)*(1. + .16*g + .12*n), col, t); h = mix(-1.7 + .3*g, -1.0*pow(sat(1. + d/3.4),2.) + dot(f, q.yz-.5)*.0085 + .05*n, S(.8,-.8,d)); r = mix(.92, .10 + .035*n, t); al = t; ao = mix(.72,1.,S(1.,-2.,d));`, {});

def(Tex.Checker, /* glsl */`
  vec2 p = uv*4., c = floor(p), f = (fract(p)-.5)*200.; vec4 q = rnd(c, v2(4.), 1.); float ck = mod(c.x+c.y,2.); vec2 w = vec2(fbm(uv+q.x,v2(5.),4,2.), fbm(uv+q.y,v2(5.),4,7.)); float vein = S(.80,1.0, ridge(uv + .05*w + q.zw, v2(4.), 4, 5.)*1.05), n = fbm(uv, v2(40.), 4, 6.), m = fbm(uv, v2(4.), 4, 9.);
  col = ck > .5 ? vec3(.885,.875,.845)*(1. + .03*n) - .10*vein : vec3(.125,.122,.128)*(1. + .2*n) + .10*vein; float e = min(100.-abs(f.x), 100.-abs(f.y)); float gp = S(.9,.25,e); col *= 1. - .55*gp; col = mix(col, vec3(.45,.42,.38), .06*S(-.2,.5,m)); float sc = S(.62,.9, g1(uv*mat2(1.,1.,-1.,1.), vec2(5.,110.), 15.)); h = -.5*gp + .04*n + dot(f, q.yz-.5)*.002; r = .24 + .10*S(-.3,.5,m) + .12*sc + .4*gp;`);

def(Tex.Carpet, /* glsl */`
  float m = fbm(uv, v2(4.), 5, 1.); vec2 wu = uv + .004*vec2(fbm(uv,v2(30.),2,5.), fbm(uv,v2(30.),2,8.)); vec4 v = voro(wu, v2(128.), 2., 1.); vec4 q = rnd(v.zw, v2(128.), 4.); float g = g1(uv, v2(400.), 6.);
  float t = 1. - S(.1,.85,v.x); col = vec3(.86,.85,.835)*mix(.70,1.04,t)*(1. + .10*(q.x-.5) + .07*m + .09*g); h = 3.4*t*(.7+.6*q.y) + .4*g + 1.2*m; ao = mix(.55,1.,t); r = 1.;`, { gain: .7 });

def(Tex.Fabric, /* glsl */`
  vec2 wu = uv + .0022*vec2(fbm(uv,v2(12.),3,5.), fbm(uv,v2(12.),3,8.)); vec2 p = wu*88., c = floor(p), f = fract(p); vec4 a = rnd(vec2(c.x,1.),v2(88.),3.), b = rnd(vec2(3.,c.y),v2(88.),9.);
  float ck = mod(c.x+c.y,2.); float wa = sin(PI*f.x)*(.5 + .5*(ck < .5 ? sin(PI*f.y) : -sin(PI*f.y))), we = sin(PI*f.y)*(.5 + .5*(ck < .5 ? -sin(PI*f.x) : sin(PI*f.x)));
  float top = step(we,wa), t = max(wa,we); float fb = top > .5 ? g1(uv, vec2(400.,60.), 4.) : g1(uv, vec2(60.,400.), 5.); float sl = top > .5 ? a.x : b.x, m = fbm(uv, v2(3.), 4, 6.);
  col = vec3(.89,.88,.865)*mix(.58,1.02,S(.1,.9,t))*(.90 + .16*sl)*(1. + .09*fb + .05*m); if (top > .5) col *= vec3(1.015,1.,.975); h = 1.5*t + .12*fb; ao = mix(.6,1.,t); r = .96;`, { gain: .8 });

def(Tex.Leather, /* glsl */`
  vec2 wu = uv + .006*vec2(fbm(uv,v2(14.),3,5.), fbm(uv,v2(14.),3,8.)); vec4 v = voroB(wu, v2(84.), 2., .95); vec4 q = rnd(v.zw, v2(84.), 4.); float t = S(.0,.24,v.x), m = fbm(uv, v2(4.), 5, 1.); float cr = S(.80,.97, ridge(uv + .03*m, v2(5.), 3, 12.)*1.02);
  col = vec3(.90,.89,.875)*(.955 + .05*q.x)*(1. + .05*m)*mix(.84,1.,t); col *= 1. - .14*cr; h = .42*t*(.8+.4*q.y) + .5*m - .7*cr; r = .40 + .14*(1.-t) + .06*m + .12*cr; ao = mix(.85,1.,t);`, { gain: 1.1 });

def(Tex.Metal, /* glsl */`
  float o = fbm(uv, v2(130.), 2, 1.), m = fbm(uv, v2(3.), 5, 2.), sc = 0.; for (int i = 0; i < 3; i++){ float s = float(i)*5.; vec2 u = uv + .01*g1(uv,v2(4.),s); float ln = i == 0 ? g1(u, vec2(3.,260.), 3.+s) : i == 1 ? g1(vec2(u.x+u.y,u.y), vec2(3.,220.), 3.+s) : g1(u, vec2(240.,4.), 3.+s); sc = max(sc, S(.80,.95,ln)); }
  float ch = S(.66,.70, fbm(uv, v2(9.), 6, 11.) + .10*sc); col = vec3(.895,.893,.885)*(1. + .015*o + .025*m); col = mix(col, vec3(.78), sc*.35); col = mix(col, mix(vec3(.50,.50,.50), vec3(.50,.32,.20), S(-.1,.4,o)), ch); al = 1. - ch; h = .05*o + .35*m - .10*sc - .25*ch; r = .34 + .05*o + .18*sc + .35*ch;`, { gain: 1.2 });

def(Tex.Steel, /* glsl */`
  float a = g1(uv, vec2(4.,512.), 1.), b = g1(uv, vec2(11.,300.), 2.), c = g1(uv, vec2(2.,90.), 4.), m = fbm(uv, v2(4.), 5, 3.); float s = .5*a + .35*b + .3*c; col = vec3(.775,.775,.78)*(1. + .055*s + .02*m); h = .035*s; r = .27 + .07*s + .03*m;`, { gain: 1. });

def(Tex.Rust, /* glsl */`
  float a = fbm(uv + .04*fbm(uv,v2(5.),3,8.), v2(6.), 7, 1.), g = fbm(uv, v2(80.), 3, 2.), pit = S(.45,.2, voro(uv + .01*g, v2(48.), 3., 1.).x)*step(.4, rnd(floor(uv*48.), v2(48.), 6.).x); float sc = S(.12,.3,a);
  col = mix(vec3(.38,.235,.17), vec3(.62,.34,.17), sat(.5 + 1.1*a)); col = mix(col, vec3(.76,.47,.24), S(.25,.6, g + .5*a)*.7); col = mix(col, vec3(.27,.205,.185), S(.12,.5,-a)*.8); col = mix(col, vec3(.47,.455,.44), S(.56,.66,-a+.1*g)*.6); col *= 1. + .14*g - .22*pit; h = 1.8*a + .7*g - .6*pit + .5*sc; r = .84 + .1*g - .25*S(.56,.66,-a); ao = 1. - .2*pit;`);

def(Tex.Concrete, /* glsl */`
  float m = fbm(uv, v2(3.), 6, 1.), n = fbm(uv, v2(24.), 5, 2.), g = fbm(uv, v2(220.), 2, 3.), sp = rnd(floor(uv*512.), v2(512.), 5.).x; vec4 v = voro(uv, v2(46.), 4., 1.); vec4 q = rnd(v.zw, v2(46.), 8.); float rad = .05 + .17*q.y*q.y; float hole = S(rad,rad*.6,v.x)*step(.87,q.x);
  vec2 wu = uv + .03*vec2(fbm(uv,v2(6.),4,12.), fbm(uv,v2(6.),4,15.)); float cr = voroB(wu, v2(3.), 9., .9).x*2000./3.; float crk = S(2.6,.7,cr)*S(.05,.25, fbm(uv,v2(4.),3,19.));
  col = vec3(.80,.79,.765)*(1. + .10*m + .065*n + .05*g); col *= .965 + .07*sp; col *= 1. - .45*hole; col *= 1. - .42*crk; col = mix(col, col*vec3(.93,.90,.84), S(.1,.5,-m)); h = .9*m + .6*n + .35*g - 2.6*hole - 1.4*crk; ao = 1. - .4*hole - .35*crk; r = .88 + .05*n;`, { gain: 1. });

def(Tex.Stone, /* glsl */`
  vec2 wu = uv + .016*vec2(fbm(uv,v2(8.),3,5.), fbm(uv,v2(8.),3,8.)); vec4 v = voroB(wu, vec2(6.,9.), 2., .82); vec4 q = rnd(v.zw, vec2(6.,9.), 4.), q2 = rnd(v.zw, vec2(6.,9.), 7.); float a = fbm(uv + q.xy, v2(9.), 6, 1.), g = fbm(uv, v2(110.), 3, 3.), str = g1(uv + q.zw, vec2(5.,60.), 9.);
  float bd = v.x + .035*g + .03*a; float s = S(.045,.105,bd); vec3 sc = q.x < .3 ? vec3(.62,.59,.54) : q.x < .55 ? vec3(.71,.64,.53) : q.x < .75 ? vec3(.54,.54,.53) : q.x < .9 ? vec3(.60,.50,.41) : vec3(.74,.71,.65); sc *= mix(.84,1.12,q.y)*(1. + .20*a + .11*g + .06*str); sc = mix(sc, vec3(.50,.52,.38), .35*S(.2,.55, fbm(uv, v2(12.), 5, 14.)));
  vec3 mc = vec3(.72,.70,.655)*(1. + .10*g + .08*a); col = mix(mc, sc, s); float dome = S(.04,.34,bd); h = mix(-1.5 + 1.2*g, 13.*dome + 7.*a + 1.3*g + 1.2*str + (q2.x-.5)*8. + dot(fract(wu*vec2(6.,9.))-.5, q2.yz-.5)*14., s); ao = mix(.6, .82 + .18*dome, s); r = .92;`, { gain: .55, cav: .6 });

def(Tex.Ceramic, /* glsl */`float m = fbm(uv, v2(5.), 4, 1.), g = fbm(uv, v2(200.), 2, 2.); col = vec3(.915,.912,.905)*(1. + .012*m); h = .30*m; r = .09 + .02*g + .03*S(0.,.6,m);`);
def(Tex.Plastic, /* glsl */`float m = fbm(uv, v2(4.), 4, 1.), g = fbm(uv, v2(190.), 2, 2.); float sc = S(.82,.95, g1(vec2(uv.x+uv.y,uv.y), vec2(3.,200.), 5.)); col = vec3(.90,.90,.893)*(1. + .018*m + .012*g); h = .07*g + .25*m - .05*sc; r = .46 + .06*g + .05*m + .1*sc;`, { gain: 1.2 });

def(Tex.Bark, /* glsl */`
  vec2 wu = uv + vec2(.022*fbm(uv,vec2(5.,4.),5,5.), .07*fbm(uv,vec2(6.,3.),3,8.)); vec4 v = voroB(wu, vec2(17.,4.), 2., .95), vb = voroB(wu + .01, vec2(34.,11.), 5., .95); vec4 q = rnd(v.zw, vec2(17.,4.), 4.); float a = fbm(uv, vec2(12.,5.), 6, 1.), fi = fbm(uv + .012*a, vec2(64.,12.), 4, 3.), g = fbm(uv, v2(120.), 3, 6.);
  float p = S(-.01,.26, v.x + .10*fi), p2 = S(.0,.16, vb.x + .06*g); float fl = S(.2,.7, g1(wu, vec2(9.,30.), 12.)); float ht = .72*p*(.75+.4*q.x) + .20*p2*p + .20*fi + .12*a - .10*fl;
  col = mix(vec3(.30,.25,.21), mix(vec3(.46,.395,.33), vec3(.54,.485,.42), q.y), S(.05,.80,ht)); col *= 1. + .26*fi + .16*g; col = mix(col, vec3(.46,.48,.36), .40*S(.16,.5, fbm(uv, vec2(7.,5.), 5, 17.))*p); h = 15.*ht + 1.*g; ao = mix(.5,1.,S(-.05,.6,ht)); r = .96;`, { gain: .75, cav: .5 });

def(Tex.WoodRings, /* glsl */`
  vec2 c = uv - .5; float w1 = fbm(uv, v2(3.), 4, 2.); float d = sqrt(sin(PI*c.x)*sin(PI*c.x) + sin(PI*c.y)*sin(PI*c.y))/PI + .012*w1; float an = atan(c.y,c.x); float y = d*78. + .8*fbm(uv, v2(5.), 3, 6.); float w = fract(y); w = S(0.,.85,w)*S(1.,.92,w); float yr = rnd(vec2(floor(y),2.), v2(256.), 3.).x;
  float fb = fbm(uv, v2(130.), 3, 7.), saw = g1(vec2(uv.x+uv.y*.0, uv.y), vec2(3.,130.), 9.); float rc = 0.; { float s = an/(2.*PI)*22.; float l = g1(vec2(s/22., .5), vec2(22.,1.), 4.); float id = rnd(vec2(floor(s+.5),1.), vec2(22.,256.), 8.).x; rc = S(.9,.0, abs(fract(s+.5)-.5)*d*2.*PI/22.*1000.)*step(.62,id)*S(.02,.06,d)*S(.36*id+.06,.30*id,d); }
  col = mix(vec3(.86,.715,.515), vec3(.69,.505,.32), w*(.55+.45*yr)); col = mix(col, vec3(.66,.47,.30), .55*S(.16,.05,d)); col *= 1. + .07*fb + .035*saw + .05*w1; col = mix(col, vec3(.24,.16,.10), rc*.85); col = mix(col, vec3(.42,.28,.18), S(.012,.006,d)); h = -.25*w + .3*fb + .30*saw - 2.2*rc; r = .88;`, { gain: 1. });

def(Tex.Paper, /* glsl */`
  float m = fbm(uv, v2(4.), 5, 1.), fb = g1(uv, vec2(60.,300.), 2.) + g1(uv, vec2(240.,80.), 3.), co = sin(2.*PI*uv.x*170.); float sp = step(.985, rnd(floor(uv*400.), v2(400.), 5.).x); col = vec3(.885,.872,.845)*(1. + .03*m + .022*fb + .008*co); col *= 1. - .16*sp; float cr = S(.86,.98, ridge(uv, v2(4.), 3, 12.)*1.02); col *= 1. - .05*cr; h = .09*co + .05*fb + .5*m - .3*cr; r = .84;`, { gain: 1. });

def(Tex.Books, /* glsl */`vec4 a = texture(uCa, uv), b = texture(uCb, uv); float g = fbm(uv, v2(150.), 3, 1.), m = fbm(uv, vec2(12.,4.), 4, 2.); col = a.rgb*(1. + .07*g + .08*m); h = b.r*34. + .15*g; r = .42 + .5*b.g + .06*g; ao = b.b;`, { canvas: 'books', gain: .5, cav: .5 });

def(Tex.Screen, /* glsl */`float m = fbm(uv, v2(4.), 5, 1.), g = fbm(uv, v2(60.), 3, 2.); col = vec3(.075,.08,.09)*(1. + .1*m); h = .05*m; r = .06 + .10*S(.1,.6,m) + .03*S(.1,.6,g);`, { gain: .5 });

def(Tex.Insulation, /* glsl */`
  vec2 w1 = vec2(fbm(uv,v2(5.),4,5.), fbm(uv,v2(5.),4,8.)); vec2 wu = uv + .06*w1; float a = fbm(wu, v2(6.), 6, 1.); float f1 = ridge(wu + .02*w1, v2(18.), 5, 2.), f2 = g1(uv + .03*w1.yx, vec2(30.,260.), 7.) + g1(uv + .03*w1, vec2(260.,30.), 9.); float t = sat(.5 + .8*a + .35*f1);
  col = mix(vec3(.74,.40,.48), vec3(.965,.70,.75), t); col = mix(col, vec3(.99,.84,.86), .30*S(.4,1.1,f2)); col *= 1. + .06*f2; h = 20.*a + 6.*f1 + 1.4*f2; ao = mix(.55,1.,t); r = 1.;`, { gain: .5, cav: .5 });

def(Tex.Wallpaper, /* glsl */`
  float pp = fbm(uv, v2(180.), 2, 1.), m = fbm(uv, v2(3.), 4, 2.); vec2 p = uv*vec2(4.,3.); p.y += .5*mod(floor(p.x),2.); vec2 q = fract(p) - .5; vec2 mm = q*vec2(200.,266.7);
  float og = 1e3; { float xx = abs(q.x); float wv = .5*(.5 + .5*cos(2.*PI*q.y)); og = min(abs(xx - (.5-wv)), 1.)*200./sqrt(1. + pow(PI*.5*sin(2.*PI*q.y)*200./266.7*1.,2.)); }
  float rr = length(mm), an = atan(mm.y,mm.x); float pet = rr - (30. + 13.*cos(an*6.)); float pet2 = rr - (15. + 5.*cos(an*6. + PI)); float core = rr - 5.5; vec2 lm = vec2(abs(mm.x), mm.y); vec2 l1 = (lm - vec2(26.,-58.))*rot(-.75); float leaf = length(l1*vec2(1.,2.6)) - 25.; vec2 l2 = (lm - vec2(20.,62.))*rot(.95); leaf = min(leaf, length(l2*vec2(1.,2.8)) - 20.); float stem = max(abs(mm.x) - 1.3, abs(mm.y) - 92.);
  float bud = length((mm - vec2(0.,96.))*vec2(1.,.62)) - 9.;
  #define E(d) S(.8,-.8,d)
  float mo = max(max(E(pet)*(1.-E(pet2+0.)) , E(core)), max(E(leaf), max(E(stem), E(bud)))); float ln = max(E(og - 2.2), 0.)*(1.-E(pet-4.)); float vein = E(abs(l1.y)-.8)*E(leaf); mo *= 1. - .6*vein; float t = max(mo, ln*.8);
  col = mix(vec3(.915,.905,.88), vec3(.735,.715,.675), t)*(1. + .015*pp + .02*m); h = .16*t + .07*pp; r = mix(.78,.52,t);`, { gain: 1.4 });

def(Tex.Stucco, /* glsl */`
  float m = fbm(uv, v2(4.), 5, 1.), n = fbm(uv, v2(34.), 5, 2.), g = fbm(uv, v2(200.), 2, 6.); vec4 v = voro(uv + .006*n, v2(110.), 3., 1.); vec4 q = rnd(v.zw, v2(110.), 5.); float lum = S(.62,.12,v.x)*step(.3,q.x); float ht = 1.5*lum*q.y + 1.8*n + .4*g;
  col = vec3(.895,.885,.86)*(1. + .035*m + .06*n + .03*g); col *= mix(.92,1.02,lum); h = ht + 1.2*m; ao = sat(.86 + .22*n + .12*lum); r = .93;`, { gain: 1.0, cav: 1.2 });

def(Tex.Painting, /* glsl */`vec4 a = texture(uCa, uv); float b = texture(uCb, uv).r, cv = sin(uv.x*2.*PI*230.)*sin(uv.y*2.*PI*230.), g = fbm(uv, v2(90.), 3, 1.); col = a.rgb*(1. + .025*cv + .04*g); h = 1.8*b + .10*cv; r = .55 + .15*g - .12*b;`, { canvas: 'painting', gain: .9 });
def(Tex.PizzaSign, /* glsl */`vec4 a = texture(uCa, uv); float g = fbm(uv, v2(90.), 3, 1.), m = fbm(uv, v2(4.), 5, 2.); col = a.rgb*(1. + .02*g + .03*m); h = 1.5*texture(uCb, uv).r + .08*g; r = .34 + .06*g + .10*S(0.,.6,m);`, { canvas: 'sign', gain: .8 });
def(Tex.Glow, /* glsl */`col = vec3(.96); r = .9;`);

// Foliage cards are written straight from their canvases by bake.ts.
const leaf = '';
def(Tex.LeafBroad, leaf, { canvas: 'broad', foliage: true }); def(Tex.LeafPine, leaf, { canvas: 'pine', foliage: true });
def(Tex.LeafHedge, leaf, { canvas: 'hedge', foliage: true }); def(Tex.Flower, leaf, { canvas: 'flower', foliage: true });

export const LAYERS: LayerDef[] = Array.from({ length: Tex.Count }, (_, i) => L[i as Tex]!);
