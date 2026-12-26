'use strict';
// The hero: a player on a floating block island, wearing a real Orbit cape. Plain WebGL, no library.
// Units are skin pixels: the player is 32 tall, a block is 16. window.OrbitScene.start(canvas) -> { wear(cape), stop, go }
window.OrbitScene = (() => {
  // ---------------------------------------------------------------- small maths
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
  const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
  const rotZ = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
  // sx, sy: where the middle of the picture sits (-1..1), so the island can stand right of the text
  const lens = (fov, asp, n, f, sx, sy) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, -sx, -sy, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); };
  const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // ---------------------------------------------------------------- block pictures, drawn here (16x16 each, 9 in a row)
  const SNOW = 0, SIDE = 1, DIRT = 2, STONE = 3, BARK = 4, RINGS = 5, LEAF = 6, GLOW = 7, BULB = 8;
  function blockSheet() {
    const c = document.createElement('canvas'); c.width = 144; c.height = 16;
    const g = c.getContext('2d'), r = rng(7);
    const px = (t, x, y, a, b) => { const k = r(); g.fillStyle = `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join()})`; g.fillRect(t * 16 + x, y, 1, 1); };
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      px(SNOW, x, y, [176, 190, 212], [206, 217, 234]);
      const drip = 3 + ((x * 7 + (x >> 2) * 5) % 4 > 1 ? 1 : 0) + (x % 5 === 2 ? 1 : 0);
      y < drip ? px(SIDE, x, y, [172, 187, 210], [202, 214, 232]) : px(SIDE, x, y, [78, 58, 46], [112, 84, 64]);
      px(DIRT, x, y, [74, 55, 44], [108, 80, 61]);
      const crack = (x + (y >> 1) * 3) % 11 === 0 || (y % 6 === 0 && (x + y) % 5 < 3);
      px(STONE, x, y, crack ? [52, 56, 68] : [78, 83, 98], crack ? [62, 66, 80] : [98, 104, 122]);
      px(BARK, x, y, x % 4 === 0 ? [38, 29, 26] : [62, 47, 38], x % 4 === 0 ? [48, 36, 31] : [82, 62, 48]);
      const ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) | 0;
      px(RINGS, x, y, ring % 2 ? [150, 118, 80] : [120, 92, 62], ring % 2 ? [164, 130, 90] : [134, 104, 70]);
      px(LEAF, x, y, [24, 52, 48], [48, 88, 74]);
      px(BULB, x, y, [255, 206, 112], [255, 232, 168]);
      px(GLOW, x, y, x < 2 || x > 13 || y < 2 || y > 13 ? [70, 52, 34] : [255, 196, 96], x < 2 || x > 13 || y < 2 || y > 13 ? [92, 70, 46] : [255, 236, 176]);
    }
    return c;
  }

  // ---------------------------------------------------------------- the island: [x, y, z] -> block kind
  function island() {
    const m = new Map(), key = (x, y, z) => x + ',' + y + ',' + z, r = rng(41);
    const put = (x, y, z, k) => m.set(key(x, y, z), k);
    const R = 2.55;
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
      const d = Math.hypot(x, z) + (r() - .5) * .5;
      if (d > R) continue;
      const deep = Math.round((1 - d / R) * 3.4 + r() * 1.1);
      for (let y = 0; y >= -deep; y--) put(x, y - 1, z, y === 0 ? 'top' : y > -2 ? DIRT : STONE);
    }
    for (const [x, z] of [[-2, 1], [-1, 2], [-2, 0]]) { put(x, -1, z, DIRT); put(x, 0, z, 'top'); }   // a step for the tree
    put(2, 0, 1, STONE);
    return m;
  }
  // a snowy pine with lights, in small blocks
  function pine(out, X, Y, Z) {
    const s = 2.45, set = new Map(), key = (x, y, z) => x + ',' + y + ',' + z, r = rng(3);
    for (let y = 0; y < 2; y++) set.set(key(0, y, 0), BARK);
    for (const [y, n] of [[2, 3], [3, 3], [4, 2], [5, 2.6], [6, 2], [7, 1.4], [8, 2], [9, 1.4], [10, 1], [11, 1], [12, 0], [13, 0]]) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if (Math.hypot(x, z) <= n + .25) set.set(key(x, y, z), LEAF);
    for (const [k, kind] of set) {
      const [x, y, z] = k.split(',').map(Number), edge = !set.has(key(x + 1, y, z)) || !set.has(key(x - 1, y, z)) || !set.has(key(x, y, z + 1)) || !set.has(key(x, y, z - 1));
      const light = kind === LEAF && edge && y < 12 && r() < .12, bare = !set.has(key(x, y + 1, z));
      cube(out, X + x * s, Y + y * s + s / 2, Z + z * s, s, f => light ? BULB : f === 2 && bare ? SNOW : kind, n => !set.has(key(x + n[0], y + n[1], z + n[2])), () => .72 + .028 * y, light ? .8 : 0);
    }
  }
  // Blocks -> triangles, only the sides you can see, with corner shading. Vertex: position 3, normal 3, picture 2, light 1, glow 1
  const SIDES = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
  function cube(out, cx, cy, cz, s, pick, open, dark, glow) {
    SIDES.forEach(([n, u, v], f) => {
      if (!open(n)) return;
      const t = pick(f), P = [];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const l = dark(n, u, v, a, b);
        P.push([cx + (n[0] + u[0] * a + v[0] * b) * s / 2, cy + (n[1] + u[1] * a + v[1] * b) * s / 2, cz + (n[2] + u[2] * a + v[2] * b) * s / 2, ...n, (t + (a > 0 ? .998 : .002)) / 9, b > 0 ? .02 : .98, l, glow]);
      }
      const o = P[0][8] + P[2][8] > P[1][8] + P[3][8] ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];
      for (const i of o) out.push(...P[i]);
    });
  }
  function islandMesh() {
    const m = island(), out = [], has = (x, y, z) => m.has(x + ',' + y + ',' + z);
    for (const [k, kind] of m) {
      const [x, y, z] = k.split(',').map(Number), bare = !has(x, y + 1, z);
      const pick = f => kind === 'top' ? (bare ? (f === 2 ? SNOW : f === 3 ? DIRT : SIDE) : DIRT) : kind === 'leaf' ? (f === 2 && bare ? SNOW : LEAF) : kind === BARK && (f === 2 || f === 3) ? RINGS : kind;
      cube(out, x * 16, y * 16 + 8, z * 16, 16, pick, n => !has(x + n[0], y + n[1], z + n[2]), (n, u, v, a, b) => {
        const at = (p, q) => has(x + n[0] + u[0] * p + v[0] * q, y + n[1] + u[1] * p + v[1] * q, z + n[2] + u[2] * p + v[2] * q) ? 1 : 0;
        const s1 = at(a, 0), s2 = at(0, b), c = at(a, b);
        return 1 - .2 * (s1 && s2 ? 3 : s1 + s2 + c);
      }, 0);
    }
    pine(out, -30, 16, 14);
    cube(out, -30, 16 + 14 * 2.45 + 1.5, 14, 3.2, () => BULB, () => true, () => 1, 1);
    cube(out, 32, 19.5, 16, 7, () => GLOW, () => true, () => 1, 1);   // the lantern on the stone
    const r = rng(5);   // rocks drifting round the island
    for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283 + r(), d = 54 + r() * 20, s = 2 + r() * 5; cube(out, Math.cos(a) * d, -44 + r() * 44, Math.sin(a) * d, s, f => f === 2 ? SNOW : STONE, () => true, () => 1, 0); }
    return new Float32Array(out);
  }

  // the test lobby: a wide snowy platform with trees and lanterns round it
  function lobbyMesh() {
    const out = [], m = new Set(), r = rng(9), key = (x, z) => x + ',' + z, R = 11;
    for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) if (Math.hypot(x, z) + r() * .8 < R) m.add(key(x, z));
    for (const k of m) {
      const [x, z] = k.split(',').map(Number), rim = Math.hypot(x, z) > R - 2.1 && r() < .22, h = rim ? 1 : 0;
      for (let y = h; y >= -2; y--) cube(out, x * 16, y * 16 - 8, z * 16, 16, f => y === h ? (f === 2 ? SNOW : f === 3 ? DIRT : SIDE) : y > -2 ? DIRT : STONE, n => n[1] ? (n[1] > 0 ? y === h : y === -2) : y > 0 || !m.has(key(x + n[0], z + n[2])), () => 1, 0);
      if (rim && r() < .3) cube(out, x * 16, 19.5, z * 16, 7, () => GLOW, () => true, () => 1, 1);
    }
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + .3, d = 141 + r() * 8; pine(out, Math.cos(a) * d, 0, Math.sin(a) * d); }
    return new Float32Array(out);
  }

  // ---------------------------------------------------------------- a box with a skin on it; same vertex layout
  function skinBox(out, x, y, z, w, h, d, u, v, dw, dh, dd, grow, tw, th) {
    const X = w / 2 + grow, Y = h / 2 + grow, Z = d / 2 + grow;
    const face = (n, a, b, c, e, r) => { // corners: top left, top right, bottom right, bottom left
      const uv = [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]], P = [a, b, c, e];
      for (const i of [0, 1, 2, 0, 2, 3]) out.push(x + P[i][0], y + P[i][1], z + P[i][2], ...n, uv[i][0] / tw, uv[i][1] / th, 1, 0);
    };
    face([0, 0, 1], [-X, Y, Z], [X, Y, Z], [X, -Y, Z], [-X, -Y, Z], [u + dd, v + dd, dw, dh]);
    face([0, 0, -1], [X, Y, -Z], [-X, Y, -Z], [-X, -Y, -Z], [X, -Y, -Z], [u + dd + dw + dd, v + dd, dw, dh]);
    face([1, 0, 0], [X, Y, Z], [X, Y, -Z], [X, -Y, -Z], [X, -Y, Z], [u + dd + dw, v + dd, dd, dh]);
    face([-1, 0, 0], [-X, Y, -Z], [-X, Y, Z], [-X, -Y, Z], [-X, -Y, -Z], [u, v + dd, dd, dh]);
    face([0, 1, 0], [-X, Y, -Z], [X, Y, -Z], [X, Y, Z], [-X, Y, Z], [u + dd, v, dw, dd]);
    face([0, -1, 0], [-X, -Y, Z], [X, -Y, Z], [X, -Y, -Z], [-X, -Y, -Z], [u + dd + dw, v, dw, dd]);
  }
  // name: hinge, box from the hinge, skin and outer layer corners
  const BODY = {
    head: { at: [0, 24, 0], box: [0, 4, 0, 8, 8, 8], skin: [0, 0], over: [32, 0], grow: .5 },
    body: { at: [0, 24, 0], box: [0, -6, 0, 8, 12, 4], skin: [16, 16], over: [16, 32], grow: .25 },
    armR: { at: [-5, 22, 0], box: [-1, -4, 0, 4, 12, 4], skin: [40, 16], over: [40, 32], grow: .25 },
    armL: { at: [5, 22, 0], box: [1, -4, 0, 4, 12, 4], skin: [32, 48], over: [48, 48], grow: .25 },
    legR: { at: [-2, 12, 0], box: [0, -6, 0, 4, 12, 4], skin: [0, 16], over: [0, 32], grow: .25 },
    legL: { at: [2, 12, 0], box: [0, -6, 0, 4, 12, 4], skin: [16, 48], over: [0, 48], grow: .25 },
  };
  // Orbit's baby chick (Pets.java): [box x y z w h d, skin corner], y runs down from 24
  const CHICK = [[-2, 18, -2, 4, 4, 4, 0, 0], [-1, 20, -3, 2, 1, 1, 0, 8], [-1.25, 22, 0, .5, 2, .5, 8, 8], [.75, 22, 0, .5, 2, .5, 8, 8], [-1.75, 23.7, -1.2, 1.5, .3, 1.7, 12, 8], [.25, 23.7, -1.2, 1.5, .3, 1.7, 12, 8], [-2.5, 19.5, -1, .5, 2, 2.5, 16, 0], [2, 19.5, -1, .5, 2, 2.5, 16, 0]];

  // ---------------------------------------------------------------- shaders
  const SKY_V = 'attribute vec2 p;varying vec2 q;void main(){q=p;gl_Position=vec4(p,.9999,1.);}';
  const SKY_F = `precision highp float;varying vec2 q;uniform vec2 res,planet;uniform float t,size,dive;uniform vec3 tint;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}
void main(){
 vec2 uv=vec2(q.x*res.x/res.y,q.y);float y=q.y*.5+.5;
 vec3 c=mix(vec3(.034,.046,.086),vec3(.013,.017,.034),smoothstep(0.,1.,y));
 float cl=fbm(uv*1.3+vec2(t*.006,dive*.2));
 c+=(tint*.075+vec3(.010,.022,.060))*smoothstep(.40,.90,cl)*smoothstep(-1.1,.6,q.x);
 vec2 P=vec2(planet.x*res.x/res.y,planet.y);
 float dg=length(uv-P);c+=tint*.085*exp(-dg*1.25);
 for(int k=0;k<2;k++){float g=k==0?62.:118.;vec2 s=(uv+vec2(t*.0012,dive*(k==0?.10:.05)))*g*.5,i=floor(s);float r=h(i+float(k)*17.);
  if(r>.965){vec2 o=vec2(h(i+3.),h(i+9.))*.6+.2;float d=length(fract(s)-o);c+=vec3(.86,.92,1.)*smoothstep(.13,0.,d)*(.25+.75*h(i+5.))*(.65+.35*sin(t*(1.+2.*h(i))+r*90.));}}
 // the planet: a lit ball with bands, and its ring
 vec2 p=(uv-P)/size;float ca=.947,sa=.321;p=mat2(ca,-sa,sa,ca)*p;
 vec3 L=normalize(vec3(-.62,.55,.42));float d2=dot(p,p),z=-9.;
 float aa=2./(res.y*size);
 if(d2<1.){z=sqrt(1.-d2);vec3 N=vec3(p,z);float lat=N.y+.035*(fbm(vec2(atan(N.x,z)*2.+t*.015,N.y*7.))-.5);
  float b=.5+.5*sin(lat*21.+2.*n(vec2(lat*9.,1.)));vec3 a=mix(vec3(.76,.70,.62),vec3(.95,.92,.86),b);
  a=mix(a,vec3(.62,.50,.42),.55*smoothstep(.55,.8,n(vec2(lat*6.,4.))));
  float df=max(dot(N,L),0.);float sh=0.;
  vec3 rn=normalize(vec3(0.,.955,.297));float k=-dot(N,rn)/dot(L,rn);if(k>0.){float rr=length(N+L*k);sh=smoothstep(1.36,1.42,rr)*(1.-smoothstep(2.12,2.2,rr))*.7;}
  vec3 pc=a*mix(vec3(1.),tint,.22)*(pow(df,.85)*(1.-sh)*.86+.014)+mix(vec3(.5,.7,1.),tint,.5)*.5*pow(1.-z,2.6)*(.06+df);
  c=mix(c,pc,smoothstep(1.,1.-aa*2.,sqrt(d2)));}
 {vec3 rn=normalize(vec3(0.,.955,.297));float rz=-(rn.x*p.x+rn.y*p.y)/rn.z;vec3 R=vec3(p,rz);float rr=length(R);
  if(rr>1.32&&rr<2.26&&(d2>1.||rz>z)){float u=(rr-1.36)/.84;
   float band=.55+.45*n(vec2(u*34.,2.))-.75*smoothstep(.03,0.,abs(u-.58))-.25*smoothstep(.02,0.,abs(u-.24));
   float a=band*smoothstep(-.02,.05,u)*smoothstep(1.02,.93,u);
   float al=dot(R,L);float ax=length(R-L*al);float shade=(al<0.&&ax<1.)?.08:1.;
   c=mix(c,mix(vec3(1.,.80,.52),vec3(.92,.90,.90),u)*.74*shade,clamp(a,0.,1.)*.80);}}
 c+=(h(gl_FragCoord.xy+fract(t))-.5)*.008;
 gl_FragColor=vec4(c,1.);}`;
  const MESH_V = 'attribute vec3 p,n;attribute vec2 u;attribute vec2 l;uniform mat4 vp,m;uniform vec4 cut;varying vec3 N,W;varying vec2 U,A;void main(){vec4 w=m*vec4(p,1.);W=w.xyz;N=mat3(m)*n;U=u*cut.xy+cut.zw;A=l;gl_Position=vp*w;}';
  const MESH_F = `precision mediump float;varying vec3 N,W;varying vec2 U,A;uniform sampler2D tex;uniform vec3 eye,tint,lamp,back;uniform float raw,shade;
void main(){vec4 c=texture2D(tex,U);if(c.a<.5)discard;vec3 n=normalize(N),v=normalize(eye-W);if(raw>.5&&dot(n,v)<0.)n=-n;
 vec3 key=normalize(vec3(-.62,.62,.46));vec3 l=vec3(.20,.24,.36)*(.72+.28*n.y);l+=vec3(.86,.87,.92)*max(dot(n,key),0.);
 vec3 d=lamp-W;float q=dot(d,d);l+=vec3(1.25,.72,.28)*max(dot(n,normalize(d))*.7+.3,0.)*620./(620.+q*1.6);
 vec3 g=back-W;l+=tint*.55*max(dot(n,normalize(g))*.6+.4,0.)*260./(260.+dot(g,g));
 l*=A.x;if(shade>.5&&n.y>.5)l*=1.-.62*smoothstep(12.,3.,length((W.xz)*vec2(.85,1.1)))*step(abs(W.y),1.);
 vec3 o=c.rgb*mix(l,vec3(1.55),A.y);
 if(raw>.5)o=c.rgb*(.90+.55*(max(dot(n,key),0.)-.38))+c.rgb*c.rgb*.18;
 o+=(raw>.5?.0:.34)*mix(vec3(.6,.75,1.),tint,.5)*pow(1.-max(dot(n,v),0.),2.6);
 float f=smoothstep(-22.,-84.,W.y);o=mix(o,vec3(.020,.026,.042),f*.86);
 gl_FragColor=vec4(o,1.);}`;
  const DOT_V = 'attribute vec4 s;uniform mat4 vp;uniform float t,px;varying float a;void main(){vec3 p=s.xyz;float k=.5+s.w;p.y=mod(p.y-t*9.*k,190.)-70.;p.x+=sin(t*.6*k+s.w*40.)*7.;p.z+=cos(t*.5*k+s.w*70.)*7.;gl_Position=vp*vec4(p,1.);gl_PointSize=px*(1.6+s.w*2.2)*170./gl_Position.w;a=smoothstep(-70.,-30.,p.y)*smoothstep(120.,80.,p.y)*(.35+.5*s.w);}';
  const DOT_F = 'precision mediump float;varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(.93,.96,1.,smoothstep(.5,.2,d)*a);}';
  const HALO_V = 'attribute vec2 p;uniform mat4 v,pr;uniform vec3 at;uniform float r;varying vec2 q;void main(){q=p;vec4 c=v*vec4(at,1.);c.xy+=p*r;gl_Position=pr*c;}';
  const HALO_F = 'precision mediump float;varying vec2 q;uniform vec3 tint;uniform float k;void main(){float d=length(q);gl_FragColor=vec4(tint*k*pow(max(1.-d,0.),2.4),1.);}';

  // the jumper in other colours, for the crowd (the first one stays as it is)
  // Liquid glass: the finished picture is copied once and bent through the panels (and a drop that follows the mouse and melts into them)
  const GLASS_V = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const GLASS_F = `precision highp float;uniform sampler2D tex;uniform vec2 res;uniform vec4 box[6];uniform float rad[6];uniform vec3 drop;uniform float px;uniform vec3 tint;
float rr(vec2 p,vec4 b,float r){vec2 q=abs(p-b.xy)-b.zw+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float melt(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float sd(vec2 p){float d=1e5;for(int i=0;i<6;i++){if(box[i].z>0.)d=min(d,rr(p,box[i],rad[i]));}if(drop.z>0.)d=melt(d,length(p-drop.xy)-drop.z,34.*px);return d;}
vec3 at(vec2 p){return texture2D(tex,clamp(p/res,vec2(.001),vec2(.999))).rgb;}
void main(){vec2 p=gl_FragCoord.xy;float d=sd(p);if(d>1.)discard;
 float e=1.2*px;vec2 g=vec2(sd(p+vec2(e,0.))-sd(p-vec2(e,0.)),sd(p+vec2(0.,e))-sd(p-vec2(0.,e)));g=g/max(length(g),1e-4);
 float w=22.*px,k=clamp(1.+d/w,0.,1.),lens=k*k*k;            // thick at the rim, flat in the middle
 vec2 o=-g*lens*46.*px;
 vec3 c=vec3(at(p+o*.86).r,at(p+o).g,at(p+o*1.16).b)*.34;     // the rim splits the light a little
 for(int i=0;i<6;i++){float a=float(i)*1.0472+.4;vec2 s=vec2(cos(a),sin(a))*(2.2+4.5*(1.-lens))*px;c+=at(p+o+s)*.11;}
 float l=dot(g,normalize(vec2(-.55,.83)));
 c+=(1.-c)*(vec3(.075,.082,.10)+tint*.035);
 c+=vec3(1.)*(.10+pow(max(l,0.),3.)*.95+pow(max(-l,0.),4.)*.55)*smoothstep(-2.8*px,-.5*px,d);   // light along the edge
 c+=(1.-c)*pow(max(l,0.),2.)*lens*.30;
 c*=1.-.22*lens*max(-l,0.);
 c*=1.-.16*smoothstep(-7.*px,0.,d)*max(-l,0.);
 gl_FragColor=vec4(c,smoothstep(.8,-.8,d));}`;
  const COATS = [[1, 1, 1], [.22, .62, 1.05], [.25, .85, .42], [1.15, .72, .2], [.62, .32, 1.1], [.2, .8, .82], [.95, .95, 1], [1.1, .42, .72]];
  function modern(i) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(i, 0, 0, 64, i.height * 64 / i.width);
    if (i.height * 2 <= i.width) for (const [x, y, X, Y] of [[0, 16, 16, 48], [40, 16, 32, 48]]) g.drawImage(c, x, y, 16, 16, X, Y, 16, 16);
    return c;
  }
  function start(canvas, opts = {}) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: !!opts.keep });
    if (!gl) return null;
    const prog = (v, f) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const at = {}, un = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; at[n] = gl.getAttribLocation(p, n); }
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; un[n] = gl.getUniformLocation(p, n); }
      return { p, at, un };
    };
    const every = opts.every || 14;   // ms between two pictures
    let sky, mesh, dots, halo, glass = null, shot = null, shotW = 0, shotH = 0;
    try { sky = prog(SKY_V, SKY_F); mesh = prog(MESH_V, MESH_F); dots = prog(DOT_V, DOT_F); halo = prog(HALO_V, HALO_F); if (opts.glass) glass = prog(GLASS_V, GLASS_F); } catch (e) { console.warn('Orbit scene:', e.message); return null; }
    const buf = (d, use = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, use); return { b, n: d.length / 10 }; };
    const tex = (src, soft) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      const f = soft ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

    const quad = buf(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const land = buf(opts.lobby ? lobbyMesh() : islandMesh()), blocks = tex(blockSheet());
    const parts = {};
    for (const [k, b] of Object.entries(BODY)) {
      const o = [], [x, y, z, w, h, d] = b.box;
      skinBox(o, x, y, z, w, h, d, ...b.skin, w, h, d, 0, 64, 64); skinBox(o, x, y, z, w, h, d, ...b.over, w, h, d, b.grow, 64, 64);
      parts[k] = buf(new Float32Array(o));
    }
    const co = []; for (const [x, y, z, w, h, d, u, v] of CHICK) skinBox(co, x + w / 2, 24 - (y + h / 2), -(z + d / 2), w, h, d, u, v, w, h, d, 0, 64, 32);
    const chick = buf(new Float32Array(co));
    const r = rng(11), flakes = new Float32Array(4 * 190);
    for (let i = 0; i < flakes.length; i += 4) { flakes[i] = (r() - .5) * (opts.lobby ? 460 : 300); flakes[i + 1] = r() * 190; flakes[i + 2] = (r() - .5) * (opts.lobby ? 460 : 230); flakes[i + 3] = r(); }
    const flakeBuf = buf(flakes);
    const COLS = 8, ROWS = 20, capeData = new Float32Array(COLS * ROWS * 6 * 10), capeBuf = buf(capeData, gl.DYNAMIC_DRAW);
    const lining = tex((() => { const c = document.createElement('canvas'); c.width = c.height = 2; const g = c.getContext('2d'); g.fillStyle = '#0b0b0e'; g.fillRect(0, 0, 2, 2); return c; })());

    // the lobby: 60 players in three rings, eight coats, every one in another cape
    const crowd = [], coats = []; let capeSheet = null, sheet = null;
    if (opts.lobby) {
      const o = []; skinBox(o, 0, -8, -.5, 10, 16, 1, 0, 0, 10, 16, 1, 0, 22, 17); capeSheet = buf(new Float32Array(o));
      const q = rng(77);
      [[13, 46, 1], [20, 82, -1], [27, 120, 1]].forEach(([n, d, way]) => { for (let i = 0; i < n; i++) crowd.push({ a: (i + q() * .5) / n * 6.283, d: d + (q() - .5) * 15, way, v: (24 + q() * 9) / d, coat: crowd.length % 8, cape: crowd.length * 7 % 24, hop: q() * 9, beat: 7 + q() * 2 }); });
      load('assets/capes/lobby.webp').then(i => { sheet = tex(i, true); }).catch(() => {});
    }
    let skin, bird, cape = null, ask = 0;
    const ready = Promise.all([load(opts.skin || 'steve.png').catch(() => load('steve.png')), load('chick.png')]).then(([a, b]) => {
      skin = tex(modern(a)); bird = tex(b);
      if (opts.lobby) for (let i = 0; i < 8; i++) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(a, 0, 0); const d = g.getImageData(0, 0, 64, 64), k = COATS[i]; for (let j = 0; j < d.data.length; j += 4) { const [x, y, z] = [d.data[j], d.data[j + 1], d.data[j + 2]]; if (i && x > y * 2 && x > z * 2 && x < 225) for (let e = 0; e < 3; e++) d.data[j + e] = Math.min(255, x * k[e]); } g.putImageData(d, 0, 0); coats.push(tex(c)); }
    });

    // ---------------------------------------------------------------- state
    const HOME = opts.home ?? 2.62;
    let before = performance.now(), W = 0, H = 0, yaw = opts.home ?? 2.62, turn = 0, pitch = 0, drag = null, idle = 0, mx = 0, my = 0, ex = 0, ey = 0, on = false, raf = 0, leap = -9, wave = null, dropAt = [0, 0, 0], dropTo = null, VPn = null, t0 = performance.now(), last = t0, gust = 0, sharp = 1, slow = 0, count = 0;
    let tint = [1, .82, .62], want = tint; const lay = { x: .36, y: -.02, dist: 172 };
    function size() {
      const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 1.75, Math.sqrt(1.5e6 / Math.max(1, w * h))) * sharp;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
      W = canvas.width; H = canvas.height;
      const a = w / h;
