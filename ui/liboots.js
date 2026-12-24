// More start-ups for style Lichtspiel. Each: LiBoots.<name>({card, tiles, lit, radius, keep}) -> {dur, land, ui, frame(seconds), end()}.
// One full-screen shader each, in units of a 1920x1080 picture (y down). Alpha 0 = the real home screen shows through.
const LiBoots = (() => {
  const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k, seg = (t, a, b) => cl((t - a) / (b - a));
  const io = x => x < .5 ? 16 * x ** 5 : 1 - (2 - 2 * x) ** 5 / 2, out = x => 1 - (1 - x) ** 4, soft = x => x * x * (3 - 2 * x);
  const HEAD = `#version 300 es
precision highp float;uniform vec2 R;uniform float t;uniform vec4 K;uniform vec3 A;uniform sampler2D W;out vec4 o;
float sg(float x,float a,float b){return clamp((x-a)/(b-a),0.,1.);}float so(float x){return x*x*(3.-2.*x);}float ou(float x){return 1.-pow(1.-x,4.);}
float io(float x){return x<.5?16.*x*x*x*x*x:1.-pow(2.-2.*x,5.)/2.;}
float rnd(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13+p.y*3.7);}
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float ns(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1)),f.x),f.y),f.z);}
float fb(vec3 p){return ns(p)*.5+ns(p*2.03)*.27+ns(p*4.1)*.15+ns(p*8.3)*.08;}
float rr(vec2 p,vec2 b,float r){r=min(r,min(b.x,b.y));vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float wd(vec2 p,float s,float l){vec2 u=(p*300./s+vec2(1024,256))/vec2(2048,512);return any(greaterThan(abs(u-.5),vec2(.5)))?0.:textureLod(W,u,l).r;}
float dith(){return (fract(sin(dot(gl_FragCoord.xy+t,vec2(12.98,78.23)))*43758.5453)-.5)/200.;}
#define P (vec2(gl_FragCoord.x,R.y-gl_FragCoord.y)*1920./R.x)
`;
  function kit(opt, frag, own = {}) {
    const cv = document.createElement('canvas'); cv.id = 'lb-room'; const h = Math.min(opt.height || 1440, Math.round(innerHeight * devicePixelRatio)), w = Math.round(h * innerWidth / innerHeight); cv.width = w; cv.height = h;
    const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opt.keep }); if (!gl) return null;
    const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'], [gl.FRAGMENT_SHADER, HEAD + frag]]) { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error('start-up: ' + gl.getShaderInfoLog(x)); }
    gl.linkProgram(p); gl.useProgram(p); const u = n => gl.getUniformLocation(p, n), U = 1920 / innerWidth, box = r => [r.left * U, r.top * U, r.width * U, r.height * U];
    const c = document.createElement('canvas'); c.width = 2048; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 512); g.fillStyle = '#fff'; g.font = '700 300px "Mona Sans", sans-serif'; g.fontStretch = 'semi-condensed'; g.letterSpacing = '-5px'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Couch OS', 1024, 268);
    const tex = (unit, src, near) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); if (!near) gl.generateMipmap(gl.TEXTURE_2D); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, near ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
    tex(0, c); gl.uniform1i(u('W'), 0); if (own.tex) { tex(1, own.tex, true); gl.uniform1i(u('G'), 1); }
    gl.viewport(0, 0, w, h); gl.uniform2f(u('R'), w, h); gl.uniform4f(u('K'), ...box(opt.card)); gl.uniform3f(u('A'), ...opt.lit.map(x => x / 255));
    document.documentElement.append(cv); let gone = false; const loc = {};
    return { box, dur: own.dur, land: own.land, ui: own.ui,
      frame(t) { if (gone) return; gl.uniform1f(loc.t = loc.t || u('t'), t); if (own.set) own.set(t, (n, size, v) => { const l = loc[n] = loc[n] || u(n); gl['uniform' + size + 'fv'](l, v); }); gl.drawArrays(gl.TRIANGLES, 0, 3); },
      end() { if (gone) return; gone = true; cv.remove(); if (own.end) own.end(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } };
  }

  // ---------- Corona: an eclipse; its ring becomes the frame of the selected card ----------
  const corona = opt => kit(opt, `
void main(){vec2 p=P;float m=io(sg(t,3.15,4.5));vec2 c=mix(vec2(960,530),K.xy+K.zw*.5,m),q=p-c;float d=rr(q,mix(vec2(290),K.zw*.5-2.5,m),mix(290.,14.,pow(m,.6)));
 vec2 dir=normalize(q+1e-4);float ang=acos(clamp(dot(dir,normalize(vec2(.55,.83))),-1.,1.))/3.14159;float rv=so(sg(t,.15,1.75))*1.25;float on=smoothstep(rv,rv-.22,ang)*sg(t,.1,.4);
 float gr=ou(sg(t,.5,2.6))*pow(1.-m,1.6),e=max(d,0.);
 float n=fb(vec3(dir*1.7,t*.13+3.)),len=mix(20.,430.,n*n*1.5)*(.12+.88*gr);float ray=fb(vec3(dir*9.,e*.0016-t*.09));
 float I=exp(-e/len)*(.35+1.25*ray*ray*2.)*.50*gr+exp(-e/11.)*.55*(1.-.5*m)+exp(-abs(d)/mix(1.7,2.1,m))*2.4;I*=step(-9.,d)*on;if(d<0.)I=exp(-abs(d)/mix(1.3,2.1,m))*2.4*on;
 // the diamond: the last bead of sun
 float fl=exp(-pow((t-1.78)*(t<1.78?5.5:1.7),2.))*(1.-m);vec2 b=q-290.*normalize(vec2(-.55,-.83));float br=length(b);float star=(34./(br+5.)*exp(-br/420.)+exp(-br/110.)*1.1+22./(b.y*b.y*.5+8.)*exp(-abs(b.x)/420.)*.5)*fl;
 I+=star*(d>0.?1.:.35);
 vec3 L=pow(A,vec3(2.2));vec3 c3=L*I*1.5+vec3(1.,.93,.86)*(pow(max(I-.9,0.),1.5)*.18);
 // stars
 vec2 sc=floor(p/38.),sf=fract(p/38.)-.5-(vec2(rnd(sc),rnd(sc+9.))-.5)*.8;float st=step(.86,rnd(sc+4.))*exp(-dot(sf,sf)*1100.)*rnd(sc+2.);if(d>0.)c3+=st*.5*so(sg(t,.4,2.))*(1.-sg(t,3.2,3.7));
 // the dark side, faintly lit, with the name
 if(d<0.){c3+=L*.035*exp(d/46.)*gr;float sw=so(sg(t,1.75,2.7))*1.5-.25,x=q.x/520.+.5;float tw=smoothstep(sw,sw-.22,x)*(1.-so(sg(t,3.05,3.35)));float hot=exp(-pow((x-sw+.1)*9.,2.))*.9;c3+=wd(q,112.,.0)*tw*(vec3(.64,.60,.55)+hot);}
 c3=pow(1.-exp(-c3),vec3(.4545));c3=mix(c3,c3*c3*(3.-2.*c3),.85);
 float w=ou(sg(t,3.55,4.9))*2700.-400.,al=smoothstep(w,w+650.,length(q));if(d<2.)al=max(al,1.-so(sg(t,4.5,4.8)));float gone=1.-so(sg(t,4.55,4.95));
 o=vec4(max(c3+dith()*step(.004,c3.r),0.)*gone,al*gone);}`, { dur: 5.4, land: 4.5 });

  // ---------- Flip board: split flaps write the name, then turn away and leave the home screen ----------
  const FONT = { C: '0111010001100001000010000100010111', O: '01110100011000110001100011000101110', U: '10001100011000110001100011000101110', H: '10001100011000111111100011000110001', S: '01111100001000001110000010000111110' };
  FONT.C = '01110100011000010000100001000101110';
  const flaps = opt => { const c = document.createElement('canvas'); c.width = 80; c.height = 45; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 80, 45); g.fillStyle = '#fff';
    [...'COUCH OS'].forEach((ch, i) => { if (FONT[ch]) [...FONT[ch]].forEach((b, j) => { if (b === '1') g.fillRect(18 + i * 6 - (i > 5 ? 3 : 0) + j % 5, 19 + Math.floor(j / 5), 1, 1); }); });
    return kit(opt, `uniform sampler2D G;
const vec3 D=vec3(.150,.136,.134);
vec4 tone(vec2 id,float k){float r=rnd(id+k*17.3);return vec4(r>.86?A*.92:mix(D,A*.62,r*r*.8),1);}
vec4 sA(vec2 id,float k,float n){if(k<=0.)return vec4(D*.55,1);if(k>=n){float l=texelFetch(G,ivec2(clamp(id,vec2(0),vec2(79,44))),0).r;return vec4(l>.5?A*(.93+.07*rnd(id)):D*(.8+.35*rnd(id+3.)),1);}return tone(id,k);}
bool inK(vec2 id){vec2 c=(id+.5)*24.;return all(greaterThan(c,K.xy))&&all(lessThan(c,K.xy+K.zw));}
vec4 sB(vec2 id,float k,float n,float nA){if(k<=0.)return sA(id,nA,nA);if(k>=n)return inK(id)?vec4(A,1):vec4(0);return tone(id,k+40.);}
void main(){vec2 p=P,g=p/24.,id=floor(g),q=fract(g)*2.-1.;q.y=-q.y;float px=2.*1920./R.x/24.;
 float s1=.22+length((id-vec2(39.5,22))*vec2(1,1.5))*.0165+rnd(id+1.)*.24,n1=4.+floor(rnd(id+7.)*4.),d1=.1;
 vec2 kc=K.xy+K.zw*.5;float far=length((id+.5)*24.-kc)/1900.;float s2=2.95+(1.-far)*.72+rnd(id+5.)*.12,n2=2.+floor(rnd(id+6.)*2.),d2=.095;
 bool B=t>=s2;float u=B?(t-s2)/d2:max(0.,(t-s1)/d1),n=B?n2:n1,k=min(floor(u),n),f=u>=n?0.:fract(u);f=f*f*(1.6-.6*f);
 vec4 a=B?sB(id,k,n,n1):sA(id,k,n),b=B?sB(id,k+1.,n,n1):sA(id,k+1.,n),c;float cs=cos(3.14159*f),sh=1.;
 if(f<=0.){c=a;}else if(q.y>0.){if(f<.5&&q.y<cs){c=a;sh=1.-.55*f*2.+.5*smoothstep(.1,.0,abs(q.y-cs))*f;}else{c=b;sh=.45+.55*f;}}
 else{if(f>.5&&-q.y<-cs){c=b;sh=1.25-.25*f+.5*smoothstep(.12,.0,abs(q.y-cs))*(1.-f);}else{c=a;sh=1.-.35*f;}}
 // the flap itself: gap, hinge, a little shine from above
 float gap=smoothstep(.93+px*.5,.93-px*.5,max(abs(q.x),abs(q.y))),hin=smoothstep(.02,.05+px*.5,abs(q.y));vec3 col=c.rgb*sh*(.86+.2*q.y*step(0.,q.y)+.05)*mix(.18,1.,gap)*mix(.45,1.,hin);
 vec2 v=(p-vec2(960,500))/vec2(1250,760);float lg=(.2+1.0*exp(-dot(v,v)*1.5))*so(sg(t,.0,.7));float bt=B?1.:0.;col*=mix(min(lg,1.06),1.,inK(id)&&B&&k>=n?1.:0.);
 float al=c.a;vec2 kq=p-kc;float kd=rr(kq,K.zw*.5,16.);float fin=so(sg(t,4.02,4.2));float kc2=smoothstep(.7,-.7,kd);
 col=mix(col*al,A*kc2,fin);al=mix(al,kc2,fin);float gone=1.-so(sg(t,4.22,4.5));o=vec4(max(col,0.)*gone,al*gone);}`, { dur: 5.1, land: 4.22, tex: c }); };

  // ---------- Your window: rain over the city, a neon sign on the roof, and one window that is yours ----------
  const S0 = 62;
  const city = opt => { const H = innerHeight, r = opt.card, WW = innerWidth, f = document.createElement('div'); f.id = 'lb-field'; f.className = 'win';
    f.innerHTML = '<svg viewBox="0 0 1920 1080" preserveAspectRatio="none"><path fill="#12110f" d="M430 1080V760q0-70 70-70t70 70v90h60V600q0-80 80-80h170q75 0 80 60 5-60 80-60h170q80 0 80 80v250h60v-90q0-70 70-70t70 70v320z"/><path fill="none" stroke="#12110f" stroke-width="14" d="M1640 1080V420"/><path fill="#12110f" d="M1560 430l44-150h72l44 150z"/></svg>';
    const dark = document.createElement('div'); dark.id = 'lb-dark'; dark.style.background = '#0a0b12'; document.body.append(dark, f); const art = f.firstChild;
    const cam = t => { const z = io(seg(t, 2.35, 4.75)), s = Math.exp(mix(Math.log(S0 * (1 + .07 * soft(seg(t, 0, 3.4)))), Math.log(1080), z)), Y = mix(245, 0, soft(z)); return [s, Y, z]; };
    const k = kit(opt, `uniform vec3 C;
float bx(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,q.y),0.);}
vec3 room(vec2 l,vec2 b,float r,float px){vec3 w=r<.12?vec3(.22,.42,.75):mix(vec3(1.,.5,.2),vec3(1.,.74,.42),fract(r*7.));vec2 lp=vec2(fract(r*13.)-.5,fract(r*29.)*.5-.1)*b*1.3;float g=.22+.9*exp(-length(l-lp)*2.3);
 g*=mix(.38,1.,smoothstep(b.x*.98,b.x*.6,abs(l.x)+.03*sin(l.y*3.+l.x*60.)));if(fract(r*41.)>.6)g*=1.-.75*smoothstep(px,-px,length((l-vec2(fract(r*3.)*.6-.3,-b.y+.12))*vec2(1.,.8))-.2);if(r<.12)g*=.75+.25*sin(t*9.+r*90.)*sin(t*5.3);return w*g;}
// a house front: windows on a grid
vec3 front(vec2 p,float seed,float px,vec3 amb,bool me){vec2 pt=vec2(2.7,2.);vec2 id=floor(p/pt+.5),l=p-id*pt;float r=rnd(id+seed*31.+50.);bool mine=me&&id==vec2(0);vec2 b=mine?vec2(.8889,.5):vec2(.52,.56);
 float br=smoothstep(.02,.004,px);vec2 bk=vec2(p.x*4.6+.5*mod(floor(p.y*11.),2.),p.y*11.);vec2 bf=abs(fract(bk)-.5);float mort=max(smoothstep(.44,.49,bf.y),smoothstep(.47,.495,bf.x));vec3 wall=vec3(.42,.36,.34)*(.8+.35*rnd(floor(bk)+seed))*mix(1.,.55,mort*br);vec3 c=wall*amb;
 float d=bx(l,b);float onT=.2+1.7*rnd(id+seed+3.);bool lit=!mine&&r<.36;float lv=lit?so(sg(t,onT,onT+.12)):0.;if(lit&&r>.33)lv*=1.;
 vec3 w=lit?room(l,b,r*2.77,px)*lv:vec3(0);vec3 gl=mix(vec3(.016,.018,.03),w,lv);float mu=min(abs(l.x),abs(l.y-.18));if(!mine)gl*=smoothstep(.018-px,.03+px,mu);
 c+=wall*w*.0;c+=wall*(lit?vec3(1.,.66,.36)*lv*.10*exp(-max(d,0.)*4.):vec3(0));
 c=mix(c,vec3(.02)+amb*.10,smoothstep(px,-px,abs(d-.035)-.035));if(!mine)c=mix(c,gl,smoothstep(px,-px,d));
 float sl=bx(l-vec2(0,-b.y-.1),vec2(b.x+.1,.035));c=mix(c,amb*.6+(lit?vec3(1.,.66,.36)*lv*.16:mine?A*A*.35*so(sg(t,1.7,2.)):vec3(.0)),smoothstep(px,-px,sl));return c;}
void main(){vec2 q=P-vec2(960,540);float s=C.x,Y=C.y,z=C.z,px=.7*1920./R.x/s;vec2 p=vec2(q.x,-(q.y-Y))/s;vec3 L=pow(A,vec3(2.2));
 float nO=t<.95?0.:t<1.0?.8:t<1.12?.05:t<1.16?.9:t<1.3?.12:1.,nS=t<1.42?0.:t<1.47?.9:t<1.58?.1:1.;nO*=.96+.04*sin(t*70.);float sign=nO*.65+nS*.35;
 float zs=s/62.;vec2 sk=vec2(q.x,-(q.y-Y*.5))/62.;vec3 c=mix(vec3(.020,.022,.045),vec3(.003,.004,.012),sg(sk.y,-4.,11.))+L*.05*sign*exp(-length((sk-vec2(0,6.))*vec2(.5,1.))*.16);
 c+=vec3(.018,.012,.014)*fb(vec3(sk*.22+vec2(t*.05,0),t*.03))*1.6;
 for(int i=0;i<3;i++){float fi=float(i),pr=mix(.12,.5,fi/2.),ss=20.+fi*11.;vec2 v=vec2(q.x,-(q.y-mix(210.,250.,fi/2.)*(1.+(zs-1.)*pr)))/(ss*(1.+(zs-1.)*pr));float wdt=5.2-fi*.6;float col=floor(v.x/wdt),hh=4.+rnd(vec2(col,fi+2.))*(9.-fi*2.2);if(v.y<hh){vec3 am=vec3(.012,.013,.022)*(1.6-fi*.4)+L*.012*sign;vec2 wv=vec2(mod(v.x,wdt)-wdt*.5,v.y-hh+.9);vec2 wi=floor(wv/vec2(.62,.8)),wl=abs(fract(wv/vec2(.62,.8))-.5);float o1=step(.72,rnd(wi+col*9.+fi*40.))*step(wl.x,.24)*step(wl.y,.27)*step(abs(wv.x),wdt*.5-.4)*step(wv.y,0.);c=am+o1*mix(vec3(1.,.55,.25),vec3(.5,.6,.9),step(.8,rnd(wi+col)))*(.10+.10*fi);}}
 // the house
 float sg1=length(max(abs(p-vec2(0,7.2))-vec2(4.6,.8),0.));vec3 amb=vec3(.020,.021,.034)+L*(.34*sign*exp(-sg1*.42));
 float rf=5.2;bool H=abs(p.x)<7.4&&p.y<rf;
 if(!H){float sd=sign;vec2 pl=p-vec2(p.x<0.?-13.4:13.6,p.x<0.?-1.5:.4);if(abs(pl.x)<5.2&&pl.y<4.9&&zs<9.)c=front(pl+vec2(1.35,0),p.x<0.?2.:3.,px,vec3(.014,.015,.026)+L*.09*sign*exp(-sg1*.25),false);}
 // sign: scaffold, tubes, glow
 {vec2 v=p-vec2(0,7.2);float sc=min(min(abs(mod(p.x+.9,1.8)-.9),abs(p.y-6.1)),abs(p.y-8.25));if(abs(p.x)<5.2&&p.y>rf&&p.y<8.4)c=mix(c,vec3(.012)+L*.10*sign,smoothstep(.045+px,.045-px,sc));
  float on=v.x<2.35?nO:nS;float w0=wd(vec2(v.x,-v.y)*100.,275.,1.5),w1=wd(vec2(v.x,-v.y)*100.,275.,4.2),w2=wd(vec2(v.x,-v.y)*100.,275.,6.2);float tube=smoothstep(.0,.8,1.-abs(w0*2.-1.));
  c+=(L*(w0*1.5+w1*.7+w2*.9)+vec3(1.,.85,.8)*tube*.9)*on*smoothstep(40.,12.,zs*3.);c=mix(c,vec3(.03,.025,.03),(1.-on)*w0*.8);}
 float my=so(sg(t,1.7,1.85))*(t<1.95&&t>1.88?.5:1.);
 if(H){c=front(p,1.,px,amb,true);float dm=bx(p,vec2(.8889,.5));c+=vec3(.42,.36,.34)*L*.9*my*exp(-max(dm-.07,0.)*2.6)*.5;c=mix(c,vec3(.02,.02,.03)+L*.2*sign*exp(-abs(p.x)*.12),smoothstep(px,-px,abs(p.y-rf+.12)-.12));}
 float dm=bx(p,vec2(.8889,.5));c+=L*.05*my*exp(-max(dm,0.)*.9);float al=smoothstep(-px,px,dm);
 // rain
 float rn=0.;for(int i=0;i<3;i++){float fi=float(i),sz=mix(9.,26.,fi/2.)*(1.+z*.8);vec2 v=vec2(q.x+q.y*.07,q.y);float cx=floor(v.x/sz),r=rnd(vec2(cx,fi+11.));float y=fract(v.y/(520.+fi*260.)-t*(1.7+r*.8+fi*.35)+r*9.);float w=abs(fract(v.x/sz)-.5)*sz;rn+=smoothstep(1.+fi*.35,.2,w)*smoothstep(.0,.09+fi*.03,y)*smoothstep(.12+fi*.04,.09+fi*.03,y)*step(.45,r)*(.35+.25*fi);}
 c+=rn*(vec3(.030,.033,.045)+L*.10*sign*exp(-sg1*.3)+L*.10*my*exp(-max(dm,0.)*.8))*(1.-sg(t,3.8,4.6));
 c*=so(sg(t,.0,.8));c=pow(1.-exp(-c*1.7),vec3(.4545));c=mix(c,c*c*(3.-2.*c),.8)+dith();
 o=vec4(max(c,0.)*al,al);if(z>=1.)o=vec4(0);}`, { dur: 5.7, land: 4.95, set(t, u) {
        const [s, Y, z] = cam(t), k1 = s / 1080; u('C', 3, [s, Y, z]); document.body.style.transform = z >= 1 ? '' : `translate3d(0,${Y * H / 1080}px,0) scale(${k1})`;
        const a = io(seg(t, 3.8, 4.8)), b = io(seg(t, 3.92, 4.95)); dark.style.visibility = a > 0 ? 'hidden' : '';
        f.style.clipPath = `inset(${mix(0, r.top, b)}px ${W2(mix(WW, r.right, b))}px ${H - mix(H, r.bottom, a)}px ${mix(0, r.left, a)}px round ${mix(0, opt.radius, b)}px)`;
        f.style.opacity = soft(seg(t, 1.7, 1.85)) * (t > 1.88 && t < 1.95 ? .5 : 1) * (1 - soft(seg(t, 4.95, 5.25))); art.style.opacity = 1 - soft(seg(t, 3.55, 3.85)); },
      end() { document.body.style.transform = ''; f.remove(); dark.remove(); } });
    function W2(x) { return WW - x; }
    return k; };

  // ---------- Drops: one drop of light, a pill with the name, nine drops that become the tiles ----------
  const drops = opt => { const U = 1920 / innerWidth, T = [opt.card, ...opt.tiles].slice(0, 9).map(r => [(r.left + r.width / 2) * U, (r.top + r.height / 2) * U, r.width * U / 2, r.height * U / 2]); while (T.length < 9) T.push([...T[T.length - 1]]);
    const spr = (x, w = 13, k = 5) => x <= 0 ? 0 : 1 - Math.exp(-k * x) * Math.cos(w * x);
    return kit(opt, `uniform vec4 B[9];uniform float Q[9];uniform vec3 S;
// S = softness of the joins, how flat, the name
float sm(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float map(vec2 p){float d=1e5;for(int i=0;i<9;i++)d=sm(d,rr(p-B[i].xy,B[i].zw,Q[i]),S.x);
 if(t>.8&&t<1.75)for(int i=0;i<7;i++){float f=float(i),a=(f-3.)*.34+.1*sin(f*9.),v=620.+190.*sin(f*4.+1.),x=t-.8;vec2 c=vec2(960.+sin(a)*v*x*1.2,560.-cos(a)*v*x+1500.*x*x*.62);d=sm(d,length(p-c)-(15.+5.*sin(f*7.))*(1.-sg(x,.45,.8)),26.);}
 return d;}
void main(){vec2 p=P;float d=map(p),fl=S.y;vec2 e=vec2(1.2,0);vec2 g=vec2(0,-1);if(d<2.)g=vec2(map(p+e)-d,map(p+e.yx)-d)/1.2;
 float x=clamp(-d/62.,0.,1.),hz=sqrt(1.-(1.-x)*(1.-x));vec3 n=normalize(vec3(g*(1.-x),hz+.12));
 float ws=0.,li=0.;for(int i=0;i<9;i++){float w=exp(-clamp(rr(p-B[i].xy,B[i].zw,Q[i]),-1.,300.)*.09);ws+=w;li+=w*(i==0?0.:so(sg(t,3.72+float(i)*.045,4.05+float(i)*.045)));}li/=ws;
 vec3 l=normalize(vec3(-.45,-.75,.62));float df=max(dot(n,l),0.),sp=pow(max(dot(n,normalize(l+vec3(0,0,1))),0.),90.),rim=pow(1.-n.z,2.2);vec3 r=reflect(vec3(0,0,-1),n);float sb=smoothstep(.52,.62,-r.y)*smoothstep(.98,.8,-r.y)*smoothstep(.75,.45,abs(r.x));
 vec3 c=A*(.52+.75*df)+vec3(1.,.95,.92)*(sp*.75+sb*.34)+A*A*rim*.35*smoothstep(-.2,.9,n.y);c=mix(c,A,fl);
 vec2 pc=p-B[0].xy;float tx=wd(pc,190.,0.)*step(length(max(abs(pc)-B[0].zw,0.)),1.);c=mix(c,vec3(.071,.067,.059),tx*S.z);
 float a=smoothstep(.8,-.8,d*R.x/1920.);float cov=1.-so(sg(t,3.15,3.95));
 // rings on the dark surface, and light under the drop
 float rg=0.;for(int i=0;i<3;i++){float tt=t-.8-float(i)*.16;if(tt>0.){float rd=length((p-vec2(960,625))*vec2(1,3.6)),w0=ou(sg(tt,0.,1.7))*980.;rg+=exp(-pow((rd-w0)/(9.+w0*.02),2.))*exp(-tt*2.4)*(.6-.15*float(i));}}
 float un=exp(-pow(length((p-vec2(B[0].x,B[0].y+B[0].w+70.))/vec2(B[0].z*1.15+40.,42.)),2.))*.20*sg(t,.7,1.)*(1.-sg(t,2.15,2.39));
 float gw=exp(-max(d,0.)/70.)*.10*(1.-fl);vec3 bg=(A*A*(rg*.75+un+gw))*cov+dith()*cov;
 float keep=a*(1.-li)*(1.-so(sg(t,4.0,4.3)));o=vec4(max(bg,0.)*(1.-keep)+c*keep,max(cov,0.)*(1.-keep)+keep);}`, { dur: 4.9, land: 4.0, ui: 'still', set(t, u) {
        const b = [], q = [], fall = seg(t, .22, .8), y = mix(-120, 540, fall * fall), hit = t - .8, wob = hit > 0 ? Math.exp(-6 * hit) * Math.sin(19 * hit) : 0, pill = spr(t - 1.12, 11, 6);
        let hx = 62, hy = hit < 0 ? 62 + 34 * fall : 62; if (hit > 0) { hx = 92 + 74 * wob; hy = 92 - 58 * wob; } hx = mix(hx, 505, pill); hy = mix(hy, 138, pill);
        const go = t >= 2.4, sp = io(seg(t, 2.4, 3.05));
        T.forEach((r, i) => {
          if (!go) { b.push(960, y, i ? 20 : hx, i ? 20 : hy); q.push(i ? 20 : Math.min(hx, hy)); return; }
          // the pill pulls apart into nine drops, each falls into its place and becomes the tile
          const a = 2.86 + i * .05, x = Math.max(0, t - a), f = Math.min(1, x / .34), rad = mix(138, 62, sp), w2 = Math.sin(t * 9 + i) * 4 * sp * (1 - f), cx = 960 + (i - 4) * mix(91.75, 178, sp);
          const land = x > .34 ? Math.exp(-7 * (x - .34)) * Math.sin(21 * (x - .34)) : 0, m = cl((x - .20) / .34), k = soft(m), fy = f * f;
          b.push(mix(cx, r[0], soft(f)), mix(540 - Math.sin(Math.PI * sp) * 14, r[1], fy) + land * 16, mix(rad + w2 - 8 * fy, r[2], k) + land * 10, mix(rad - w2 + 14 * fy, r[3], k) - land * 14); q.push(mix(rad, 16, soft(cl(m * 1.15 - .1)))); });
        const n = go ? mix(20, 74, soft(seg(t, 2.42, 2.65))) * (1 - soft(seg(t, 2.78, 3.12))) + 2 : mix(95, 20, soft(seg(t, 1.8, 2.3)));
        u('B', 4, b); u('Q', 1, q); u('S', 3, [n, soft(seg(t, 3.45, 3.95)), soft(seg(t, 1.35, 1.7)) * (1 - soft(seg(t, 2.15, 2.38)))]); } }); };

  // ---------- Strings: plucked lines of light carry the name and close up into the card ----------
  const strings = opt => kit(opt, `const float N=54.;
float pl(float x,float tt,float x0,float w){if(tt<0.||tt>3.2)return 0.;float y=0.;for(int n=1;n<5;n++){float f=float(n);y+=sin(f*3.14159*x0)*sin(f*3.14159*x)/(f*f)*cos(f*w*tt)*exp(-tt*(1.3+.5*f));}return y;}
void main(){vec2 p=P;float e=io(sg(t,3.25,4.4)),sp=io(sg(t,.95,2.0));vec4 F=vec4(0,130,1920,820),Z=mix(F,K,vec4(io(sg(t,3.25,4.3)),io(sg(t,3.35,4.4)),e,e));float X=(p.x-Z.x)/Z.z;
 float cy=mix(540.,Z.y+Z.w*.5,e),Yo=(p.y-cy)/max(sp,.004)/Z.w+.5;float i0=clamp(floor(Yo*N),-4.,N+3.);vec3 col=vec3(0);float body=0.;
 float tw=so(sg(t,1.75,2.5)*1.0)*(1.-so(sg(t,3.1,3.45))),sw=sg(t,1.7,2.5)*1.3;float ends=mix(smoothstep(0.,.16,X)*smoothstep(1.,.84,X),smoothstep(-.001,.001,X)*smoothstep(1.001,.999,X),e);
 float grow=so(sg(t,.12,.42));float un=smoothstep(grow*.62,grow*.62-.1,abs(X-.5));
 int J=t<2.5?4:2;for(int j=-J;j<=J;j++){float i=clamp(i0+float(j),0.,N-1.),v=(i+.5)/N-.5;float y=cy+v*Z.w*sp;float am=1.-e;
  float k=abs(v)*2.;y+=am*((sp<.99?118.*pl(X,t-.42,.28,31.)*exp(-sp*3.):0.)+34.*sp*pl(X,t-1.0-(v+.5)*.55,.2+.5*rnd(vec2(i,2.)),23.+7.*v)+20.*sp*pl(X,t-2.02-(v+.5)*.22,.7,19.));
  y+=am*sp*(5.*sin(X*9.+i*.33-t*2.1)+4.*sin(X*17.-i*.21+t*1.6))*(1.-.75*tw);
  float w=tw<=0.?0.:wd(vec2(p.x-960.,cy+v*Z.w*sp-540.),350.,1.6)*tw*smoothstep(sw,sw-.18,X);y-=w*7.;
  float str=exp(-max(t-1.0-(v+.5)*.55,0.)*3.)*step(0.,t-1.0-(v+.5)*.55)*sp;float th=mix(mix(1.05,4.4,w),Z.w/N*.62,e*e),br=mix(mix(.30+.22*(1.-k)+.7*str,1.,w),1.,max(e,.75*so(sg(t,3.15,3.7))));br=mix(1.,br,sp);
  float d=abs(p.y-y);float ln=smoothstep(th+.8,th-.6,d);vec3 tc=mix(A,mix(A,vec3(1.,.9,.82),.55),clamp(.5+v*1.3+.4*sin(X*4.+t),0.,1.)*(1.-e)*.8);
  body=max(body,ln*br);col=max(col,tc*ln*br);col+=A*A*exp(-d/9.)*(.035*br+.10*(1.-sp))*(1.-e);}
 col*=ends*un;body*=ends*un;float kd=rr(p-K.xy-K.zw*.5,K.zw*.5,16.),kc=smoothstep(.7,-.7,kd),fin=so(sg(t,4.18,4.4));float cov=1.-so(sg(t,3.55,4.35));
 col=mix(col,A*kc,fin);float al=mix(max(cov,body),max(cov,kc),fin);float g=1.-so(sg(t,4.42,4.72));o=vec4(max(col+dith()*cov,0.)*g,al*g);}`, { dur: 5.2, land: 4.42 });

  return { corona, flaps, window: city, drops, strings, light: o => { const x = LiBoot(o); if (x) x.land = 4.2; return x; } };
})();
