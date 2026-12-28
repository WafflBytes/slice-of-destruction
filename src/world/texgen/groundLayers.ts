import type { LayerDef } from './layers.ts';

/** Ground detail layers. Alpha holds a normalised height (0..1) that the ground shader uses for wear and blending. */
export const enum G { Asphalt, Concrete, Grass, Soil, Gravel, Pavers, Cracks, Mulch }

/** Overlapping thin blades/chips seen from above: LAYERS layers on grids of PER cells, half size HS (cells). Sets best, bq, be, bl. */
const STROKES = (layers: number, per: string, hs: string) => /* glsl */`
  float best = -1.; vec4 bq = vec4(0.), bz = vec4(0.); vec2 bl = vec2(0.); float be = 0.;
  for (int l = 0; l < ${layers}; l++){ vec2 per = v2(${per}); vec2 p = uv*per, i = floor(p);
    for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++){ vec2 c = i + vec2(xx,yy); vec4 q = rnd(c,per,float(l)*3.+1.), z = rnd(c,per,float(l)*3.+2.); vec2 d = p - c - q.xy; d *= rot(q.z*2.*PI); vec2 hs = ${hs}; d.y += (z.w-.5)*.5*d.x*d.x; float w = hs.y*(1. - .85*abs(d.x/hs.x)); float e = min(hs.x-abs(d.x), w-abs(d.y)); float pr = (q.w + float(l))/${layers}.; if (e > 0. && pr > best){ best = pr; bq = q; bz = z; bl = vec2(d.x/hs.x, d.y/hs.y); be = e/hs.y; } } }
`;

