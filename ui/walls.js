// Living wallpapers from light layers (2026-12-22). Each scene was modelled for Couch OS and rendered once with every
// light on its own picture (ui/walls/*.avif). Here the lights are added up again on the graphics card for every single
// frame, so light, wind, water, weather and smoke are calculated live: nothing loops and nothing is played back.
// Same handle as Wanderer(), plus use(name). Colour is stored as sqrt(c/(1+c)). Coordinates: 0,0 = top left.
const WALLS = {};
async function Walls(canvas, opt = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let H = opt.height || 1440, W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H;
  const HEAD = `#version 300 es
precision highp float;
uniform float t;uniform vec2 R;uniform sampler2D N,A,B,S0,S1,S2,S3,S4,S5,S6;out vec4 O;
const float AR=1.77778;
float sat(float x){return clamp(x,0.,1.);}
float h1(float p){p=fract(p*.1031);p*=p+33.33;return fract(p*(p+p));}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float n2(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return textureLod(N,(i+f+.5)/256.,0.).r;}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n2(p);p=p*2.03+vec2(17.3,9.1);a*=.5;}return s/.9375;}
float fb2(vec2 p){return (n2(p)*.65+n2(p*2.1+7.7)*.35);}
vec3 dec(vec3 e){e*=e;return e/(1.-min(e,.985));}
vec3 T(sampler2D s,vec2 u){return dec(textureLod(s,u,0.).rgb);}
vec3 G(sampler2D s,vec2 u,float l){return dec(textureLod(s,u,l).rgb);}   // glow: the small copies are blurred once while loading
vec3 tone(vec3 c){c=max(c,0.);c=c*(2.3*c+.03)/(c*(2.1*c+.66)+.14);return pow(c,vec3(1./2.2))*.92;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
// soft specks: q = place (height 1), cells per height, drift per second; brightness in x
float motes(vec2 q,float k,vec2 v,float r,float seed){q=q*k-v*t*k;vec2 i=floor(q),f=q-i;vec2 h=h22(i+seed);vec2 c=.5+.3*vec2(sin(t*(.3+h.x)+h.y*6.3),cos(t*(.25+h.y)+h.x*6.3));float d=length(f-c),z=r*(.4+h.x);return smoothstep(z,0.,d)*step(.62,h.y)*(.25+.75*h1(h.x*91.+h.y*37.))*(.55+.45*sin(t*(.6+h.x)+h.y*40.));}
float flakes(vec2 q,float k,float v,float sway,float r,float seed){q.x+=sway*sin(t*.35+q.y*1.7+seed)+t*.02*v*9.;q=q*k;q.y-=t*v*k;vec2 i=floor(q),f=q-i;vec2 h=h22(i+seed*13.1);vec2 c=.5+.28*vec2(sin(t*(.5+h.x)+h.y*6.3),h.y*2.-1.);float d=length(f-c),z=r*(.5+.7*h.x);return smoothstep(z,z*.25,d)*step(.35,h2(i+seed));}
float rain(vec2 q,float k,float v,float seed){q.x+=q.y*.05;q*=vec2(k,k*.055);float c=floor(q.x);q.y-=t*v*(.8+.4*h1(c+seed))+h1(c*1.7+seed)*31.;float y=floor(q.y);vec2 h=h22(vec2(c,y)+seed);float x=abs(fract(q.x)-.2-.6*h.x),l=fract(q.y);return smoothstep(.055,0.,x)*smoothstep(0.,.25,l)*smoothstep(.62,.45,l)*step(.45,h.y);}
`;
  const VS = `#version 300 es
const vec2 v[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));void main(){gl_Position=vec4(v[gl_VertexID],0,1);}`;
  const MAIN = b => HEAD + b + `
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y)/R,q=vec2((p.x-.5)*AR,p.y-.5);O=vec4(tone(scene(p,q))+(h2(gl_FragCoord.xy+fract(t)*61.)-.5)/255.,1);}`;
  function prog(fs, raw) {
    const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, raw || MAIN(fs)]]) { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); p['s' + k] = o; }
    gl.linkProgram(p); return p;
  }
  const par = gl.getExtension('KHR_parallel_shader_compile'), wait = () => new Promise(r => requestAnimationFrame(r)), nap = () => new Promise(r => setTimeout(r, 12));
  async function linked(p) {
    while (par && !gl.isContextLost() && !gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR)) await nap();
    if (gl.isContextLost()) throw 'gone';
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(p['s' + gl.FRAGMENT_SHADER]) + gl.getProgramInfoLog(p));
    p.u = n => (p[n] === undefined ? (p[n] = gl.getUniformLocation(p, n)) : p[n]);
  }
  gl.bindVertexArray(gl.createVertexArray());
  const noise = gl.createTexture(); { const d = new Uint8Array(65536); let s = 7; for (let i = 0; i < 65536; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s >> 16; }
    gl.bindTexture(gl.TEXTURE_2D, noise); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, d); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
  // the small copies of every light (level 3 and up) get a soft blur once: glow then costs a single look-up per pixel
  const soft = prog(null, `#version 300 es
precision highp float;uniform sampler2D N;uniform float l;uniform vec2 R;out vec4 O;void main(){vec2 u=gl_FragCoord.xy/R;vec3 s=vec3(0);float w=0.;for(int y=-2;y<3;y++)for(int x=-2;x<3;x++){float k=exp(-float(x*x+y*y)*.42);vec3 e=textureLod(N,u+vec2(x,y)/R,l).rgb;e*=e;s+=k*e/(1.-min(e,.985));w+=k;}s/=w;O=vec4(sqrt(s/(1.+s)),1);}`), fbo = gl.createFramebuffer(), tmp = gl.createTexture();
  function soften(x, w, h) {
    gl.useProgram(soft); gl.uniform1i(soft.u('N'), 0); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    for (let l = 3; l < 9; l++) {
      const a = Math.max(1, w >> l), b = Math.max(1, h >> l); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tmp); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, a, b, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tmp, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x); gl.viewport(0, 0, a, b); gl.uniform1f(soft.u('l'), l); gl.uniform2f(soft.u('R'), a, b); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.copyTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, 0, 0, a, b);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // ---------- scenes: loaded when first needed, the last three stay on the graphics card ----------
  const softP = linked(soft); softP.catch(() => {});
  const KEEP = 3, scenes = new Map(); let cur = null, dead = false;
  async function build(name) {
    await softP;
    const d = WALLS[name], p = prog(d.glsl), tex = {};
    const got = d.files.map(f => fetch(`walls/${name}-${f}.avif`).then(r => { if (!r.ok) throw new Error(name + '-' + f + ' missing'); return r.blob(); }).then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })));
    got.forEach(g => g.catch(() => {}));
    try {
      for (let i = 0; i < got.length; i++) {           // one picture per frame, so nothing else on screen stutters
        const b = await got[i]; await (opt.now ? 0 : wait()); if (dead || gl.isContextLost()) throw 'gone';
        const x = tex[d.files[i]] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texStorage2D(gl.TEXTURE_2D, 9, gl.RGBA8, b.width, b.height); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, b); gl.generateMipmap(gl.TEXTURE_2D);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        if (d.files[i] < '9') soften(x, b.width, b.height); b.close();
      }
      await linked(p);
    } catch (e) { for (const k in tex) gl.deleteTexture(tex[k]); gl.deleteProgram(p); throw e; }
    return { name, p, tex, files: d.files, t: opt.t0 ?? 20 };
  }
  async function use(name) {
    let s = scenes.get(name); if (!s) { s = { w: build(name) }; scenes.set(name, s); s.w.catch(() => { if (scenes.get(name) === s) scenes.delete(name); }); }
    const r = await s.w; scenes.delete(name); scenes.set(name, s); s.r = r;
    for (const [k, v] of scenes) { if (scenes.size <= KEEP) break; if (v.r && v.r !== cur && v !== s) { for (const x in v.r.tex) gl.deleteTexture(v.r.tex[x]); gl.deleteProgram(v.r.p); scenes.delete(k); } }
    return r;
  }
  function draw() {
    if (!cur) return; const p = cur.p; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noise); gl.uniform1i(p.u('N'), 0);
    cur.files.forEach((f, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, cur.tex[f]); gl.uniform1i(p.u(f === 'a' ? 'A' : f === 'b' ? 'B' : 'S' + f), 1 + i); });
    gl.activeTexture(gl.TEXTURE0); gl.uniform1f(p.u('t'), cur.t); gl.uniform2f(p.u('R'), W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // even rhythm: every 2nd screen refresh at 120 Hz (every one at 60 Hz); one step less resolution when pictures come late
  const times = [], gaps = []; let speed = opt.speed || 1, raf = 0, last = 0, lastRaf = 0, long = 0, every = 1, tick = 0, lateN = 0, bad = 0, count = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (lastRaf) { gaps.push(now - lastRaf); if (gaps.length >= 40) { const m = gaps.sort((a, b) => a - b)[20]; every = Math.max(1, Math.round(1000 / m / (opt.fps || 60) - .1)); gaps.length = 0; } } lastRaf = now;
    if (++tick % every) return;
    const dt = last ? now - last : 0; last = now; if (dt) { times.push(dt); if (times.length > 600) times.shift(); if (dt > 25) long++; }
    if (cur) cur.t += Math.min(dt, 100) / 1000 * speed; draw(); count++; if (dt > 25) lateN++;
    if (count % 180 === 0) { bad = lateN > 8 ? bad + 1 : 0; if (bad > 1 && H > 1080 && !opt.fixed) { bad = 0; H = Math.max(1080, Math.round(H * .875 / 2) * 2); W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H; draw(); times.length = 0; long = 0; if (opt.onsize) opt.onsize(H); } lateN = 0; }
  }
  function bench(n = 60) { const px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let i = 0; i < 20; i++) draw(); sync(); const a = performance.now(); for (let i = 0; i < n; i++) { cur.t += 1 / 60; draw(); } sync(); return +((performance.now() - a) / n).toFixed(2); }
  return {
    gl, bench, draw, times, prepare: use, async use(name) { cur = await use(name); return this; },
    show(name) { const s = scenes.get(name); if (!s || !s.r) return false; cur = s.r; return true; },   // at once, when it is prepared
    get name() { return cur && cur.name; }, start() { if (!raf) { last = lastRaf = 0; raf = requestAnimationFrame(frame); } }, stop() { cancelAnimationFrame(raf); raf = 0; },
    get running() { return !!raf; }, get height() { return H; }, set speed(v) { speed = v; }, get T() { return cur ? cur.t : 0; }, set T(v) { if (cur) cur.t = v; }, reset() { times.length = 0; long = 0; },
    stats() { const s = [...times].sort((a, b) => a - b), n = s.length; return n ? { fps: +(1000 / (s.reduce((a, b) => a + b) / n)).toFixed(1), median: +s[n >> 1].toFixed(2), p99: +s[Math.floor(n * .99)].toFixed(2), max: +s[n - 1].toFixed(1), late: long, frames: n } : null; },
    destroy() { dead = true; this.stop(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
}
// ---------- the scenes ----------
WALLS.neon = { files: ['0', '1', '2', 'a'], glsl: `
float ring(vec2 g,float s){vec2 i=floor(g),f=g-i;float a=0.;for(int k=0;k<2;k++){float T0=t*.9+h2(i+s+float(k)*7.)*9.,n=floor(T0),u=T0-n;vec2 c=.25+.5*h22(i+n*3.1+s+float(k)*5.);float d=length(f-c);a+=sin((d-u*.42)*70.)*smoothstep(.07,0.,abs(d-u*.42))*(1.-u)*(1.-u);}return a;}
vec3 scene(vec2 p,vec2 q){vec4 a=textureLod(A,p,0.);vec2 u=p;float hz=.585,d=1./max(p.y-hz,.012);vec2 g=vec2((p.x-.457)*AR*d*1.35,d*1.2);
 if(a.b>.01){float w=n2(vec2(g.x*5.,g.y*3.-t*.5))-.5+.6*(n2(vec2(g.x*11.+t*.3,g.y*7.+t*.8))-.5);float r=ring(g*1.6,1.)+ring(g*2.7+3.3,2.);u+=a.b*(vec2(.0030,.0055)*w+vec2(.002,.0035)*r)*sat((p.y-hz)*7.);}
 float beat=exp(-6.*fract(t*.32))+.6*exp(-7.*fract(t*.32-.11));float hum=.96+.04*sin(t*3.1)*sin(t*1.7),dip=1.-.32*step(.965,h1(floor(t*9.)))*step(.8,h1(floor(t*.22)+3.));
 float r=(.80+.26*beat)*hum,v=(.86+.16*sin(t*.23)+.08*sin(t*.61))*mix(1.,dip,.8);
 vec3 red=T(S0,u)*r,vio=T(S1,u)*v,c=red*.92+vio*.95+T(S2,u)*.75;
 vec3 glow=(G(S0,u,5.)+G(S0,u,6.5)*1.2)*r+(G(S1,u,5.)+G(S1,u,6.5)*1.2)*v;c+=glow*.085;
 float f=fbm(vec2(q.x*2.2-t*.030,q.y*3.2+t*.014)),f2=fbm(vec2(q.x*4.+t*.05,q.y*6.+t*.03));vec3 fog=mix(vec3(.075,.018,.12),vec3(.20,.025,.10),sat(.5+q.x))*(.35+1.5*f*f2)+glow*.10;
 c=mix(c,fog,1.-exp(-a.r*a.r*(1.4+1.6*f)));c+=fog*.22*f*smoothstep(.62,.45,abs(p.y-.52)*2.);
 float ra=rain(q,34.,1.9,1.)*.55+rain(q*1.0+.3,62.,1.6,5.)*.4+rain(q+.7,110.,1.3,9.)*.28;c+=ra*(glow*.30+vec3(.045,.022,.06));
 return c*.95;}` };
WALLS.halo = { files: ['0', '1', '2', '3', '4', '5', '6', 'a', 'b'], glsl: `
const vec2 C=vec2(.5505,.3625);
vec3 scene(vec2 p,vec2 q){vec2 u=p;float m=textureLod(A,p,0.).b,k=sat((p.x-.578)*11.);u+=m*k*vec2(.0022*sin(t*1.5-p.x*60.),.0075*sin(t*1.9-p.x*52.+p.y*12.)+.003*sin(t*3.3-p.x*95.));
 vec4 a=textureLod(A,u,0.);float cl=fbm(vec2(q.x*1.1+q.y*.5-t*.018,q.y*1.3+t*.006)),day=.30+.42*smoothstep(.28,.72,cl),g=.80+.16*sin(t*.55)+.07*sin(t*1.31)+.05*sin(t*2.7);
 vec3 sky=vec3(0);if(a.g<.999){sky=mix(vec3(.13,.26,.50),vec3(.50,.60,.72),sat(p.y*1.5));float cc=fbm(vec2(q.x*2.1-t*.012,q.y*3.6)),c2=fbm(vec2(q.x*4.3-t*.02+cc,q.y*7.));sky=mix(sky,vec3(.86,.85,.83),smoothstep(.42,.72,cc*.7+c2*.3))*.75;}
 vec3 c=T(S0,u)*day+T(S2,u)*.62+T(S1,u)*g*.9;c=mix(c,vec3(.42,.47,.55)*(.5+day*.6),a.r*.34);c=c+sky*(1.-a.g);
 float th=.16*sin(t*.11)+.05*sin(t*.37);vec2 e=(p-C)*vec2(AR,1.),b=vec2(0.,.0045*sin(t*.42));float dl=length(e);
 float jit=.010*sin(t*.6+floor(atan(e.y,e.x)*7.)*2.4)*smoothstep(.13,.2,dl);vec2 ru=C+(rot(th)*e*(1.-jit*1.2))/vec2(AR,1.)+b;
 float ra=dl<.34?textureLod(B,ru,0.).r:0.;c=c*(1.-ra)+(ra>.0?T(S3,ru)*(.35+day*.7)+T(S4,ru)*g*(dl<.215&&dl>.16?.30:1.):vec3(0));
 c+=(1.-.8*ra*smoothstep(.155,.17,dl))*vec3(1.,.56,.18)*g*(.22*exp(-abs(dl-.11)*30.)+.10*exp(-dl*5.));
 float an=atan(e.y,e.x),st=n2(vec2(an*9.+t*.05,3.))*n2(vec2(an*23.-t*.08,9.));c+=vec3(1.,.62,.25)*g*st*.55*smoothstep(.10,.14,dl)*exp(-(dl-.1)*7.);
 vec2 dd=vec2(.007*sin(t*.31+p.y*9.+p.x*4.),.013*sin(t*.43+p.x*11.)+.006*sin(t*.23+p.y*7.+2.));vec2 du=p+dd;float da=textureLod(B,du,0.).g;c=c*(1.-da)+T(S5,du)*(.45+day*.9)+T(S6,du)*g;
 vec2 sd=normalize(vec2(-.80,.60));float cr=dot(q-vec2(1.,-.62),vec2(sd.y,-sd.x)),al=dot(q-vec2(1.,-.62),sd);float ry=smoothstep(.42,.85,n2(vec2(cr*7.+t*.045,1.5))*.6+n2(vec2(cr*17.-t*.06,7.))*.4)*smoothstep(0.,.35,al)*smoothstep(1.75,.4,al);c+=vec3(1.,.93,.80)*ry*(.03+.17*day);
 float mo=motes(q,9.,vec2(-.012,.008),.05,1.)+motes(q+3.,16.,vec2(.010,-.006),.07,5.);c+=vec3(1.,.85,.6)*mo*.28*(.3+ry*2.+g*exp(-dl*4.));
 return c*.62;}` };
WALLS.garnet = { files: ['0', '1', '2', '3', '4', 'a'], glsl: `
const vec2 HG=vec2(.7160,-.8136);
vec3 scene(vec2 p,vec2 q){float w=n2(vec2(q.x*2.+q.y*1.2-t*.05,q.y*1.4+t*.03))-.5,w2=n2(vec2(q.x*4.5+q.y*2.6+t*.07,q.y*2.))-.5;vec2 s=p+vec2(.013,.006)*w+vec2(.004,.002)*w2;
 float r=.50+.42*sin(t*.19),l=.50+.42*sin(t*.23+2.1),k=.55+.33*sin(t*.31+4.);
 float sw=.35+1.1*smoothstep(.35,.75,n2(vec2(q.x*1.6+q.y*.9-t*.11,2.)));vec3 e=dec(textureLod(S0,s,0.).rgb);vec3 c=(e.r*r*vec3(.80,.88,1.)+e.g*l*vec3(.72,.80,1.)+e.b*k*vec3(1.,.94,.9)*.8)*sw*.62;
 float th=.017*sin(t*.62)+.006*sin(t*1.03+1.);vec2 d=(p-HG)*vec2(AR,1.);vec2 u=HG+rot(th)*d/vec2(AR,1.);float tw=.05*sin(t*.47);float cx=.5-(-1.)*0.;
 vec2 GM=vec2(.7160,.3387),gu=u;gu.x=GM.x+(u.x-GM.x)/(1.-.018*(1.+sin(t*.47)));
 vec2 su=p+vec2(-.018,.022);su=HG+rot(th)*((su-HG)*vec2(AR,1.))/vec2(AR,1.);c*=1.-.62*textureLod(A,su,4.).b;
 float a=textureLod(A,gu,0.).b;float gl=.55+.45*sin(t*.37),tr=1.+.5*sin(t*.83+gu.y*9.);
 vec3 o=T(S1,gu)*(r+.12)*2.3*tr+T(S2,gu)*(l+.1)*2.6+T(S3,gu)*k*1.8+T(S4,gu)*(.6+gl);float x=dot(o,vec3(.3,.5,.2));
 vec3 bl=vec3(0),bh=bl;if(abs(gu.x-GM.x)<.30){bl=G(S1,gu,3.5)*r+G(S3,gu,3.5)*k+G(S2,gu,3.5)*l;bh=G(S1,gu,5.)*r+G(S3,gu,5.)*k+G(S4,gu,5.)*gl;float ed=smoothstep(.30,.22,abs(gu.x-GM.x));bl*=ed;bh*=ed;}c=c*(1.-a)+o;c+=bl*.10+bh*.14;
 vec2 gd=(gu-GM)*vec2(AR,1.);float gi=length(gd*vec2(1.25,1.));c+=vec3(.55,.006,.02)*(.10+.12*gl)*exp(-gi*7.5);if(gi<.18)c.r*=1.+.35*gl;
 for(int i=0;i<4;i++){float n=floor(t*.33+float(i)*.27),f=fract(t*.33+float(i)*.27);vec2 h=h22(vec2(n,float(i)*7.));float an=h.x*6.283;vec2 z=(gu-GM)*vec2(AR,1.)-vec2(cos(an)*.150,sin(an)*.196)*(.55+.45*step(.4,h.y));float I=pow(sin(f*3.1416),6.);if(I>.01&&dot(z,z)<.006)c+=vec3(1.,.93,.9)*I*(.0000035/(z.x*z.x*z.y*z.y*2200.+.0000045)*.6*exp(-dot(z,z)*3600.)+.7*exp(-dot(z,z)*42000.));}
 c+=vec3(.6,.7,1.)*motes(q,7.,vec2(.006,-.008),.035,2.)*.10;return c;}` };
WALLS.snow = { files: ['0', '1', '2', 'a'], glsl: `
vec3 scene(vec2 p,vec2 q){vec4 a=textureLod(A,p,0.);vec2 u=p;u.y+=a.b*.0011*sin(t*1.7+floor(p.x*8.)*0.+p.x*7.);u.x+=a.b*.0004*sin(t*.9+p.x*5.);a=textureLod(A,u,0.);
 float cl=fbm(vec2(q.x*1.0+q.y*2.2-t*.016,q.y*2.6)),su=.20+.52*smoothstep(.30,.68,cl),wf=.86+.10*n2(vec2(t*2.1,1.))+.08*n2(vec2(t*5.3,4.));
 vec3 sky=vec3(0);if(a.g<.999){vec3 top=vec3(.045,.115,.30),hor=vec3(.60,.52,.52);sky=mix(hor,top,smoothstep(.20,-.06,p.y));float c1=fbm(vec2(q.x*2.-t*.013,q.y*6.)),c2=fbm(vec2(q.x*5.-t*.02,q.y*13.+c1));sky=mix(sky,vec3(.86,.70,.62),smoothstep(.44,.78,c1*.65+c2*.35)*.75);}
 vec3 c=T(S0,u)*su*vec3(1.,.90,.80)+T(S1,u)*vec3(.62,.72,.98)*.62+T(S2,u)*wf*1.25;c+=(G(S2,u,4.)+G(S2,u,5.5))*.16*wf;
 float h=1.-exp(-a.r*2.1);c=mix(c,mix(vec3(.30,.37,.56),vec3(.62,.52,.50),su),h*.62*a.g);c=c+sky*(1.-a.g);
 vec2 sm=p-vec2(.7143,.0734);float hh=-sm.y;if(hh>0.&&abs(sm.x*AR-hh*.9)<.13){float x=sm.x*AR-hh*.9-.05*(n2(vec2(hh*9.-t*.5,1.))-.5)*hh*14.;float wd=.012+hh*.32;float s=smoothstep(wd,0.,abs(x))*(.4+.9*fbm(vec2(x*18.,hh*16.-t*.55)))*smoothstep(0.,.012,hh)*exp(-hh*7.);c=mix(c,vec3(.55,.52,.56),sat(s*.75));}
 if(p.y>.18){float d=1./max(p.y-.13,.03);vec2 g=vec2(q.x*d,d*1.6);float dr=fbm(vec2(g.x*1.6-t*.55,g.y*2.6+t*.10))*n2(vec2(g.x*.5-t*.22,g.y));c+=vec3(.80,.82,.95)*smoothstep(.24,.62,dr)*.22*(.4+su)*smoothstep(.18,.40,p.y)*a.g;}
 float f=flakes(q,20.,.065,.03,.09,2.)*.6+flakes(q,10.,.105,.04,.085,3.)*.8+flakes(q,5.5,.15,.05,.075,4.)*.55+flakes(q,3.,.21,.06,.085,5.)*.28;c+=f*vec3(.80,.84,.95)*(.42+su*.5);
 return c*.60;}` };
WALLS.green = { files: ['0', '1', '2', 'a'], glsl: `
vec3 scene(vec2 p,vec2 q){float g=.55+.75*n2(vec2(q.x*1.1-t*.35,t*.13));float k=0.;vec2 o=vec2(.0021*sin(t*1.05+p.x*31.+p.y*8.)+.0009*sin(t*2.3+p.y*47.+p.x*20.),.0009*sin(t*1.4+p.x*43.))*g;float m=max(textureLod(A,p,0.).b,textureLod(A,p+o,0.).b);vec2 u=p+o*m;vec4 a=textureLod(A,u,0.);
 float cl=n2(vec2(t*.10,2.))*.6+n2(vec2(t*.27,8.))*.4,su=.50+.65*smoothstep(.2,.75,cl);float leaf=.75+.5*n2(vec2(q.x*5.+t*.22,q.y*5.-t*.16));
 vec3 c=T(S0,u)*su*leaf*1.15+T(S1,u)*vec3(.86,1.,.74)*(.50+.22*su)+T(S2,u)*.62;vec3 bl=G(S1,u,5.)+G(S1,u,6.5);c+=bl*vec3(.80,1.,.62)*.07*(.6+su*.6);
 vec2 L=vec2(1.05,-1.35);vec2 e=q-L;float an=atan(e.x,e.y),dl=length(e);float sh=smoothstep(.34,.80,n2(vec2(an*17.+t*.020,1.))*.62+n2(vec2(an*41.-t*.035,5.))*.38);
 float ms=smoothstep(-1.02,-.84,an)*smoothstep(-.40,-.50,an)*smoothstep(.95,1.35,dl)*smoothstep(2.35,1.45,dl);c+=vec3(.86,.95,.52)*sh*ms*su*.21;
 float mo=motes(q,8.,vec2(-.010,.006),.040,1.)+motes(q+5.,14.,vec2(.007,-.005),.055,4.)*.8+motes(q+9.,24.,vec2(-.005,-.007),.07,8.)*.6;c+=vec3(1.,.96,.62)*mo*(.05+sh*ms*1.1)*su;
 for(int i=0;i<3;i++){float fi=float(i),T0=t*.050+fi*.37,n=floor(T0),f=T0-n;vec2 h=h22(vec2(n,fi+3.));vec2 z=q-vec2(-.55+h.x*1.35+.13*sin(f*17.+fi)+f*.10,-.60+f*1.25);z=rot(1.1*sin(f*17.+fi+1.)+h.y*6.)*z;float fl=.45+.55*abs(cos(f*23.+fi));float s=length(z*vec2(1.,2.3/fl))*(1.+clamp(z.x*24.,-.35,.5));c=mix(c,vec3(.20,.30,.05)*(.35+su*.75),smoothstep(.0135,.0115,s));}
 return c*.92;}` };
WALLS.feather = { files: ['0', '1', '2', '3', '4', 'a'], glsl: `
vec4 one(vec2 z,float wh,vec3 l){vec2 c=vec2(wh>.5?.7235:.4430,.500);vec2 u=c+z/vec2(AR,1.);if(abs(z.x)>.17||abs(z.y)>.47)return vec4(0);float a=textureLod(A,u,0.).b;return vec4(T(S3,u)*l.x+T(S4,u)*l.y,a);}
vec3 scene(vec2 p,vec2 q){vec2 E=vec2(.17,.62),e=q-E;float r=length(e),th=.011*sin(t*.52)+.004*sin(t*.93+1.);float tip=smoothstep(.05,.75,p.y-.05);
 vec2 z=E+rot(th)*e;z+=tip*vec2(.0045*sin(t*.80+q.x*7.+q.y*3.),.0028*sin(t*1.05+q.x*9.))+tip*tip*vec2(.0020*sin(t*2.1+q.x*24.),0.);vec2 u=vec2(z.x/AR+.5,z.y+.5);vec4 a=textureLod(A,u,0.);if(u.x>1.)u.x=1.;
 float s1=.35+.95*smoothstep(.30,.75,n2(vec2(q.x*1.5-q.y*.8-t*.13,3.))),g=(.55+.25*sin(t*.21))*s1,lo=.50+.35*sin(t*.17+2.),co=.60+.25*sin(t*.13+4.);
 float f=fbm(vec2(q.x*1.7-t*.022,q.y*2.2+t*.013)),f2=fbm(vec2(q.x*3.6+f*1.6+t*.018,q.y*3.2-t*.03));vec3 bg=vec3(.006,.0045,.004)+vec3(.30,.15,.038)*f*f2*f2*(.20+1.1*smoothstep(-.5,.9,q.x-q.y*.5))*.62+vec3(.007,.010,.020)*f2*f2*smoothstep(.2,-.9,q.x);
 vec3 c=T(S0,u)*g*.72+T(S1,u)*lo*.55+T(S2,u)*co*.80;vec3 bl=G(S0,u,4.5)*g+G(S0,u,6.)*g;c=bg*(1.-a.g)+c*a.g/max(a.g,.001)*a.g;c+=bl*vec3(1.,.72,.36)*.12;
 for(int i=0;i<7;i++){float fi=float(i),sp=.020+.009*h1(fi+2.),T0=t*sp+h1(fi*3.7)*7.,n=floor(T0),v=T0-n;vec2 h=h22(vec2(n,fi*5.+1.));float sc=mix(5.2,2.7,h.y*h.y);vec2 c0=vec2(-.88+h.x*1.75+.16*sin(v*13.+fi*2.),-.72+v*1.45+.03*sin(v*26.+fi));float an=1.35*sin(v*13.+fi*2.+1.1)*.7+h.x*6.3+v*1.4,fl=cos(v*21.+fi*3.)*.26+.74;vec2 w=(q-c0)*sc;if(dot(w,w)>.17)continue;w=rot(an)*w;w.x/=fl;vec4 o=one(w,step(.72,h1(n+fi*9.)),vec3(g*2.2+.25,co*3.2,0.));o.rgb*=1.2-.4*fl;c=c*(1.-o.a)+o.rgb*o.a;}
 float m=motes(q,11.,vec2(-.018,-.022),.045,1.)+motes(q+2.,23.,vec2(-.012,-.030),.075,6.)*.9;c+=vec3(1.,.62,.20)*m*(.15+1.3*f2)*.8;
 return c;}` };
WALLS.eclipse = { files: ['0', '1', 'a'], glsl: `
const vec2 C=vec2(.5526,.3432);const float RR=.1506;
vec3 scene(vec2 p,vec2 q){vec2 u=p;float w=textureLod(A,p,0.).b;float hz=.553,y=max(p.y-hz,.004),d=1./y;
 if(w>.01){float a=n2(vec2(q.x*d*.9+t*.10,d*1.5-t*.42))-.5,b=n2(vec2(q.x*d*2.1-t*.16,d*3.4+t*.75))-.5,c=n2(vec2(q.x*d*4.5,d*7.+t*1.3))-.5;float k=sat(y*9.)*w;u.x+=k*(.0050*a+.0042*b+.002*c);u.y+=k*(.014*a+.012*b+.006*c);u.y=max(u.y,hz+.004);}
 vec4 a=textureLod(A,u,0.);float pu=.86+.10*sin(t*.37)+.05*sin(t*.97);vec3 r=T(S0,u)*pu,e=T(S1,u);
 float sk=sat((a.r-.64)/.35)*(1.-w);float f=fbm(vec2(q.x*1.5-t*.014,q.y*2.4)),f2=fbm(vec2(q.x*3.2+f*2.-t*.022,q.y*5.2+t*.006));e*=mix(1.,.35+1.35*f*.6+1.1*f2*f2,sk)*(.92+.08*sin(t*.21));
 vec3 c=r*.92+e*.80;vec2 z=(p-C)*vec2(AR,1.);float l=length(z)/RR,an=atan(z.y,z.x);
 float st=.45+.9*n2(vec2(an*5.+t*.03,t*.05))*n2(vec2(an*13.-t*.04,4.+t*.07))+.35*n2(vec2(an*31.,t*.11));float co=smoothstep(.98,1.03,l)*exp(-(l-1.)*3.1)*st;c+=vec3(1.,.34,.07)*co*pu*.95*sk+vec3(.85,.10,.03)*exp(-max(l-1.,0.)*1.15)*smoothstep(.98,1.05,l)*.17*sk;
 c+=(G(S0,u,4.)+G(S0,u,5.5)*1.3)*vec3(1.,.60,.30)*.10*pu;
 float bead=max(0.,cos(an+2.3+.10*sin(t*.09)));c+=vec3(1.,.72,.40)*pow(bead,60.)*exp(-abs(l-1.)*13.)*2.2*pu;
 float m=fbm(vec2(q.x*2.6-t*.035,q.y*9.+t*.01));c=mix(c,vec3(.17,.022,.016)+vec3(.20,.07,.02)*exp(-abs(q.x-.10)*3.),sat(exp(-abs(p.y-hz)*19.)*m*1.15));
 float mo=motes(q,8.,vec2(.012,-.020),.035,1.)+motes(q+3.,15.,vec2(.008,-.028),.05,5.)*.9;c+=vec3(1.,.26,.06)*mo*.75;return c*.92;}` };
WALLS.roof = { files: ['0', '1', '2', '3', 'a'], glsl: `
const vec2 CG=vec2(.5673,.5226);
vec3 scene(vec2 p,vec2 q){float sk=smoothstep(.985,1.,textureLod(A,p,0.).r);vec3 c=T(S3,p)*.80;
 float f=fbm(vec2(q.x*1.6-t*.016,q.y*4.2)),f2=fbm(vec2(q.x*3.7-t*.026+f,q.y*9.));float cl=smoothstep(.44,.80,f*.65+f2*.35);c=mix(c,mix(vec3(.050,.075,.20),vec3(.42,.22,.25),sat(p.y*1.7)),cl*.62*sk);
 vec2 sg=p*vec2(AR,1.)*46.,si=floor(sg);vec2 sh=h22(si);float sd=length(sg-si-.2-.6*sh);c+=vec3(.75,.85,1.)*smoothstep(.075,.0,sd)*step(.86,sh.x)*(.55+.45*sin(t*(.7+2.*sh.y)+sh.x*50.))*sk*(1.-cl)*smoothstep(.42,.0,p.y)*.9;
 float wi=floor(texelFetch(A,ivec2(p*vec2(2560.,1440.)),0).b*15.+.5);float a=h1(wi+3.),n=n2(vec2(t*.055+a*90.,a*31.)),on=mix(.22,1.,smoothstep(.34,.42,n));float b=h1(wi+29.),n3=n2(vec2(t*.045+b*70.,b*17.)),o2=mix(.18,1.,smoothstep(.36,.44,n3));
 c+=T(S1,p)*.74*(.94+.06*sin(t*.8+a*9.))*on+T(S2,p)*.72*o2;c+=(G(S1,p,5.)*.9+G(S2,p,5.)*.9)*.11;
 float dr=n2(vec2(t*.23,3.)),em=.62+.75*smoothstep(.45,.85,dr)+.08*sin(t*7.)*n2(vec2(t*3.,1.));vec2 ce=(p-CG)*vec2(AR,1.);float ne=exp(-dot(ce,ce)*160.);c+=T(S0,p)*(1.05+.05*sin(t*.4))*mix(1.,em,smoothstep(.02,.0,length(ce)));c+=vec3(1.,.24,.05)*em*(.55*exp(-dot(ce,ce)*9000.)+.07*ne);
 float h=CG.y-p.y;if(h>0.){float k=smoothstep(0.,.35,h);float bx=.020*sin(h*13.-t*.75)*k+.055*(n2(vec2(h*3.6-t*.21,2.))-.5)*k*2.+h*.13;float x=ce.x-bx,w=.0022+.050*k+.02*h;
  float v=n2(vec2(h*5.-t*.30,7.))-.5,x1=x-w*.8*v,x2=x+w*.7*sin(h*21.-t*1.1+1.);float s=exp(-x1*x1/(w*w*.10+1e-6))*.62+exp(-x2*x2/(w*w*.05+1e-6))*.45+exp(-x*x/(w*w))*.26*k;s*=.45+.95*n2(vec2(x*42.,h*17.-t*.9));s*=exp(-h*2.6)*smoothstep(0.,.006,h);c=mix(c,vec3(.34,.38,.56)+vec3(.45,.20,.07)*exp(-h*9.),sat(s*.60));}
 float T0=t*.011,u=fract(T0);vec2 pl=vec2(-1.+2.*u,-.36-.05*u+.05*h1(floor(T0)));vec2 z=q-pl;float bk=step(.88,fract(t*.83));c+=sk*(vec3(1.,.10,.06)*bk*exp(-dot(z,z)*52000.)*1.6+vec3(.9,.95,1.)*exp(-dot(z,z)*160000.)*.7);
 return c*.95;}` };
WALLS.glade = { files: ['0', '1', 'a'], glsl: `
float dap(vec2 g){vec2 s=vec2(.05*sin(t*.31)+.03*sin(t*.83+g.y),.04*sin(t*.27+1.)+.02*sin(t*.71+g.x));float a=fbm(g*.95+s*1.4+vec2(t*.010,0.)),b=n2(g*2.6+s*4.+11.),c=n2(g*5.5+s*8.+5.);return smoothstep(.50,.66,a*.66+b*.24+c*.10);}
vec3 scene(vec2 p,vec2 q){float z=1./(p.y+.40);vec2 g=vec2(q.x*z*2.1,z*3.6);float gu=n2(vec2(g.x*.55-t*.42,g.y*.6+t*.10)),am=(.25+1.3*gu*gu)*mix(.45,1.,p.y);float fl=textureLod(A,p,0.).b;
 vec2 u=p+am*mix(1.,.8,fl)*vec2(.0030*sin(t*1.5+g.x*5.+g.y*2.)+.0011*sin(t*3.1+g.x*17.),.0010*sin(t*1.9+g.x*7.));
 float d=dap(g),su=.90+.10*sin(t*.17);float ce=exp(-dot((p-vec2(.66,.36))*vec2(1.,1.1),(p-vec2(.66,.36))*vec2(1.,1.1))*3.4);vec3 s=T(S0,u),k=T(S1,u);
 vec3 c=s*(d*(.42+1.25*ce)+.05)*su*vec3(1.,.90,.68)+k*vec3(.55,.80,.95)*.95;c+=G(S0,u,5.)*d*ce*.10;
 vec2 L=vec2(-.75,-1.1),e=q-L;float an=atan(e.x,e.y),dl=length(e),sh=smoothstep(.42,.85,n2(vec2(an*13.+t*.018,2.))*.6+n2(vec2(an*31.-t*.03,6.))*.4)*smoothstep(1.9,.7,dl)*smoothstep(.05,.35,an)*smoothstep(1.25,.8,an);c+=vec3(1.,.86,.50)*sh*.045*su;
 float mo=motes(q,7.,vec2(.012,-.006),.035,1.)+motes(q+4.,13.,vec2(-.008,-.010),.05,3.)+motes(q+8.,22.,vec2(.006,.004),.065,7.)*.7;c+=vec3(1.,.88,.50)*mo*(.10+sh*.9+d*.35*ce);
 for(int i=0;i<2;i++){float f=float(i)*3.7,tt=t*.16+f*5.;vec2 c0=vec2(.24+.42*sin(tt*.83+f)+.10*sin(tt*2.3),-.17+.13*sin(tt*1.21+f*2.)+.035*sin(tt*4.7));vec2 v=vec2(.42*.83*cos(tt*.83+f)+.23*cos(tt*2.3),.157*cos(tt*1.21+f*2.)+.165*cos(tt*4.7));vec2 w=(q-c0)*(44.+f*3.);if(dot(w,w)<4.){w=rot(-atan(v.y,v.x)*.5-1.2)*w;float fp=.22+.78*abs(sin(t*(8.5+f)+.6*sin(t*1.3)));vec2 m=vec2(abs(w.x)/fp,w.y);float up=length((m-vec2(.46,-.20))*mat2(.86,.5,-.5,.86)*vec2(1.,1.65))-.50,lw=length((m-vec2(.34,.36))*vec2(1.,1.12))-.31,b=min(up,lw);float wg=smoothstep(.05,-.03,b),bd=smoothstep(.075,.02,length(w*vec2(1.,.16)));vec3 col=mix(vec3(.62,.68,.95),vec3(.92,.90,.84),step(1.,f))*(.55+.45*fp)*(.75+.25*smoothstep(-.02,-.14,b));c=mix(c,col*(.30+.55*d+.35*ce),wg*.95);c=mix(c,vec3(.02),bd*step(abs(w.y),.42));}}
 return c;}` };
WALLS.veil = { files: [], glsl: `
// silk: folded sheets of fine threads in a slow wind
vec3 sheet(vec2 q,float i){float a=-.42-.16*i*.5+.05*sin(t*.09+i);vec2 z=rot(a)*(q-vec2(.42,-.10));float x=z.x,tt=t*.105+i*7.3;
 float sp=smoothstep(.75,-.95,x);float yc=.10*sin(x*2.1+tt+i)*(.35+sp)+.055*sin(x*4.7-tt*1.4+i*2.)*(.2+sp)+.17*(i-2.)*sp*.7+.03*(i-2.);float wd=(.030+.13*sp+.035*sin(x*3.3+tt*.8+i*1.7)*sp)*(1.+.2*sin(i*5.));
 float s=(z.y-yc)/wd;if(abs(s)>1.18)return vec3(0.,0.,exp(-abs(s)*.95)*(.9)*(.15+sp*.25));float fold=s+.20*sin(s*2.4+x*2.2+tt*.9+i)+.065*sin(s*5.7-x*3.+tt*1.2);
 float th=n2(vec2(fold*46.+i*31.,x*1.3-tt*.35))*.55+n2(vec2(fold*118.+i*17.,x*2.1-tt*.5))*.45;float ed=smoothstep(1.,.80,abs(s)+.16*(n2(vec2(fold*30.+i*9.,x*2.))-.5)*2.*(.4+sp));
 float sl=1.15*cos(s*2.4+x*2.2+tt*.9+i)+.75*cos(s*5.7-x*3.+tt*1.2);float li=pow(sat(.62-.38*sl),2.2);float band=.45+.9*smoothstep(.25,.8,n2(vec2(x*1.9-t*.10+i,i*3.)));
 float I=ed*(.10+.90*smoothstep(.18,.86,th))*(.10+1.25*li)*band;return vec3(I,ed,exp(-abs(s)*.95)*band*(.15+sp*.25));}
float strand(vec2 q,float i){float h=h1(i*3.1),k=h1(i*7.7+2.);float a=-.42+(h-.5)*1.1;vec2 z=rot(a)*(q-vec2(.42,-.10+.10*(k-.5)));float sp=smoothstep(.65,-1.,z.x);float y=z.y-(.17*sin(z.x*(1.6+k*1.8)+t*(.08+.07*h)+i)*(.15+sp)+.030*sin(z.x*7.+t*.3+i*2.)*sp);float w=.0011+.0007*k;if(abs(y)>w*2.)return 0.;return smoothstep(w*1.9,w*.2,abs(y))*smoothstep(1.2,.2,abs(z.x+.35))*(.25+.75*n2(vec2(z.x*2.5-t*.2,i)));}
vec3 scene(vec2 p,vec2 q){float I=0.,g=0.;for(int k=0;k<5;k++){vec3 s=sheet(q,float(k));I=I*(1.-s.y*.62)+s.x;g+=s.z;}for(int k=0;k<16;k++)I+=strand(q,float(k)+1.)*.19;
 float c=I*1.05+g*g*.020+.0035;float v=fbm(q*2.+vec2(-t*.02,t*.01));c+=.010*v*v;c+=motes(q,9.,vec2(-.010,.006),.03,2.)*.12+motes(q+4.,17.,vec2(-.016,.004),.05,5.)*.08;return c*vec3(.96,.985,1.04);}` };
WALLS.order = ['neon', 'halo', 'garnet', 'snow', 'green', 'feather', 'eclipse', 'roof', 'glade', 'veil'];