Object.assign(lay, opts.layout(w, h));
    }
    const bindMesh = b => { gl.bindBuffer(gl.ARRAY_BUFFER, b); const A = mesh.at; [[A.p, 3, 0], [A.n, 3, 12], [A.u, 2, 24], [A.l, 2, 32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, o); }); };
    const draw = (b, m, t) => { gl.bindTexture(gl.TEXTURE_2D, t); bindMesh(b.b); gl.uniformMatrix4fv(mesh.un.m, false, m); gl.drawArrays(gl.TRIANGLES, 0, b.n); };

    // the cape: a hanging sheet, worked out each frame; frame = which picture of the moving cape
    function capeMesh(t, frame, rows, back) {
      const pt = [], dz = 1 / ROWS;
      let y = 0, z = 0; const line = [[0, 0]];
      for (let i = 0; i < ROWS; i++) { const v = i * dz, a = .16 + .13 * v + (.05 + .13 * v + gust * .25 * v) * Math.sin(t * 1.9 - v * 4.2) + .05 * Math.sin(t * 3.7 - v * 7) + gust * .5; y -= Math.cos(a) * 16 * dz; z -= Math.sin(a) * 16 * dz; line.push([y, z]); }
      for (let i = 0; i <= ROWS; i++) { const v = i * dz; for (let j = 0; j <= COLS; j++) { const x = 5 - j / COLS * 10; pt.push([x, line[i][0], line[i][1] - .55 * v * Math.sin(x * .62 + t * 1.3 + v * 2.4) + (back ? .35 : 0)]); } }
      const at = (i, j) => pt[Math.max(0, Math.min(ROWS, i)) * (COLS + 1) + Math.max(0, Math.min(COLS, j))];
      const fu = frame % 8 / 8, fv = Math.floor(frame / 8) / rows, e = .0016; let o = 0;
      for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) for (const [a, b] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
        const p = at(i + a, j + b), l = at(i + a, j + b - 1), g = at(i + a, j + b + 1), u = at(i + a - 1, j + b), d = at(i + a + 1, j + b);
        const gx = [g[0] - l[0], g[1] - l[1], g[2] - l[2]], gy = [d[0] - u[0], d[1] - u[1], d[2] - u[2]];
        let nx = gx[1] * gy[2] - gx[2] * gy[1], ny = gx[2] * gy[0] - gx[0] * gy[2], nz = gx[0] * gy[1] - gx[1] * gy[0]; const k = 1 / (Math.hypot(nx, ny, nz) || 1);
        capeData.set([p[0], p[1], p[2], nx * k, ny * k, nz * k, fu + e + (j + b) / COLS * (1 / 8 - 2 * e), fv + e + (i + a) / ROWS * (1 / rows - 2 * e), 1, 0], o); o += 10;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, capeBuf.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, capeData);
    }

    function frame(now) {
      raf = 0; if (!on) return;
      if (now - last < every && !drag) { raf = requestAnimationFrame(frame); return; }
      const L = opts.lobby;
      const dt = Math.min(.05, (now - last) / 1000), t = opts.time ?? (now - t0) / 1000; last = now;
      if (!W) size();
      // a slow graphics card: fewer pixels, in steps
      slow += Math.min(200, now - before - every + 14); before = now; if (++count === 15) { if (slow / 15 > 22 && sharp > .4) { sharp = Math.max(.4, sharp - .2); size(); } slow = count = 0; }
      if (!drag && !L) { yaw += turn * dt; turn *= Math.pow(.06, dt); idle += dt; if (idle > 2.5 && !opts.calm) { const home = HOME + Math.round((yaw - HOME) / 6.2832) * 6.2832; yaw += (home - yaw) * Math.min(1, dt * .7); } pitch += (0 - pitch) * Math.min(1, dt); }
      gust += (Math.min(.9, Math.abs(turn) * .09) - gust) * Math.min(1, dt * 5);
      ex += (mx - ex) * Math.min(1, dt * 3); ey += (my - ey) * Math.min(1, dt * 3);
      tint = tint.map((v, i) => v + (want[i] - v) * Math.min(1, dt * 3));
      const dive = L ? 0 : Math.min(1, Math.max(0, 0)), round = Math.min(1, Math.max(0, (t % 18 - 11) / 5)), sway = Math.sin(t * .32) * .16, face = L ? 0 : yaw - 2.62 + Math.sin(t * .32) * .2 + (opts.calm ? 0 : round * round * (3 - 2 * round) * 6.2832),   // now and then one slow turn, so you see the front too
         bob = Math.sin(t * .8) * 1.3, air = clampT((t - leap) / 1.05), up = air < 1 ? Math.sin(air * Math.PI) : 0;
      const P = L ? lens(.40, W / H, 20, 1400, 0, W / H < 1.2 ? 0 : -.04) : lens(.52, W / H, 10, 900, lay.x, lay.y - dive * .25);
      const V = L ? mul(mul(move(0, 4, W / H < 1.2 ? -760 : -500), rotX(.42 + ey * .04)), rotY(t * .05 + ex * .15)) : mul(mul(move(0, -13 + bob, -lay.dist - dive * 60), rotX(.17 + ey * .05 + pitch + dive * .22)), rotY(ex * .10));
      const VP = VPn = mul(P, V), world = L ? move(0, 0, 0) : rotY(2.62 + sway), still = mul(world, rotY(face)), flip = air < 1 ? air * air * (3 - 2 * air) * 6.2832 : 0,
        body = up ? mul(mul(still, move(0, up * 24 + 15, 0)), mul(rotX(-flip), move(0, -15, 0))) : still, eye = L ? [0, 200, 460] : [0, 40, lay.dist];
      const inWorld = (x, y, z, m = world) => { return [m[0] * x + m[4] * y + m[8] * z, y, m[2] * x + m[6] * y + m[10] * z]; };

      gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      gl.useProgram(sky.p); gl.bindBuffer(gl.ARRAY_BUFFER, quad.b); gl.enableVertexAttribArray(sky.at.p); gl.vertexAttribPointer(sky.at.p, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(sky.un.res, W, H); gl.uniform1f(sky.un.t, t); gl.uniform3fv(sky.un.tint, tint); gl.uniform1f(sky.un.dive, dive);
      gl.uniform2f(sky.un.planet, L ? .62 : lay.px + ex * .012, L ? 1.05 : lay.py + ey * .012 + dive * .18); gl.uniform1f(sky.un.size, L ? .62 : lay.size); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const backAt = inWorld(0, 15, -9, body);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(halo.p); gl.bindBuffer(gl.ARRAY_BUFFER, quad.b); gl.enableVertexAttribArray(halo.at.p); gl.vertexAttribPointer(halo.at.p, 2, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(halo.un.v, false, V); gl.uniformMatrix4fv(halo.un.pr, false, P); gl.uniform3fv(halo.un.at, backAt); gl.uniform1f(halo.un.r, 74); gl.uniform3fv(halo.un.tint, tint); gl.uniform1f(halo.un.k, L ? 0 : .17); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.useProgram(mesh.p); const U = mesh.un;
      gl.uniformMatrix4fv(U.vp, false, VP); gl.uniform3fv(U.eye, eye); gl.uniform3fv(U.tint, tint); gl.uniform3fv(U.lamp, inWorld(32, 25, 16)); gl.uniform3fv(U.back, inWorld(0, 14, -13, body));
      gl.uniform4f(U.cut, 1, 1, 0, 0); gl.uniform1f(U.raw, 0); gl.uniform1f(U.shade, L ? 0 : 1); draw(land, world, blocks); gl.uniform1f(U.shade, 0);
      gl.uniform4f(U.cut, 1, 1, 0, 0);
      if (skin && opts.lobby) {
        for (const c of crowd) {
          const a = c.a + c.way * c.v * t, run = Math.sin(t * c.beat + c.hop), up = Math.max(0, Math.sin(t * 1.7 + c.hop * 3));
          let y = Math.sin(t * .45 + c.hop) > .25 ? up * up * 13 : 0, X = Math.cos(a) * c.d, Z = Math.sin(a) * c.d, spin = null;
          if (wave) { // the ones near the click fly, further ones a moment later
            if (c.wave !== wave) { const s = screen(X, 12, Z), far = Math.hypot(s[0] - wave.x, s[1] - wave.y) / wave.r; c.wave = wave; c.kick = Math.max(0, 1 - far); c.late = far * .28; c.dir = Math.atan2(s[0] - wave.x, s[1] - wave.y); }
            const f = (t - wave.t - c.late) / (.7 + c.kick * .9);
            if (c.kick > .02 && f > 0 && f < 1) { const h = Math.sin(f * Math.PI) * c.kick; y += h * 95; X += Math.sin(c.dir) * h * 34; Z += Math.cos(c.dir) * h * 34; spin = mul(move(0, 15, 0), mul(rotX(f * 6.2832 * (c.kick > .5 ? 2 : 1)), move(0, -15, 0))); }
          }
          let me = mul(world, mul(move(X, y, Z), rotY(-a + (c.way > 0 ? 0 : Math.PI)))); if (spin) me = mul(me, spin);
          for (const k in BODY) { const h = mul(me, move(...BODY[k].at)), sw = k === 'armR' || k === 'legL' ? run : k === 'armL' || k === 'legR' ? -run : 0; draw(parts[k], sw ? mul(h, rotX(sw * .85)) : h, coats[c.coat]); }
          if (sheet) { gl.uniform1f(U.raw, 1); gl.uniform4f(U.cut, 22 / 10 / 8, 17 / 16 / 3, (c.cape % 8 - 1.2) / 8 + .001, ((c.cape >> 3) - 1 / 16) / 3); draw(capeSheet, mul(mul(me, move(0, 24, -2.4)), mul(rotX(.95 + .16 * Math.sin(t * c.beat * 2 + c.hop)), move(0, 0, 0))), sheet); gl.uniform1f(U.raw, 0); gl.uniform4f(U.cut, 1, 1, 0, 0); }
        }
      } else if (skin) {
        const me = body, breathe = Math.sin(t * 1.6) * .03, walk = Math.sin(t * 1.1) * .05;
        const pose = { head: mul(rotY(Math.sin(t * .4) * .22 + ex * .2), rotX(breathe * .6 - .04)), body: null, armR: mul(rotX(walk), rotZ(-.07 - breathe)), armL: mul(rotX(-walk), rotZ(.07 + breathe)), legR: rotX(-.03), legL: rotX(.03) };
        for (const [k, b] of Object.entries(BODY)) { const h = mul(me, move(...b.at)); draw(parts[k], pose[k] ? mul(h, pose[k]) : h, skin); }
        const hop = Math.max(0, Math.sin(t * 2.4)) * (Math.sin(t * .5) > .6 ? 1.1 : 0);
        if (opts.pet) draw(chick, mul(mul(mul(me, move(6.2, 24.2 + hop, 0)), rotY(.35 + Math.sin(t * .7) * .3)), new Float32Array([1.15, 0, 0, 0, 0, 1.15, 0, 0, 0, 0, 1.15, 0, 0, 0, 0, 1])), bird);
        if (cape) {
          const hang = mul(me, move(0, 24.1, -2.45)), n = cape.rows * 8, f = Math.floor(t * 14) % n;
          gl.uniform1f(U.raw, 1); capeMesh(t, f, cape.rows, false); draw(capeBuf, hang, cape.tex);
          gl.uniform1f(U.raw, 0); capeMesh(t, 0, 1, true); draw(capeBuf, hang, lining);
        }
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.useProgram(dots.p); gl.bindBuffer(gl.ARRAY_BUFFER, flakeBuf.b); gl.enableVertexAttribArray(dots.at.s); gl.vertexAttribPointer(dots.at.s, 4, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(dots.un.vp, false, VP); gl.uniform1f(dots.un.t, t); gl.uniform1f(dots.un.px, H / 900); gl.drawArrays(gl.POINTS, 0, flakes.length / 4); gl.depthMask(true);
      if (glass) {
        const box = canvas.getBoundingClientRect(), k = W / box.width, B = new Float32Array(24), R = new Float32Array(6); let n = 0;
        for (const e of opts.glass) { const b = e.getBoundingClientRect(); if (n > 5 || !b.width || b.bottom < box.top || b.top > box.bottom || (e.id === 'nav' && innerWidth <= 960)) continue; B.set([(b.left + b.width / 2 - box.left) * k, H - (b.top + b.height / 2 - box.top) * k, b.width / 2 * k, b.height / 2 * k], n * 4); R[n++] = Math.min(+e.dataset.glass || 16, b.height / 2, b.width / 2) * k; }
        // the drop: lags behind the mouse, stretches away when it leaves
        if (dropTo) { const f = Math.min(1, dt * 11); dropAt[0] += (dropTo[0] - dropAt[0]) * f; dropAt[1] += (dropTo[1] - dropAt[1]) * f; } dropAt[2] += ((dropTo ? 42 : 0) - dropAt[2]) * Math.min(1, dt * 7);
        if (n || dropAt[2] > .5) {
          if (!shot) { shot = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shot); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); }
          gl.bindTexture(gl.TEXTURE_2D, shot);
          if (shotW !== W || shotH !== H) { gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, W, H, 0); shotW = W; shotH = H; } else gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
          gl.disable(gl.DEPTH_TEST); gl.useProgram(glass.p); gl.bindBuffer(gl.ARRAY_BUFFER, quad.b); gl.enableVertexAttribArray(glass.at.p); gl.vertexAttribPointer(glass.at.p, 2, gl.FLOAT, false, 0, 0);
          const u = glass.un; gl.uniform2f(u.res, W, H); gl.uniform4fv(u['box[0]'], B); gl.uniform1fv(u['rad[0]'], R); gl.uniform3f(u.drop, (dropAt[0] - box.left) * k, H - (dropAt[1] - box.top) * k, dropAt[2] > .5 ? dropAt[2] * k : 0); gl.uniform1f(u.px, k); gl.uniform3fv(u.tint, tint);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disableVertexAttribArray(glass.at.p); gl.enable(gl.DEPTH_TEST);
        }
      }
      for (const p of [mesh, sky, halo, dots]) for (const a of Object.values(p.at)) gl.disableVertexAttribArray(a);
      if (!opts.calm) raf = requestAnimationFrame(frame);
    }
    const clampT = v => Math.min(1, Math.max(0, v));
    const screen = (x, y, z) => { const m = VPn, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w * W / H, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w]; };
    const clock = () => (performance.now() - t0) / 1000;
    const kick = () => { if (on && !raf) { last = before = performance.now(); raf = requestAnimationFrame(frame); } };

    // ---------------------------------------------------------------- drag to spin (sideways only on touch, so the page still scrolls)
    const pad = opts.pad || canvas;
    let press = [0, 0];
    if (opts.lobby) canvas.addEventListener('click', e => { const b = canvas.getBoundingClientRect(); wave = { x: ((e.clientX - b.left) / b.width * 2 - 1) * b.width / b.height, y: 1 - (e.clientY - b.top) / b.height * 2, r: .75, t: clock() }; });
    if (!opts.lobby) {
    pad.addEventListener('pointerdown', e => { if (e.button) return; press = [e.clientX, e.clientY]; drag = { x: e.clientX, y: e.clientY, t: e.timeStamp }; turn = 0; idle = 0; pad.setPointerCapture(e.pointerId); pad.classList.add('dragging'); });
    pad.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(8, e.timeStamp - drag.t) / 1000; yaw += dx * .0105; turn = turn * .6 + dx * .0105 / dt * .4; if (e.pointerType === 'mouse') pitch = Math.max(-.22, Math.min(.5, pitch + dy * .003)); drag = { x: e.clientX, y: e.clientY, t: e.timeStamp }; kick(); });
    const drop = e => { if (drag && e.type === 'pointerup' && Math.hypot(e.clientX - press[0], e.clientY - press[1]) < 6 && clock() - leap > 1.05) leap = clock(); drag = null; idle = 0; pad.classList.remove('dragging'); };
    pad.addEventListener('pointerup', drop); pad.addEventListener('pointercancel', drop); pad.addEventListener('lostpointercapture', drop);
    }
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; if (glass) { if (!dropTo) { dropAt[0] = e.clientX; dropAt[1] = e.clientY; } dropTo = e.clientY < canvas.getBoundingClientRect().bottom ? [e.clientX, e.clientY] : null; } } }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { dropTo = null; });
    addEventListener('resize', () => { size(); kick(); });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); on = false; canvas.dispatchEvent(new Event('scene-lost')); });
    size();

    return {
      skin(url) { return load(url).then(i => { skin = tex(modern(i)); kick(); }); },
      ready: ready.then(() => { kick(); }),   // a still picture is drawn again once the skin is here
      wear(c) {   // the picture first, then the change, so nothing blinks; a slower answer to an older click is dropped
        const id = ++ask;
        return load(`assets/capes/${c.id}.webp`).then(i => { if (id !== ask) return; if (cape) gl.deleteTexture(cape.tex); cape = { tex: tex(i, true), rows: c.rows }; want = c.tint; turn += 1.2; idle = 0; kick(); });
      },
      nudge(v) { turn += v; idle = 0; kick(); },
      calm(v) { opts.calm = v; kick(); },
      go() { if (!on) { on = true; size(); kick(); } },
      stop() { on = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
      draw() { on = true; frame(performance.now()); },
    };
  }
  return { start };
})();