export const GROUND_LAYERS: LayerDef[] = [
  { size: 2, gain: 1, body: /* glsl */`
    vec4 v = voro(uv, v2(150.), 2., 1.), v3 = voro(uv, v2(84.), 5., 1.); vec4 q = rnd(v.zw, v2(150.), 4.), q3 = rnd(v3.zw, v2(84.), 7.); float g = fbm(uv, v2(200.), 2, 3.), m = fbm(uv, v2(5.), 5, 1.), n = fbm(uv, v2(28.), 3, 6.);
    float big = S(.40,.26,v3.x)*step(.55,q3.x), sm = S(.46,.28,v.x)*step(.18,q.x); vec3 bind = vec3(.245,.243,.25)*(1. + .14*g + .10*m); vec3 st = mix(vec3(.34,.335,.33), vec3(.50,.485,.465), q.y*q.y); st = mix(st, vec3(.24,.235,.24), step(.78,q.z)); vec3 sb = mix(vec3(.38,.37,.36), vec3(.56,.54,.51), q3.y*q3.y);
    col = mix(bind, st, sm*.75); col = mix(col, sb, big*.85); col *= 1. + .10*n; float t = max(sm*.6, big); h = 1.6*t*(.6+.4*q.w) + .4*g + .5*m; al = sat(.25 + .55*t + .3*g + .25*n); ao = mix(.72,1.,t); r = mix(.93,.80,t);` },
  { size: 2, gain: 1, body: /* glsl */`
    float br = g1(uv, vec2(3.,300.), 2.)*.6 + g1(uv, vec2(8.,512.), 4.)*.5, m = fbm(uv, v2(4.), 6, 1.), n = fbm(uv, v2(40.), 4, 6.), g = fbm(uv, v2(230.), 2, 3.); vec4 v = voro(uv, v2(70.), 4., 1.); vec4 q = rnd(v.zw, v2(70.), 8.); float pit = S(.16,.08,v.x)*step(.93,q.x), sp = rnd(floor(uv*700.), v2(700.), 5.).x;
    col = vec3(.665,.645,.605)*(1. + .10*m + .07*n + .05*g + .025*br); col *= .95 + .09*sp; col = mix(col, vec3(.45,.42,.38), S(.35,.15,v.x)*step(.93,q.y)*.6); col *= 1. - .35*pit; h = .35*br + .8*m + .5*n + .3*g - 1.6*pit; al = sat(.5 + .5*n + .4*g); r = .90; ao = 1. - .3*pit;` },
  { size: 1.9, gain: .55, cav: .35, body: /* glsl */`${STROKES(4, 'float(34 + l*7)', 'vec2(.95, .085 + .05*z.y)')}
    float m = fbm(uv, v2(6.), 5, 3.), g = fbm(uv, v2(120.), 2, 6.); float t = best < 0. ? 0. : .18 + .82*best; vec3 a = mix(vec3(.30,.36,.17), vec3(.62,.70,.36), t); a = mix(a, vec3(.78,.74,.46), step(.90,bq.w*.4 + bz.x*.6)*.75); a = mix(a, vec3(.42,.62,.30), step(bz.z,.25)*.5);
    if (best < 0.) a = vec3(.27,.25,.16); col = a*(.86 + .22*bz.y)*(1. + .10*m + .08*g); col *= 1. - .18*abs(bl.y); h = 16.*t + 3.*m; al = t; ao = mix(.50,1.,t); r = .82;` },
  { size: 2, gain: .9, body: /* glsl */`
    float a = fbm(uv + .02*fbm(uv,v2(9.),3,8.), v2(7.), 7, 1.), g = fbm(uv, v2(130.), 3, 2.); vec4 v = voro(uv, v2(58.), 3., 1.), w = voro(uv + .01*g, v2(26.), 6., 1.); vec4 q = rnd(v.zw, v2(58.), 5.); float pb = S(.42,.25,v.x)*step(.72,q.x); float cl = S(.7,.2,w.x);
    col = mix(vec3(.30,.225,.155), vec3(.46,.36,.255), sat(.5 + .9*a + .25*g)); col *= 1. + .16*g; col = mix(col, mix(vec3(.45,.41,.35), vec3(.62,.57,.49), q.y), pb*.85); h = 9.*a + 1.6*g + 3.*pb + 3.*cl; al = sat(.5 + .6*a + .2*pb); ao = mix(.65,1.,sat(.5+a+.3*cl)); r = .97;` },
  { size: 1.5, gain: .8, body: /* glsl */`
    vec4 v = voroB(uv, v2(62.), 3., .95), w = voro(uv, v2(130.), 6., 1.); vec4 q = rnd(v.zw, v2(62.), 5.), q2 = rnd(w.zw, v2(130.), 5.); float g = fbm(uv, v2(160.), 2, 2.), m = fbm(uv, v2(5.), 4, 4.); float st = S(.03,.22,v.x)*step(.30,q.w);
    vec3 sc = mix(vec3(.60,.53,.43), vec3(.78,.72,.62), q.x); sc = mix(sc, vec3(.52,.49,.46), step(.8,q.y)); vec3 fc = mix(vec3(.52,.45,.36), vec3(.70,.63,.52), q2.x); col = mix(fc*.92, sc, st)*(1. + .08*g + .10*m); h = 5.*st*(.5+.5*q.z)*S(.0,.5,v.x) + 1.2*(1.-w.x) + 2.*m; al = sat(.2 + .7*st); ao = mix(.62,1.,sat(st + .3)); r = .95;` },
  { size: 1.6, gain: .9, body: /* glsl */`
    vec2 p = uv*vec2(8.,16.); float ro = floor(p.y); p.x += .5*mod(ro,2.); vec2 c = floor(p), per = vec2(8.,16.); vec4 q = rnd(c,per,1.), q2 = rnd(c,per,6.); vec2 f = (fract(p)-.5)*vec2(200.,100.); f += 1.2*vec2(g1(uv,v2(30.),3.), g1(uv,v2(30.),4.)); float n = fbm(uv, v2(50.), 4, 7.), g = fbm(uv, v2(180.), 2, 3.); float d = box(f, vec2(96.,46.), 6.) + 1.4*n; float bm = S(1.5,-1.5,d);
    vec3 bc = mix(vec3(.60,.40,.31), vec3(.70,.51,.40), q.x); bc = mix(bc, vec3(.50,.43,.39), step(.76,q.y)); bc *= mix(.86,1.08,q.z)*(1. + .14*n + .08*g); vec3 sc = vec3(.50,.455,.38)*(1. + .2*g); sc = mix(sc, vec3(.33,.38,.20), S(.05,.4, fbm(uv, v2(4.), 4, 9.))*.8); col = mix(sc, bc, bm); h = mix(-5. + 1.*g, (q2.x-.5)*2.4 + dot(f, q2.yz-.5)*.02 + .7*n + .3*g, S(2.5,-4.,d)); al = bm*.8 + .2*n; ao = mix(.6,1.,bm); r = .90;` },
  { size: 6, gain: 1, body: /* glsl */`
    vec2 wu = uv + .012*vec2(fbm(uv,v2(18.),4,12.), fbm(uv,v2(18.),4,15.)) + .03*vec2(fbm(uv,v2(4.),2,2.), fbm(uv,v2(4.),2,5.)); vec4 v = voroB(wu, v2(5.), 9., .95), w = voroB(wu, v2(22.), 4., .95); float n = fbm(uv, v2(6.), 5, 3.), g = fbm(uv, v2(200.), 3, 6.);
    float wd = .5 + .8*S(-.3,.5,n); float c1 = S(5.*wd,1.4*wd, v.x*1200. + 1.5*g), c2 = S(3.2,.8, w.x*272. + 1.5*g)*S(.10,.32, fbm(uv, v2(3.), 4, 19.)); float seal = S(46.,38., v.x*1200. + 8.*fbm(uv,v2(40.),2,8.))*step(.62, rnd(v.zw, v2(5.), 3.).x);
    vec4 b = voro(uv, v2(7.), 21., 1.); vec4 q = rnd(b.zw, v2(7.), 5.); float oil = S(.34 + .1*q.y,.0, b.x + .12*n)*step(.62,q.x);
    col = vec3(max(c1,c2), seal, oil); h = -7.*max(c1,c2) + 1.5*seal; al = 1.; r = .9;` },
  { size: 1.2, gain: .8, cav: .5, body: /* glsl */`${STROKES(3, 'float(13 + l*5)', 'vec2(.9, .22 + .16*z.y)')}
    float g = g1(bl*.5 + bq.xy, vec2(9.,60.), 4.); float t = best < 0. ? 0. : best; col = mix(vec3(.33,.20,.13), vec3(.60,.42,.28), bz.x); col = mix(col, vec3(.70,.57,.42), step(.86,bz.y)); if (best < 0.) col = vec3(.17,.115,.08); col *= (.55 + .55*t)*(1. + .12*g); h = 11.*t; al = t; ao = mix(.45,1.,t); r = .95;` },
];
