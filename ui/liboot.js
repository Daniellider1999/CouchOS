// Start-up "First light" (style Lichtspiel): one light goes all the way through. A line ignites on a TV in a dark living
// room, opens into a lit screen, the camera flies over the couch into it, and the light shrinks into the selected card.
// The TV in the room IS the real home screen: the page is scaled into a hole of the canvas, so nothing is swapped at the end.
// LiBoot({card, lit, ink}) -> {dur, frame(seconds), end()}; every picture depends on the time only.
function LiBoot(opt) {
  const DUR = 5.0, F = 3, cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
  const seg = (t, a, b) => cl((t - a) / (b - a)), out = x => 1 - (1 - x) ** 4, io = x => x < .5 ? 16 * x ** 5 : 1 - (2 - 2 * x) ** 5 / 2, soft = x => x * x * (3 - 2 * x);
  const W = innerWidth, H = innerHeight, r = opt.card;
  const cv = document.createElement('canvas'); cv.id = 'lb-room';
  const h = Math.min(opt.height || 1440, Math.round(H * devicePixelRatio)), w = Math.round(h * W / H); cv.width = w; cv.height = h;
  const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opt.keep });
  if (!gl) return null;
  const field = document.createElement('div'); field.id = 'lb-field';
  field.innerHTML = '<b>' + [...'Couch OS'].map(c => c === ' ' ? '<i>&nbsp;</i>' : `<i><u>${c}</u></i>`).join('') + '</b>';
  const dark = document.createElement('div'); dark.id = 'lb-dark'; document.body.append(dark, field); document.documentElement.append(cv);
  const word = field.firstChild, letters = [...field.querySelectorAll('u')];

  const VS = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
  const ROOM = `#version 300 es
precision highp float;
uniform vec2 R;uniform vec4 K;uniform vec4 C;uniform vec3 L,M;uniform float cz,ft,tw,cr;uniform sampler2D W;out vec4 o;
// K = camera y, distance, lens, lens shift. C = the lit part of the screen (x0,y0,x1,y1). L = its light, M = light of the picture around it
const vec2 S=vec2(.8889,.5);const float FL=-.86,PI=3.14159;
const int N=7;
const vec3 bc[N]=vec3[](vec3(0.000,-0.681,1.420),vec3(0.000,-0.582,1.722),vec3(-0.325,-0.412,1.599),vec3(0.325,-0.412,1.599),vec3(-0.773,-0.627,1.420),vec3(0.773,-0.627,1.420),vec3(0,-.72,.03));
const vec3 bh[N]=vec3[](vec3(0.694,0.143,0.358),vec3(0.735,0.260,0.090),vec3(0.309,0.179,0.095),vec3(0.309,0.179,0.095),vec3(0.108,0.215,0.414),vec3(0.108,0.215,0.414),vec3(1.25,.09,.17));
const float br[N]=float[](0.045,0.073,0.090,0.090,0.090,0.090,.012);
float rb(vec3 ro,vec3 rd,vec3 z,float ra){vec3 m=1./rd,n=m*ro,k=abs(m)*(z+ra),a=-n-k,b=-n+k;float tN=max(max(a.x,a.y),a.z),tF=min(min(b.x,b.y),b.z);if(tN>tF||tF<0.||tN<0.)return -1.;
 float t=tN;vec3 p=ro+t*rd,s=sign(p);ro*=s;rd*=s;p*=s;p-=z;p=max(p.xyz,p.yzx);if(min(min(p.x,p.y),p.z)<0.)return t;
 vec3 oc=ro-z,dd=rd*rd,oo=oc*oc,od=oc*rd;float r2=ra*ra;t=1e20;float B=od.x+od.y+od.z,c=oo.x+oo.y+oo.z-r2,h=B*B-c;if(h>0.)t=-B-sqrt(h);
 float A=dd.y+dd.z;B=od.y+od.z;c=oo.y+oo.z-r2;h=B*B-A*c;if(h>0.){h=(-B-sqrt(h))/A;if(h>0.&&h<t&&abs(ro.x+rd.x*h)<z.x)t=h;}
 A=dd.z+dd.x;B=od.z+od.x;c=oo.z+oo.x-r2;h=B*B-A*c;if(h>0.){h=(-B-sqrt(h))/A;if(h>0.&&h<t&&abs(ro.y+rd.y*h)<z.y)t=h;}
 A=dd.x+dd.y;B=od.x+od.y;c=oo.x+oo.y-r2;h=B*B-A*c;if(h>0.){h=(-B-sqrt(h))/A;if(h>0.&&h<t&&abs(ro.z+rd.z*h)<z.z)t=h;}
 return t>1e19?-1.:t;}
bool blk(vec3 ro,vec3 d){for(int i=0;i<6;i++){vec3 m=1./d,n=m*(ro-bc[i]),k=abs(m)*(bh[i]-.02),a=-n-k,b=-n+k;float x=max(max(a.x,a.y),a.z),y=min(min(b.x,b.y),b.z);if(x<y&&y>.001&&x<1.&&x>-.0)return true;}return false;}
float ff(vec3 p,vec3 n,vec4 c){vec3 a=normalize(vec3(c.x,c.y,0)-p),b=normalize(vec3(c.z,c.y,0)-p),d=normalize(vec3(c.z,c.w,0)-p),e=normalize(vec3(c.x,c.w,0)-p);
 #define E(u,v) acos(clamp(dot(u,v),-1.,1.))*dot(n,normalize(cross(u,v)+1e-6))
 return max(0.,-(E(a,b)+E(b,d)+E(d,e)+E(e,a))/(2.*PI));}
vec3 light(vec3 p,vec3 n){vec3 s=M*ff(p,n,vec4(-S,S));if(C.z>C.x&&C.w>C.y)s+=L*ff(p,n,C);return s;}
float box(vec2 p,vec4 c,float b){vec2 l=smoothstep(c.xy-b,c.xy+b,p)*(1.-smoothstep(c.zw-b,c.zw+b,p));return l.x*l.y;}
float hash(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float rnd(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5453);}
void main(){vec2 p=(gl_FragCoord.xy*2.-R)/R.y;vec3 ro=vec3(0,K.x,K.y),v=vec3(p.x/K.z,(p.y-K.w)/K.z,-1);float ln=length(v);vec3 rd=v/ln;
 float t=1e9;int id=0;vec3 n=vec3(0);
 float a=(FL-ro.y)/rd.y;if(a>0.){t=a;id=1;n=vec3(0,1,0);}
 a=(-.11-ro.z)/rd.z;if(a>0.&&a<t){t=a;id=2;n=vec3(0,0,1);}
 a=(sign(rd.x)*2.75)/rd.x;if(a>0.&&a<t){t=a;id=3;n=vec3(-sign(rd.x),0,0);}
 // the screen: a hole in the picture, the page is behind it
 float ts=-ro.z/rd.z;vec2 q=(ro+rd*ts).xy;float px=2.*K.y/(K.z*R.y);vec2 dq=abs(q)-S;float sd=max(dq.x,dq.y);bool tv=sd<.014&&ts<t;if(tv){t=ts;id=4;}
 for(int i=0;i<N;i++){float k=rb(ro-bc[i],rd,bh[i]-br[i],br[i]);if(k>0.&&k<t){t=k;id=10+i;}}
 vec3 P=ro+rd*t,c=vec3(0);float al=1.;float g=hash(gl_FragCoord.xy+ft);
 if(id>=10){int i=id-10;vec3 e=P-bc[i],z=bh[i]-br[i];n=normalize(sign(e)*max(abs(e)-z,0.)+1e-6*sign(e));
  bool so=i<6;float weave=so?.86+.14*sin(P.x*420.)*sin((P.y+P.z)*420.)*smoothstep(.004,.0008,px):1.;
  float nv=max(0.,dot(n,-rd));c=light(P,n)*(so?vec3(.34,.29,.26):vec3(.16,.13,.11))*weave;
  // fabric catches light along its edge, and a little comes back from the room
  vec3 l=normalize(vec3(clamp(P.x,-S.x,S.x),0.,0.)-P);c+=(L*(C.z-C.x)*(C.w-C.y)*.56+M)*pow(1.-nv,3.)*max(0.,dot(n,l)*.9+.1)*(so?.32:.2)/(1.+dot(P,P)*.6);
  c+=(L*(C.z-C.x)*(C.w-C.y)*.56+M)*.0006*(.6+.4*n.y)*weave;
 }else if(id==1){
  float pl=floor(P.x*4.2),gr=rnd(vec2(pl,floor(P.z*1.1+rnd(vec2(pl,3.))*7.)));float gap=smoothstep(.0,.03,abs(fract(P.x*4.2)-.5)*-1.+.5);
  vec3 d=light(P,n);float sh=0.;if(P.z>.5){for(int i=0;i<6;i++){float u=fract(g+float(i)*.618),m=fract(g*7.3+float(i)*.381);vec3 s=vec3(mix(C.x,C.z,u),mix(C.y,C.w,m),0);sh+=blk(P,s-P)?0.:1.;}sh/=6.;}else sh=1.;
  c=d*sh*mix(.16,.3,gr)*gap*vec3(1.,.82,.68);
  vec3 rr=reflect(rd,normalize(vec3((gr-.5)*.012,1,0)));float k=-P.z/rr.z;vec2 h=(P+rr*k).xy;float bl=.02+k*.09;
  if(k>0.&&!blk(P,rr*k)){float fr=.05+.6*pow(1.-max(0.,-rd.y),5.);
   float tx=textureLod(W,vec2(h.x/S.x*.5+.5,.5-h.y/S.y*.5),log2(1.+bl*90.)).r*tw;
   c+=(L*box(h,C,bl)*(1.-.92*tx)+M*box(h,vec4(-S,S),bl))*fr*gap*(.75+.5*gr);}
 }else if(id==2){vec2 e=abs(P.xy)-S;float d=length(max(e,0.));float pan=P.x*5.;float sl=abs(fract(pan)-.5)*2.;float sv=.62+.38*smoothstep(.0,.16,1.-sl);
  float A=(C.z-C.x)*(C.w-C.y)*.56;vec2 cc=vec2((C.x+C.z)*.5,(C.y+C.w)*.5)*.6;float d2=length(max(abs(P.xy-cc)-vec2(C.z-C.x,C.w-C.y)*.5,0.));
  c=(L*A*(.17*exp(-d2*6.)+.014*exp(-d2*1.6))+M*.25*exp(-d*3.5))*sv*vec3(1.,.93,.88)*.62;
 }else if(id==3){float w=P.z*9.+.6*sin(P.z*3.1);vec3 m=normalize(vec3(n.x,0,.9*cos(w)));float sg=.55+.45*sin(w);c=light(P,m)*vec3(.30,.2,.18)*(.35+.65*sg);}
 else if(id==4){al=smoothstep(-px,px*.2,sd+px*.6);c=vec3(.0015)+L*.0012;}
 // haze: the air near the screen glows a little
 if(al>0.){vec2 b=vec2(clamp(q.x,C.x,C.z),clamp(q.y,C.y,C.w));float d=length(q-b);c+=(id==4?0.:1.)*L*(C.z-C.x)*(C.w-C.y)*.006*exp(-d*2.4);}
 c=1.-exp(-c*1.55);c=pow(max(c,0.),vec3(.4545));c=mix(c,c*c*(3.-2.*c),.75);c+=(rnd(gl_FragCoord.xy*.37+ft)-.5)/170.*smoothstep(0.,.03,c.r+c.g+c.b);
 o=vec4(max(c,0.)*al,al)*1.;o.rgb*=cr;}`;
  const AA = `#version 300 es
precision highp float;uniform sampler2D T;uniform vec2 R;out vec4 o;float Y(vec4 c){return dot(c.rgb,vec3(.4,.5,.1))+(1.-c.a)*.6;}
void main(){vec2 i=1./R,u=gl_FragCoord.xy*i;vec4 m=texture(T,u);float a=Y(texture(T,u+vec2(-.5,-.5)*i)),b=Y(texture(T,u+vec2(.5,-.5)*i)),c=Y(texture(T,u+vec2(-.5,.5)*i)),d=Y(texture(T,u+vec2(.5,.5)*i)),e=Y(m);
 float lo=min(e,min(min(a,b),min(c,d))),hi=max(e,max(max(a,b),max(c,d)));if(hi-lo<max(.03,hi*.1)){o=m;return;}
 vec2 g=vec2(-((a+b)-(c+d)),(a+c)-(b+d));float q=max((a+b+c+d)*.03,.008);g=clamp(g/(min(abs(g.x),abs(g.y))+q),-8.,8.)*i;
 vec4 A=.5*(texture(T,u+g*(1./3.-.5))+texture(T,u+g*(2./3.-.5))),B=A*.5+.25*(texture(T,u-g*.5)+texture(T,u+g*.5));float y=Y(B);o=(y<lo||y>hi)?A:B;}`;
  const DV = `#version 300 es
precision highp float;uniform vec4 K;uniform vec4 C;uniform float ft,as,rh;out float v;
float h(float n){return fract(sin(n*91.345)*47453.5453);}
void main(){float i=float(gl_VertexID);vec3 p=vec3(h(i)*3.6-1.8,h(i+.3)*1.5-.35,h(i+.7)*3.4+.15);float s=h(i+.9)*6.28;p+=vec3(sin(ft*.35+s),cos(ft*.27+s*1.7)-.0,sin(ft*.3+s*2.3))*.06;p.y+=ft*.012;
 float d=K.y-p.z;if(d<.05){gl_Position=vec4(9,9,9,1);gl_PointSize=1.;v=0.;return;}
 vec2 q=vec2(p.x,p.y-K.x)*K.z/d+vec2(0,K.w);gl_Position=vec4(q.x/as,q.y,0,1);float f=abs(d-1.9);gl_PointSize=clamp((.0032+f*.0016)*K.z/d*rh,1.5,rh*.05);
 float A=(C.z-C.x)*(C.w-C.y)*.56;vec2 e=vec2((C.x+C.z)*.5,(C.y+C.w)*.5);v=A*(.25+.75*h(i+.5))*.75/(1.+2.2*dot(p-vec3(e,0),p-vec3(e,0)))/(1.+f*1.2)*smoothstep(.05,.5,d);}`;
  const DF = `#version 300 es
precision highp float;in float v;uniform vec3 L;uniform float cr;out vec4 o;void main(){float r=length(gl_PointCoord-.5)*2.;o=vec4(pow(L,vec3(.4545))*v*smoothstep(1.,.35,r)*cr,0);}`;
  const prog = (a, b) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error('start-up: ' + gl.getShaderInfoLog(x)); }
    gl.linkProgram(p); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const q = gl.getActiveUniform(p, i).name; u[q] = gl.getUniformLocation(p, q); } return { p, u }; };
  const room = prog(VS, ROOM), aa = prog(VS, AA), dust = prog(DV, DF);
  const tex = (f, src) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); src(); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const c2 = document.createElement('canvas'); c2.width = 1024; c2.height = 576; const g2 = c2.getContext('2d'); g2.fillStyle = '#000'; g2.fillRect(0, 0, 1024, 576); g2.fillStyle = '#fff';
  g2.font = '700 150px "Mona Sans", sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('Couch OS', 512, 292);
  const tw = tex(gl.LINEAR_MIPMAP_LINEAR, () => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c2); gl.generateMipmap(gl.TEXTURE_2D); });
  const tr = tex(gl.LINEAR, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)), fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tr, 0);
  const lin = c => c.map(x => (x / 255) ** 2.2), L = lin(opt.lit), M = lin(opt.pic || opt.lit.map(x => x * .4));
  let gone = false;

  function frame(t) {
    if (gone) return;
    // the camera: a slow push, then over the couch and into the screen (distance in log steps = an even zoom)
    const fly = io(seg(t, 2.05, 4.05)) , creep = soft(seg(t, 0, 3.2)) * .05, z0 = 4.05, z1 = F / 2;
    const cz = Math.exp(mix(Math.log(z0 * (1 - creep)), Math.log(z1), fly)), lift = Math.sin(Math.PI * fly) * .1, cy = mix(.78, 0, soft(fly)) + lift, sh = mix(.8, 0, soft(fly)) + lift * F / cz * .6 * (1 - fly);
    const k = F * .5 / cz, ty = -(sh - cy * F / cz) * H / 2, done = fly >= 1;
    document.body.style.transform = done ? '' : `translate3d(0,${ty}px,0) scale(${k})`;
    // the light: a line, the whole screen, the card
    const ln = out(seg(t, .05, .95)), op = io(seg(t, .7, 1.45)), sk = io(seg(t, 3.0, 4.2));
    const hw = mix(0, .36, ln) + .14 * op, hh = mix(.0035, .5, op);
    let x0 = W * (.5 - hw), x1 = W * (.5 + hw), y0 = H * (.5 - hh), y1 = H * (.5 + hh), rad = 0;
    if (sk > 0) { const lead = io(seg(t, 3.0, 4.05)), lag = io(seg(t, 3.12, 4.2)); x0 = mix(0, r.left, lead); y1 = mix(H, r.bottom, lead); x1 = mix(W, r.right, lag); y0 = mix(0, r.top, lag); rad = mix(0, opt.radius || 16, sk); }
    field.style.clipPath = `inset(${y0}px ${W - x1}px ${H - y1}px ${x0}px round ${rad}px)`;
    dark.style.visibility = sk > 0 ? 'hidden' : '';
    field.style.opacity = seg(t, .05, .3) * (1 - soft(seg(t, 4.2, 4.5)));
    letters.forEach((e, i) => { const a = out(seg(t, 1.12 + i * .045, 1.95 + i * .045)), b = seg(t, 2.95 + i * .02, 3.4 + i * .02) ** 2; e.style.transform = `translateY(${(1 - a) * 112 - b * 112}%)`; });
    word.style.letterSpacing = mix(.02, -.018, soft(seg(t, 1.1, 3))) + 'em';
    if (done) { cv.style.visibility = 'hidden'; return; } cv.style.visibility = '';
    const C = [(x0 / W * 2 - 1) * .8889, .5 - y1 / H, (x1 / W * 2 - 1) * .8889, .5 - y0 / H], on = seg(t, .05, .3), pow = 5.2 * on * (1 + .9 * (1 - op)), dim = soft(seg(t, 3.0, 3.6));
    const com = u => { gl.uniform4f(u.K, cy, cz, F, sh); gl.uniform4f(u.C, ...C); gl.uniform3f(u.L, ...L.map(x => x * pow)); gl.uniform1f(u.ft, t); gl.uniform1f(u.cr, 1); };
    gl.viewport(0, 0, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.disable(gl.BLEND);
    gl.useProgram(room.p); com(room.u); gl.uniform2f(room.u.R, w, h); gl.uniform3f(room.u.M, ...M.map(x => x * 2 * dim)); gl.uniform1f(room.u.tw, seg(t, 1.2, 1.9) * (1 - seg(t, 3, 3.3))); gl.uniform1i(room.u.W, 0); gl.bindTexture(gl.TEXTURE_2D, tw); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(aa.p); gl.uniform2f(aa.u.R, w, h); gl.bindTexture(gl.TEXTURE_2D, tr); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(dust.p); com(dust.u); gl.uniform1f(dust.u.as, W / H); gl.uniform1f(dust.u.rh, h); gl.drawArrays(gl.POINTS, 0, 260);
  }
  function end() { if (gone) return; gone = true; document.body.style.transform = ''; field.remove(); dark.remove(); cv.remove(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  return { dur: DUR, frame, end };
}
