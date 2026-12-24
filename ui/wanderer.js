// Couch OS · "Wanderer" (2026-12-22): a live wallpaper that is drawn, not played.
// Real 3D scene in WebGL2: volumetric clouds, a hill of instanced grass, a traveller, birds, drifting seeds. No loop.
// Cost control: clouds are ray-marched into key pictures KEY seconds apart, a few small tiles per frame, and each shown
// frame moves two finished key pictures along the wind (depth-aware) and blends them. So the expensive part never
// happens inside one frame. Everything else is drawn front to back straight into the antialiased canvas.
'use strict';
async function Wanderer(canvas, opt = {}) {
  const gl = canvas.getContext('webgl2', { antialias: !!opt.aa, alpha: false, depth: true, powerPreference: 'high-performance', desynchronized: false });
  if (!gl) return null;
  gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear');
  let H = opt.height || 1440, W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H;
  const KEY = 9, TX = 24, TY = 16, CW = 2560, CH = 880, HOR = .415, FX = 1.05, FY = FX * 9 / 16;   // HOR = horizon from the bottom

  // ---------- shared GLSL ----------
  const HEAD = `#version 300 es
precision highp float; precision highp sampler3D;
#define HOR ${HOR.toFixed(4)}
#define LTOP .47
#define FX ${FX.toFixed(4)}
#define FY ${FY.toFixed(6)}
const vec3 SUN=normalize(vec3(.90,.27,.06));
float sat(float x){return clamp(x,0.,1.);}
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 h31(float p){vec3 q=fract(vec3(p)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
vec3 h33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
// film curve; brightest value stays under ~.86 (OLED)
vec3 grade(vec3 c,vec2 px){c=max(c,0.);c*=.90;c=c*(2.3*c+.03)/(c*(2.1*c+.66)+.14);
 float l=dot(c,vec3(.3,.59,.11));c=max(mix(vec3(l),c,1.24),0.);c*=mix(vec3(.93,.99,1.06),vec3(1.05,1.,.92),smoothstep(.05,.6,l));c=pow(max(c,0.),vec3(1./2.2))*.90;
 return c+(h12(px)-.5)/255.;}
vec3 skyCol(vec2 d){ // d = ray slope x,y
 float y=max(d.y,0.),r=smoothstep(-1.,1.15,d.x);
 vec3 top=mix(vec3(.022,.050,.115),vec3(.050,.120,.235),r),mid=mix(vec3(.110,.170,.250),vec3(.270,.390,.480),r),hor=mix(vec3(.300,.300,.330),vec3(.98,.56,.27),r*r);
 vec3 c=mix(mid,top,smoothstep(.08,.66,y));c=mix(hor,c,smoothstep(-.02,mix(.16,.42,r),y));
 float g=length((d-vec2(1.32,.16))*vec2(1.,1.35));c+=vec3(1.2,.62,.22)*exp(-g*3.0)*.70;return c;}
`;
  const FS = `const vec2 _v[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));out vec2 uv;void main(){vec2 p=_v[gl_VertexID];uv=p*.5+.5;gl_Position=vec4(p,DEPTH,1);}`;
  function prog(vs, fs) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); p['s' + t] = o;
    }
    gl.linkProgram(p);
    p.done = () => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(p['s' + gl.VERTEX_SHADER]) + gl.getShaderInfoLog(p['s' + gl.FRAGMENT_SHADER]) + gl.getProgramInfoLog(p));
      p.u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name.replace('[0]', ''); p.u[a] = gl.getUniformLocation(p, a); }
      return p;
    };
    return p;
  }
  const full = (fs, depth = '0.') => prog(HEAD + FS.replace('DEPTH', depth), HEAD + 'in vec2 uv;\n' + fs);

  // ---------- noise ----------
  const pN3 = full(`uniform float z;out vec4 o;
vec3 g3(vec3 i,float P){return h33(mod(i,P)+P*1.37)*2.-1.;}
float gn(vec3 p,float P){vec3 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.);
#define G(a) dot(g3(i+a,P),f-a)
 return mix(mix(mix(G(vec3(0,0,0)),G(vec3(1,0,0)),u.x),mix(G(vec3(0,1,0)),G(vec3(1,1,0)),u.x),u.y),mix(mix(G(vec3(0,0,1)),G(vec3(1,0,1)),u.x),mix(G(vec3(0,1,1)),G(vec3(1,1,1)),u.x),u.y),u.z);}
float wn(vec3 p,float P){vec3 i=floor(p),f=p-i;float d=1.;for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){vec3 g=vec3(x,y,z);vec3 r=g+h33(mod(i+g,P)+P*3.1)-f;d=min(d,dot(r,r));}return 1.-sqrt(d);}
void main(){vec3 p=vec3(uv,z);
 float pf=gn(p*4.,4.)*.55+gn(p*8.,8.)*.28+gn(p*16.,16.)*.14;
 o=vec4(pf*.8+.5,wn(p*4.,4.),wn(p*9.,9.),wn(p*20.,20.)*.65+wn(p*38.,38.)*.35);}`);
  const pN2 = full(`out vec4 o;
float vn(vec2 p,float P){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
#define R(a) h12(mod(i+a,P)+P*2.7)
 return mix(mix(R(vec2(0,0)),R(vec2(1,0)),f.x),mix(R(vec2(0,1)),R(vec2(1,1)),f.x),f.y);}
float fb(vec2 p,float P){float a=0.,m=.5;for(int k=0;k<6;k++){a+=m*vn(p*P,P);m*=.5;P*=2.;}return a/.984;}
void main(){o=vec4(fb(uv,4.),fb(uv+.37,8.),vn(uv*16.,16.),fb(uv+.71,24.));}`);

  // ---------- clouds: one tile of a key picture ----------
  const pCloud = full(`uniform sampler3D N;uniform float T;layout(location=0) out vec4 o;layout(location=1) out vec4 o2;
const int NE=17;
const vec3 C[NE]=vec3[NE](
 vec3(-10.6,6.3,9.),vec3(-7.4,5.0,9.5),vec3(-4.7,3.9,10.),vec3(-2.3,2.7,10.6),vec3(-.2,1.75,11.2),vec3(-7.,2.7,10.),
 vec3(2.6,2.1,13.),vec3(3.2,4.2,13.),vec3(2.9,6.2,13.2),vec3(5.2,3.4,13.),vec3(6.1,1.9,13.4),vec3(4.6,5.3,13.),
 vec3(-17.,1.9,21.),vec3(-12.,1.5,22.),vec3(15.5,1.3,24.),vec3(24.,3.4,25.),vec3(20.,2.4,25.));
const vec3 S[NE]=vec3[NE](
 vec3(3.6,1.9,2.4),vec3(3.2,1.8,2.4),vec3(2.8,1.7,2.2),vec3(2.4,1.35,2.),vec3(2.4,.95,1.9),vec3(5.,1.2,2.4),
 vec3(3.6,1.35,2.4),vec3(2.5,2.0,2.1),vec3(1.75,1.55,1.7),vec3(2.0,1.7,1.9),vec3(2.1,1.0,1.8),vec3(1.5,1.4,1.5),
 vec3(4.6,1.5,2.5),vec3(4.4,.95,2.4),vec3(5.,.55,2.2),vec3(3.4,.45,1.6),vec3(4.4,.5,2.));
float env(vec3 p){float a=0.;for(int i=0;i<NE;i++){vec3 q=(p-C[i])/(S[i]*(1.+.07*sin(T*.011*(1.+float(i)*.17)+float(i)*2.4)));float v=1.-length(q);a+=exp(v*7.);}
 return log(a)/7.-max(0.,.95-p.y)*1.6;}
float dens(vec3 p,float e,bool fine){
 vec3 w=vec3(T*WIND,-T*.004,0.);
 vec4 n=texture(N,(p-w)*.098);
 float b=n.g*.62+n.b*.38;
 float s=e*1.20+(b-.52)*1.55+(n.r-.5)*.75;
 if(fine&&s>-.25){vec4 m=texture(N,(p-w*1.12+n.rgb*.35)*.37);float d=m.g*.58+m.b*.30+m.a*.12;s+=(d-.55)*.86;
  if(s>-.1&&s<.4){float k=texture(N,(p-w*1.2)*1.31).b;s+=(k-.5)*.13;}}
 return s;}
void main(){
 vec2 sl=vec2((uv.x*2.-1.)*FX*1.04,uv.y*(1.-HOR)*2.*FY*1.04-.004);
 vec3 rd=normalize(vec3(sl,1.));float jit=h12(gl_FragCoord.xy);
 float t=7.,Tr=1.,dz=0.,dw=0.;vec3 L=vec3(0);
 float mu=dot(rd,SUN);
 float ph=mix(.75,1.9,pow(sat(mu*.5+.5),3.));
 for(int i=0;i<260;i++){
  if(t>31.||Tr<.012)break;
  vec3 p=rd*(t+jit*.05);float e=env(p);
  if(e<-.85){t+=max(.12,(-e-.83)*1.4);continue;}
  float s=dens(p,e,true);
  if(s>0.){
   float den=sat(s*4.5)*12.;
   float od=0.,l=.07;vec3 q=p;
   for(int j=0;j<6;j++){q+=SUN*l;float ee=env(q);if(ee>-.85)od+=sat(dens(q,ee,j<4)*4.5)*12.*l;l*=1.75;}
   float up=0.;{vec3 a=p+vec3(-.1,.5,-.25);float ee=env(a);up=sat(dens(a,ee,false)*2.5);}
   float sunL=exp(-od*.80)*.86+exp(-od*.20)*.20+exp(-od*.05)*.045;
   float pow_=1.-exp(-den*.32-sat(s)*3.);
   float hgt=sat((p.y-.6)/6.5);
   vec3 sc=mix(vec3(1.45,.62,.25),vec3(1.95,1.16,.56),exp(-od*.45))*.90*.88*sunL*ph*mix(.5,1.,pow_)*mix(.62,1.,smoothstep(-1.1,.5,sl.x));
   vec3 am=mix(vec3(.030,.044,.070),vec3(.070,.112,.180),hgt)*mix(1.7,.40,up)*(.72+.55*exp(-od*.03));
   am+=vec3(.10,.050,.028)*sat(1.-hgt*2.2)*smoothstep(-.3,.9,sl.x);
   float a=1.-exp(-den*.055);
   vec3 col=sc+am;
   float hz=1.-exp(-max(t-9.,0.)*.022-exp(-p.y*1.1)*.30);
   col=mix(col,skyCol(vec2(sl.x,.03))*.55,hz);
   L+=Tr*a*col;dz+=Tr*a*(1./rd.z/t);dw+=Tr*a;Tr*=1.-a;
   t+=.055;
  }else t+=max(.055,-s*.24);
 }
 o=vec4(L,1.-Tr);o2=vec4(dw>0.?dz/dw:1./14.,0,0,1);
}`.replace(/WIND/g, '(-.034)'));

  // ---------- backdrop: sky, clouds, far land ----------
  const pSky = full(`uniform sampler2D M;uniform float T;layout(location=0) out vec4 o;layout(location=1) out vec4 o2;void main(){vec2 sl=vec2((uv.x*2.-1.)*FX,(uv.y-HOR)*2.*FY);
 vec3 c;c=skyCol(sl);
  // high thin cloud, drawn on a flat layer
  vec2 q=vec2(sl.x,1.)/(max(sl.y,0.)+.16);q=mat2(.86,.5,-.5,.86)*q;
  float a=texture(M,q*vec2(.030,.155)+vec2(T*.00035,0.)).r,b=texture(M,q*vec2(.10,.42)+vec2(T*.0006,.3)).g;
  float ci=smoothstep(.44,.74,a*.72+b*.34)*smoothstep(.0,.12,sl.y)*smoothstep(-.9,.7,sl.x);
  c=mix(c,vec3(1.05,.80,.60)*mix(.55,1.05,smoothstep(-.4,1.,sl.x)),ci*.85);
 vec2 s=sl-vec2(1.45,.44);float an=atan(s.y,-s.x);
 float ra=texture(M,vec2(an*.42+T*.0007,.31)).r*.65+texture(M,vec2(an*1.3-T*.0011,.77)).r*.35;
 vec3 f=vec3(.85,.55,.30)*smoothstep(.47,.74,ra)*exp(-length(s)*1.15)*.36*smoothstep(-.30,.0,sl.y);
 o=vec4(c,1);o2=vec4(f,1);}`);
  const pBack = full(`uniform sampler2D KA,KB,DA,DB,M,L0,L1,SK,SF;uniform float w,ta,tb,T;uniform vec2 cam;out vec4 o;
vec4 key(sampler2D k,sampler2D d,vec2 c,float dt){
 vec2 off=vec2(-.034,-.004)*dt*texture(d,c).r/vec2(2.*FX*1.04,(1.-HOR)*2.*FY*1.04);return texture(k,c-off);}
void main(){
 vec2 sl=vec2((uv.x*2.-1.)*FX,(uv.y-HOR)*2.*FY);vec3 c;
 if(sl.y>0.){
  c=texture(SK,uv).rgb;
  vec2 cu=vec2(sl.x/(FX*1.04)*.5+.5,(sl.y+.004)/((1.-HOR)*2.*FY*1.04));
  vec4 k=mix(key(KA,DA,cu,T-ta),key(KB,DB,cu,T-tb),w);
  c=c*(1.-k.a)+k.rgb;
 }
 {vec2 lu=vec2(uv.x,uv.y/LTOP);vec4 l0=lu.y<1.?texture(L0,lu):vec4(0),l1=lu.y<1.?texture(L1,lu):vec4(0);
 if(l1.a>.01){
  float d=l1.a;vec2 p=vec2(sl.x*d,d);float cov=smoothstep(.0,.6,l0.a);float wa=sat(l0.a-1.);
  float sh=smoothstep(.40,.60,textureLod(M,p*vec2(.040,.050)+vec2(T*.0013,0.),0.).g);
  vec3 g=l1.rgb+l0.rgb*mix(.10,1.25,sh);
  float glm=textureLod(M,vec2(p.x*2.3,p.y*.9)+vec2(T*.011,T*.004),max(0.,log2(d*d*.9)*.5)).a;
  vec3 wc=mix(vec3(.10,.14,.19),vec3(1.05,.72,.46),smoothstep(-.7,1.1,sl.x+glm*.6-.3))*mix(.55,1.1,glm);
  g=mix(g,wc,wa);
  float hz=1.-exp(-d*.060-smoothstep(9.,30.,d)*.9);vec3 hc=mix(vec3(.085,.110,.150),vec3(.62,.38,.24),pow(smoothstep(-.75,1.2,sl.x),1.9));
  g=mix(g,hc,hz);
  float mi=smoothstep(.46,.72,textureLod(M,p*vec2(.05,.13)+vec2(T*.0016,.0),0.).r)*exp(-d*.04)*smoothstep(1.5,5.,d)*(1.-smoothstep(-.02,.02,sl.y));
  g=mix(g,hc*1.1+.025,mi*.45);
  c=mix(c,g,cov);
 } }
 float band=exp(-abs(sl.y)*22.);c=mix(c,mix(vec3(.105,.130,.170),vec3(.86,.53,.32),pow(smoothstep(-.8,1.15,sl.x),1.8)),band*.42);
 // light shafts from the hidden sun, right
 c+=texture(SF,uv).rgb;
 o=vec4(grade(c,gl_FragCoord.xy),1);}`, '.9999');

  // far land: marched once at the start (relief, woods, rivers, sun shadows); shown with moving cloud shadows, mist, glitter
  const pLand = full(`uniform sampler2D M;layout(location=0) out vec4 o;layout(location=1) out vec4 o2;
float ht(vec2 p,int q){vec2 r=mat2(.8,.6,-.6,.8)*p;
 float h=(textureLod(M,p*.062+.13,0.).r-.47)*.62+.082+(textureLod(M,r*.19,0.).r-.5)*.20;
 if(q>0)h+=(textureLod(M,r*.55+.4,0.).g-.5)*.060;if(q>1)h+=(textureLod(M,p*1.9,0.).g-.5)*.016+(textureLod(M,r*5.,0.).a-.5)*.005;
 float rv=abs(textureLod(M,p*vec2(.030,.055)+.61,0.).r-.5+(textureLod(M,r*.16,0.).g-.5)*.12);h=mix(-.03,h,smoothstep(.006,.045,rv));
 float m=smoothstep(15.,30.,p.y)*(1.-abs(2.*textureLod(M,vec2(p.x*.016+.05,p.y*.02),0.).r-1.));h+=m*m*mix(1.9,.5,smoothstep(-22.,12.,p.x));
 return h;}
void main(){vec2 sl=vec2((uv.x*2.-1.)*FX,(uv.y*LTOP-HOR)*2.*FY);const float E=.34;float t=.7,pt=t,hit=0.;
 for(int i=0;i<520;i++){float y=E+sl.y*t;float h=max(ht(vec2(sl.x*t,t),t<9.?1:0),0.);if(y<h){hit=1.;break;}pt=t;t+=max(t*.0045,(y-h)*.35);if(t>46.)break;}
 if(hit<.5){o=o2=vec4(0);return;}
 for(int i=0;i<9;i++){float m=.5*(pt+t);if(E+sl.y*m<max(ht(vec2(sl.x*m,m),2),0.))t=m;else pt=m;}
 vec2 p=vec2(sl.x*t,t);float e=max(.012,t*.0035);float h=ht(p,2);float wa=smoothstep(.004,-.004,h);
 vec3 n=normalize(vec3(ht(p-vec2(e,0),2)-ht(p+vec2(e,0),2),2.*e*.55,ht(p-vec2(0,e),2)-ht(p+vec2(0,e),2)));
 float sh=1.,l=.02;for(int i=0;i<26;i++){vec3 q=vec3(p.x,h,p.y)+normalize(vec3(.9,.2,.06))*l;sh=min(sh,sat(.5+(q.y-ht(q.xz,1))*30./(1.+l)));l*=1.24;}
 float lod=max(0.,log2(t*t*.12));
 float f=textureLod(M,p*.33,0.).g,fi=textureLod(M,p*2.7,lod).a,tr=textureLod(M,p*9.,lod+1.).b;
 vec3 al=mix(vec3(.050,.085,.022),vec3(.125,.150,.040),smoothstep(.35,.65,f));al=mix(al,vec3(.19,.155,.07),smoothstep(.55,.72,fi)*.6);
 float wood=smoothstep(.50,.58,textureLod(M,p*.27+.7,0.).r+(tr-.5)*.16)*smoothstep(.01,.04,h);al=mix(al,vec3(.018,.034,.014)*(.5+tr),wood*.85);
 al=mix(al,vec3(.12,.115,.11),smoothstep(.45,.9,h));
 al=mix(al,vec3(.17,.14,.08),smoothstep(.022,.008,h)*.7);
 float df=sat(dot(n,normalize(vec3(.88,.42,.05))));
 o=vec4(al*vec3(4.6,3.05,1.75)*df*sh,1.+wa);o2=vec4(al*mix(vec3(.36,.46,.62),vec3(.55,.52,.52),smoothstep(-1.,1.,sl.x))*(.45+.55*n.y),t);}`);

  const pCopy = full(`uniform sampler2D I;out vec4 o;void main(){o=vec4(texture(I,uv).rgb+(h12(gl_FragCoord.xy)-.5)/255.,1);}`, '.9999');

  // ---------- hill, grass ----------
  const HILL = `uniform sampler2D M;uniform float T;uniform vec3 cam;
float hill(vec2 p){
 float a=length((p-vec2(4.4,18.5))*vec2(.105,.15));
 float h=-3.9+2.55*exp(-a*a*1.15);
 h+=1.35*exp(-pow(length((p-vec2(-5.6,14.))*vec2(.13,.17)),2.));
 h+=1.95*exp(-pow(length((p-vec2(.6,-.6))*vec2(.12,.23)),2.));
 h-=smoothstep(19.5,34.,p.y)*7.+smoothstep(9.,20.,p.x)*2.6;
 return h+(textureLod(M,p*.021,0.).r-.5)*1.15+(textureLod(M,p*.085,0.).g-.5)*.34;}
vec4 proj(vec3 p){p-=cam;return vec4(p.x/FX,p.y/FY+(HOR*2.-1.)*p.z,p.z*1.0-.8*2.*.5,p.z);}
float gust(vec2 p){vec2 q=p*vec2(.030,.022)+vec2(T*.050,T*.007);float a=textureLod(M,q,0.).r,b=textureLod(M,p*.085+vec2(T*.105,0.),0.).g;return smoothstep(.36,.70,a)*.75+smoothstep(.35,.7,b)*.35;}
float lightAt(vec2 p){return mix(.30,1.,smoothstep(.40,.60,textureLod(M,p*vec2(.017,.024)+vec2(T*.0040,.21),0.).g));}
vec3 airy(vec3 c,vec3 p){float d=p.z;return mix(c,vec3(.17,.17,.155)+vec3(.24,.13,.04)*smoothstep(-8.,16.,p.x),1.-exp(-d*.0085));}
`;
  const pHill = prog(HEAD + HILL + `out vec3 P;void main(){vec2 g=vec2(gl_VertexID%2+((gl_VertexID/2)%NX),(gl_VertexID/2)/NX);
 int c=gl_VertexID%6,q=gl_VertexID/6;vec2 a=vec2(q%48,q/48)+vec2(c==1||c==2||c==4?1:0,c==2||c==4||c==5?1:0);
 float z=.7+36.*pow(a.y/42.,1.7);float x=(a.x/48.*2.-1.)*(z*1.15+2.);P=vec3(x,hill(vec2(x,z))-.02,z);gl_Position=proj(P);}`.replace(/vec2 g=.*?;\n/, '\n'),
    HEAD + HILL + `in vec3 P;out vec4 o;void main(){float n=texture(M,P.xz*.6).a;vec3 c=vec3(.012,.022,.007)*(.5+n)+vec3(.03,.045,.008)*lightAt(P.xz)*n;o=vec4(grade(airy(c,P),gl_FragCoord.xy),1);}`);

  const BLADE = `uniform float cnt;
// root of blade i: evenly spread on the picture, not on the ground, so near and far grass look equally dense
vec3 root(float id,float n,float z0,float z1,out vec3 r){r=h31(id+n*.013);float z=z0*pow(z1/z0,id/cnt);   // in order of distance: near blades hide far ones before those are painted
 float x=(r.x*2.-1.)*(z*1.14+1.1);return vec3(x,0.,z);}
// a blade is an arc: bent by lean + wind; returns the point at height k and its tangent
vec3 arc(float k,float len,vec2 dir,float bend,out vec3 tan_){float a=bend*k;float s=bend<.05?k:(1.-cos(a))/bend,u=bend<.05?k:sin(a)/bend;tan_=vec3(dir.x*sin(a),cos(a),dir.y*sin(a));return vec3(dir.x*s,u,dir.y*s)*len;}
void wind(vec3 p,vec3 r,out vec2 dir,out float bend,out float g){g=gust(p.xz);
 float fl=sin(T*(3.1+r.x*2.3)+r.y*40.+p.x*1.7)*(.05+.10*g)+sin(T*1.3+p.x*.6+p.z*.4+r.z*6.)*.07;
 float th=(r.y-.5)*2.3*(1.-.62*g);dir=normalize(vec2(-1.,.0)+vec2(.35*(r.z-.5),th));bend=.42+r.z*.45+g*1.05+fl;}
`;
  // Per blade: fixed data once (S0 root+length, S1 random+clump, S2 dryness, stalk), wind + light once per frame (SW).
  // The blade's corners then only read their own four texels: looking the noise up per corner cost 21 ms on the 760M.
  const pStat = full(HILL + BLADE + `uniform float n,z0,z1,fl;layout(location=0) out vec4 a;layout(location=1) out vec4 b;layout(location=2) out vec4 c;
void main(){ivec2 i=ivec2(gl_FragCoord.xy);float id=float(i.x+i.y*512);vec3 r;vec3 p=root(id,n,z0,z1,r);p.y=hill(p.xz);
 if(fl>.5){float cl=textureLod(M,p.xz*.055+.27,0.).r+(textureLod(M,p.xz*.31,0.).b-.5)*.16+(r.z-.5)*.10;a=vec4(p,step(.500,cl));b=vec4(r,0);c=vec4(h31(id*1.7+9.),0);return;}
 float cl=textureLod(M,p.xz*.13+.5,0.).g,cl2=textureLod(M,p.xz*.045,0.).b;
 float st=step(.955,fract(r.x*7.3+r.y*3.1));float len=mix(.22,.58,r.y)*mix(.50,1.65,smoothstep(.3,.7,cl))*(1.+st*.55);
 len*=1.-.45*smoothstep(1.2,.2,length((p.xz-vec2(4.4,18.3))*vec2(1.,.8)));
 a=vec4(p,len);b=vec4(r,cl);c=vec4(cl2,st,0,0);}`);
  const pWind = full(HILL + BLADE + `uniform sampler2D S0,S1;out vec4 o;void main(){ivec2 i=ivec2(gl_FragCoord.xy);vec3 b=texelFetch(S0,i,0).xyz,r=texelFetch(S1,i,0).xyz;
 vec2 d;float be,g;wind(b,r,d,be,g);o=vec4(d*be,g,lightAt(b.xz));}`);
  const PICK = `uniform sampler2D S0,S1,S2,SW;uniform int vpb;ivec2 at(){int i=gl_VertexID/vpb;return ivec2(i&511,i>>9);}
`;
  const pGrass = prog(HEAD + HILL + BLADE + PICK + `uniform float seg,px,wq;float id0(){return float((gl_VertexID/vpb)&1023);}out vec3 c;
void main(){ivec2 i=at();vec4 s0=texelFetch(S0,i,0),s1=texelFetch(S1,i,0),s2=texelFetch(S2,i,0),sw=texelFetch(SW,i,0);
 vec3 b=s0.xyz,r=s1.xyz;float len=s0.w,cl=s1.w,cl2=s2.x,st=s2.y;
 int vi=gl_VertexID%vpb;float k=floor(float(vi)/2.)/seg,sd=float(vi%2)*2.-1.;
 float bend=length(sw.xy),g=sw.z,li=sw.w;vec2 dir=sw.xy/bend;vec3 tg;vec3 q=b+arc(k,len,dir,bend,tg);
 float w=wq*max(.0042*(.6+r.x*.9),b.z*${(1.6 * FY / 1440).toFixed(7)})*(1.-pow(k,1.8));w=max(w,b.z*px*mix(.62,.30,step(.99,k)));   // never thinner than a pixel: no sparkling tips

 vec4 pc=proj(q),pt=proj(q+tg*.02);vec2 d=normalize((pt.xy/pt.w-pc.xy/pc.w)*vec2(16./9.,1.)+1e-6);
 pc.xy+=vec2(-d.y,d.x)*vec2(9./16.,1.)*sd*w/FY*vec2(1.);gl_Position=pc;
 float dry=sat(smoothstep(.40,.72,cl2)*.75+r.z*.35+st*.8);vec3 lo=vec3(.005,.011,.005),mi=mix(vec3(.022,.050,.014),vec3(.058,.070,.017),dry*.8+r.x*.2),hi=mix(vec3(.17,.23,.040),vec3(.50,.37,.115),dry);
 c=mix(lo,mi,smoothstep(0.,.65,k));
 float back=pow(k,1.7)*li;                                         // light through the blade tips
 c=mix(c,hi,back*(.30+.42*g)*(.6+.8*r.y));
 float sp=pow(sat(1.-abs(dot(normalize(tg),normalize(SUN+vec3(0,.3,-1.))))),6.);c+=vec3(.62,.50,.25)*sp*li*k*(.05+.20*g);
 c*=mix(.34,1.25,li)*mix(.60,1.20,smoothstep(-9.,11.,b.x))*mix(.75,1.15,smoothstep(.35,.65,cl));
 c*=mix(.22,1.,smoothstep(.8,5.5,b.z));                            // the nearest blades stay dark, they frame the picture
 c=grade(airy(c,b)*(1.-.22*sd),vec2(id0(),3.));}`,
    HEAD + `in vec3 c;out vec4 o;void main(){o=vec4(c,1);}`);

  const pFlower = prog(HEAD + HILL + BLADE + PICK + `uniform float px;out vec2 q;out vec3 c;out float s;flat out float R;
void main(){ivec2 i=at();vec4 s0=texelFetch(S0,i,0),sw=texelFetch(SW,i,0);vec3 r=texelFetch(S1,i,0).xyz,r2=texelFetch(S2,i,0).xyz,b=s0.xyz;float on=s0.w;
 if(on<.5){gl_Position=vec4(2,2,2,1);return;}
 float len=mix(.34,.80,r2.x);float bend=length(sw.xy),li=sw.w;vec2 dir=sw.xy/bend;vec3 tg;vec3 p=b+arc(1.,len,dir,bend*.72,tg);
 int v=gl_VertexID%6;vec2 k=vec2(v==1||v==2||v==4?1.:-1.,v==2||v==4||v==5?1.:-1.);
 float sz=mix(.022,.046,r2.y*r2.y)*on;sz=max(sz,b.z*px*1.3*on);
 float a=r2.z*6.28+sin(T*1.7+r.x*30.)*.12;vec2 kk=mat2(cos(a),sin(a),-sin(a),cos(a))*k;
 vec4 pc=proj(p);float sq=mix(.45,.95,r2.x);vec2 rot=k;q=kk;pc.xy+=vec2(rot.x/FX,rot.y*sq/FY)*sz;gl_Position=pc;R=r2.x;
 c=mix(vec3(.62,.60,.62),vec3(.86,.60,.62),step(.74,r2.y))*mix(.16,1.,li)*mix(vec3(.8,.9,1.1),vec3(1.1,.95,.74),li);c*=mix(.7,1.1,smoothstep(-9.,11.,b.x))*mix(.5,1.,smoothstep(1.5,4.,b.z));c=airy(c,b);s=li;}`,
    HEAD + `in vec2 q;in vec3 c;in float s;flat in float R;out vec4 o;void main(){float r=length(q),a=atan(q.y,q.x);float n=5.;
 float pe=.62+.36*pow(abs(cos(a*n*.5)),.55);float d=r-pe;if(d>0.)discard;
 vec3 k=c*(.50+.62*r)*(.80+.38*q.x);k*=1.-.22*pow(abs(sin(a*n*.5)),8.);k=mix(vec3(.55,.33,.05)*(.3+.7*s),k,smoothstep(.13,.22,r));o=vec4(grade(k,gl_FragCoord.xy),1);}`);

  // ---------- the traveller: a drawn shape with a coat and a scarf that follow the wind ----------
  const FIG = [4.4, 18.3];
  const pFig = prog(HEAD + HILL + `out vec2 q;flat out float G;void main(){int v=gl_VertexID%6;vec2 k=vec2(v==1||v==2||v==4?1.:0.,v==2||v==4||v==5?1.:0.);
 vec2 b=vec2(${FIG[0]},${FIG[1]});q=vec2(mix(-1.75,.75,k.x),mix(-.05,2.05,k.y));G=gust(b);vec3 p=vec3(b.x+q.x,hill(b)+.10+q.y,b.y);gl_Position=proj(p);}`,
    HEAD + `in vec2 q;flat in float G;uniform float T;out vec4 o;
float cap(vec2 p,vec2 a,vec2 b,float r0,float r1){vec2 d=b-a;float h=sat(dot(p-a,d)/dot(d,d));return length(p-a-d*h)-mix(r0,r1,h);}
float smin(float a,float b,float k){float h=sat(.5+.5*(b-a)/k);return mix(b,a,h)-k*h*(1.-h);}
float coat(vec2 p){float y=(1.47-p.y)/1.02;float yy=sat(y);
 float blow=yy*yy*(.20+.22*G),fl=sin(T*4.2-yy*5.5)*.035*yy+sin(T*2.6-yy*3.)*.03*yy;
 float r=.165+.055*smoothstep(0.,.18,yy)+.03*yy,l=-.165-.055*smoothstep(0.,.18,yy)-blow-fl;
 float hem=.06*sin(p.x*13.+T*3.)*yy*.4;
 return max(max(p.x-r,l-p.x)*.93,max(p.y-1.50+abs(p.x)*.45,.45+hem+(p.x+.1)*-.22*(.5+G)-p.y));}
float body(vec2 p){float d=coat(p);
 d=min(d,cap(p,vec2(-.075,.62),vec2(-.10,.03),.072,.048));d=min(d,cap(p,vec2(.075,.62),vec2(.105,.03),.072,.048));
 d=min(d,cap(p,vec2(.105,.03),vec2(.15,.015),.04,.03));
 d=min(d,cap(p,vec2(.19,1.36),vec2(.235,.92),.062,.045));
 float hd=length((p-vec2(.004,1.675))*vec2(1.,.86))-.098;
 float hair=cap(p,vec2(-.02,1.73),vec2(-.11-.05*G,1.70+.012*sin(T*6.)),.085,.018);
 d=min(d,smin(hd,hair,.04));return smin(d,cap(p,vec2(0,1.47),vec2(0,1.6),.055,.05),.03);}
float scarf(vec2 p){float x=-p.x;float k=sat(x/1.25);float y=1.50+.10*k+(.20*G-.12)*k+sin(x*6.2+T*5.6)*.075*k+sin(x*11.+T*8.3)*.024*k;
 float th=.050*(1.-.35*k)+.012*sin(x*9.+T*5.);float a=max(abs(p.y-y)-th,max(-x-.02,x-1.05-.2*G));
 float n=cap(p,vec2(-.085,1.515),vec2(.085,1.505),.052,.05);return min(a,n);}
void main(){float w=fwidth(q.y);float b=body(q),s=scarf(q);
 float a=1.-smoothstep(-w*.6,w*.6,min(b,s));if(a<.01)discard;
 float rim=smoothstep(.026,.0,-b)*smoothstep(.012,.04,body(q+vec2(.05,.012))-b);
 float fold=sin(q.x*38.+q.y*6.+sin(T*2.+q.y*5.)*1.2)*.5+.5;
 vec3 c=mix(vec3(.010,.013,.020),vec3(.030,.034,.046),fold*.6*smoothstep(.3,1.4,q.y))+vec3(.95,.58,.30)*rim*.55;
 if(s<b||(q.y>1.44&&s<0.)){float sh=.5+.5*sin(-q.x*6.2+T*5.6+1.2);c=mix(vec3(.16,.014,.016),vec3(.62,.075,.050),sh*.75+.1);}
 o=vec4(grade(c,gl_FragCoord.xy),a);}`);

  // ---------- birds and seeds ----------
  const pBird = prog(HEAD + `uniform float T,asp,px;uniform vec3 cam;out float a;out vec3 c;void main(){float id=float(gl_InstanceID);vec3 r=h31(id+3.),f=h31(floor(id/16.)+51.);
 float far=step(16.,id);float z=mix(60.+r.z*50.,170.+f.z*160.+r.z*50.,far);
 float sp=mix(6.5,7.5,f.x);float span=z*2.9+60.;float x=mod(f.x*span+r.x*mix(46.,58.,far)-T*sp,span)-span*.5;
 float y=mix(5.+r.y*17.,6.+f.y*46.+r.y*16.,far)+sin(T*.23+r.x*20.)*2.5+sin(T*.11+f.y*9.)*5.;z+=sin(T*.17+r.y*30.)*9.;x+=sin(T*.31+r.z*40.)*4.;
 float ph=T*(6.5+r.x*2.5)+r.y*30.;float glm=smoothstep(-.25,.35,sin(T*.45+r.z*30.));float fl=sin(ph)*mix(.16,.75,glm)+.16;
 int v=gl_VertexID%6;float sd=gl_VertexID<6?-1.:1.;            // each wing: inner and outer part
 vec2 p;float w1=.34;vec2 el=vec2(.30*sd,fl*.30),ti=el+vec2(.42*sd,(fl*.55-.12*cos(ph)*glm)*.42);
 if(v==0)p=vec2(0,.06);if(v==1)p=vec2(0,-.07);if(v==2)p=el+vec2(0,.02);if(v==3)p=el+vec2(0,.035);if(v==4)p=el+vec2(.0,-.05);if(v==5)p=ti;
 p*=1.45;p.x*=.86;vec3 P=vec3(x+p.x,y+p.y+sin(ph)*-.06,z)-cam;gl_Position=vec4(P.x/FX,P.y/FY+(HOR*2.-1.)*P.z,0.,P.z);
 a=mix(.92,.55,far);c=mix(vec3(.035,.045,.06),vec3(.50,.42,.36),far*step(.45,r.y));}`,
    HEAD + `in float a;in vec3 c;out vec4 o;void main(){o=vec4(grade(c,gl_FragCoord.xy),a);}`);
  const pSeed = prog(HEAD + HILL + `uniform float px;out vec2 q;out float a;void main(){float id=float(gl_InstanceID);vec3 r=h31(id+7.),s=h31(id*3.1+1.);
 float z=1.6*pow(17.,r.z);float sp=mix(.55,1.5,s.x);float span=z*2.3+3.;float x=mod(r.x*span-T*sp,span)-span*.5;
 float y=mix(-2.2,1.9,r.y)*mix(.5,1.6,z/27.)+sin(T*.5*s.y+r.x*30.)*.35+sin(T*1.3+s.z*30.)*.07;x+=sin(T*.7+s.y*30.)*.2;
 int v=gl_VertexID%6;q=vec2(v==1||v==2||v==4?1.:-1.,v==2||v==4||v==5?1.:-1.);
 float blur=smoothstep(4.,1.6,z);float sz=max(.011+.016*s.z+.022*blur,z*px*1.5);
 vec4 p=proj(vec3(x,y,z));p.xy+=q/vec2(FX,FY)*sz;gl_Position=p;
 float tw=.55+.45*sin(T*(1.+2.*s.x)+s.y*40.);float ed=smoothstep(.5,.42,abs(x/span));a=tw*ed*mix(.62,.12,blur)*mix(.45,1.,smoothstep(-.8,.9,x/z));}`,
    HEAD + `in vec2 q;in float a;out vec4 o;void main(){float r=length(q);float d=exp(-r*r*3.2)*smoothstep(1.,.8,r);o=vec4(vec3(.98,.80,.56)*d*a*.85,0.);}`);

  // ---------- resources ----------
  // the driver compiles beside the page: wait for it instead of stopping the interface
  const nap = ms => new Promise(z => setTimeout(z, ms)), par_ = gl.getExtension('KHR_parallel_shader_compile');
  const all = { pN3, pN2, pCloud, pLand, pSky, pStat, pWind, pBack, pCopy, pHill, pGrass, pFlower, pFig, pBird, pSeed };
  for (const k in all) {
    while (par_ && !gl.isContextLost() && !gl.getProgramParameter(all[k], par_.COMPLETION_STATUS_KHR)) await nap(30);
    if (gl.isContextLost()) throw new Error('graphics reset');
    all[k].done(); await nap(0);
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const tex = (target, f) => { const t = gl.createTexture(); gl.bindTexture(target, t); f(); return t; };
  const par = (t, w, f, mf) => { gl.texParameteri(t, gl.TEXTURE_WRAP_S, w); gl.texParameteri(t, gl.TEXTURE_WRAP_T, w); if (t === gl.TEXTURE_3D) gl.texParameteri(t, gl.TEXTURE_WRAP_R, w); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, f); gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, mf || f); };
  const NS = 128, fb = gl.createFramebuffer();
  const n3 = tex(gl.TEXTURE_3D, () => { gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, NS, NS, NS); par(gl.TEXTURE_3D, gl.REPEAT, gl.LINEAR); });
  const n2 = tex(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 11, gl.RGBA16F, 1024, 1024); par(gl.TEXTURE_2D, gl.REPEAT, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR); });
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.disable(gl.DEPTH_TEST);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, n2, 0); gl.viewport(0, 0, 1024, 1024); gl.useProgram(pN2); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindTexture(gl.TEXTURE_2D, n2); gl.generateMipmap(gl.TEXTURE_2D);
  gl.viewport(0, 0, NS, NS); gl.useProgram(pN3); let slice = 0;
  function noiseSlices(k) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, NS, NS); gl.useProgram(pN3);
    for (; k-- && slice < NS; slice++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, n3, 0, slice); gl.uniform1f(pN3.u.z, (slice + .5) / NS); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  }
  const mkKey = () => {
    const c = tex(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, CW, CH); par(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, gl.LINEAR); });
    const d = tex(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, CW, CH); par(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, gl.LINEAR); });
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, d, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); return { c, d, f, t: 0, n: 0 };
  };
  const land = (() => {
    const w = W, h = Math.ceil(H * .47), mk = () => tex(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); par(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, gl.LINEAR); });
    const a = mk(), b = mk(), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    return { a, b, f, w, h, n: 0, N: 40 };
  })();
  function landStrip() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, land.f); gl.viewport(0, 0, land.w, land.h); gl.useProgram(pLand); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); bind(0, gl.TEXTURE_2D, n2); gl.uniform1i(pLand.u.M, 0);
    const s = Math.ceil(land.w / land.N); gl.scissor(land.n++ * s, 0, s, land.h); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
  }
  const target = (w, h, fmts, filter) => {
    const f = gl.createFramebuffer(), t = fmts.map(F => tex(gl.TEXTURE_2D, () => { gl.texStorage2D(gl.TEXTURE_2D, 1, F, w, h); par(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE, filter); }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0)); gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return { f, t, w, h };
  };
  const sky = target(640, 360, [gl.RGBA16F, gl.RGBA16F], gl.LINEAR);
  const Q = opt.quality || 1;
  const sets = { near: [26000 * Q, 1, 1, 5, 0], far: [74000 * Q, 2, 5, 25, 0], flowers: [15000, 78, 3.2, 23, 1] };
  for (const k in sets) {
    const [cnt, n, z0, z1, fl] = sets[k], h = Math.ceil(cnt / 512), a = target(512, h, [gl.RGBA32F, gl.RGBA32F, gl.RGBA32F], gl.NEAREST), w = target(512, h, [gl.RGBA16F], gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); gl.viewport(0, 0, 512, h); gl.useProgram(pStat); bind(0, gl.TEXTURE_2D, n2); gl.uniform1i(pStat.u.M, 0);
    gl.uniform1f(pStat.u.n, n); gl.uniform1f(pStat.u.z0, z0); gl.uniform1f(pStat.u.z1, z1); gl.uniform1f(pStat.u.fl, fl); gl.uniform1f(pStat.u.cnt, cnt); gl.drawArrays(gl.TRIANGLES, 0, 3);
    sets[k] = { n: Math.round(cnt), a, w };
  }
  // all blades of a set as ONE indexed mesh (AMD wastes most of its vertex work on tiny instanced strips)
  const mesh = (n, seg) => {
    const v = seg * 2 + 2, ix = new Uint32Array(n * seg * 6); let o = 0;
    for (let b = 0; b < n; b++) for (let j = 0; j < seg; j++) { const a = b * v + j * 2; ix[o++] = a; ix[o++] = a + 1; ix[o++] = a + 2; ix[o++] = a + 2; ix[o++] = a + 1; ix[o++] = a + 3; }
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); return { buf, count: ix.length, v, seg };
  };
  await nap(0); sets.near.m = mesh(sets.near.n, 5); await nap(0); sets.far.m = mesh(sets.far.n, 3); await nap(0);
  function blades(p, s) { pick(p, s); gl.uniform1f(p.u.seg, s.m.seg); gl.uniform1i(p.u.vpb, s.m.v); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s.m.buf); gl.drawElements(gl.TRIANGLES, s.m.count, gl.UNSIGNED_INT, 0); }
  // the backdrop (clouds, sky, land) moves a few pixels a second: a quarter of it is repainted per frame, in columns
  const PARTS = 4, BW = Math.min(W, 2880), BH = Math.round(BW * 9 / 16), backs = target(BW, BH, [gl.RGBA8], gl.LINEAR); let part = 0;
  function backdrop(cam, whole) {
    common(pBack, cam); const b = pBack.u; gl.bindFramebuffer(gl.FRAMEBUFFER, backs.f); gl.viewport(0, 0, BW, BH); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); bind(0, gl.TEXTURE_2D, n2);
    [[A.c, 'KA'], [B.c, 'KB'], [A.d, 'DA'], [B.d, 'DB'], [land.a, 'L0'], [land.b, 'L1'], [sky.t[0], 'SK'], [sky.t[1], 'SF']].forEach(([t, u], i) => { bind(1 + i, gl.TEXTURE_2D, t); gl.uniform1i(b[u], 1 + i); });
    gl.uniform1f(b.w, Math.min(1, Math.max(0, (T - A.t) / (B.t - A.t)))); gl.uniform1f(b.ta, A.t); gl.uniform1f(b.tb, B.t);
    if (!whole) { const w = Math.ceil(BW / PARTS); gl.enable(gl.SCISSOR_TEST); gl.scissor(part * w, 0, w, BH); part = (part + 1) % PARTS; }
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
  }
  let whole = true;
  function prepass() {
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); bind(0, gl.TEXTURE_2D, n2);
    gl.useProgram(pWind); gl.uniform1i(pWind.u.M, 0); gl.uniform1f(pWind.u.T, T); gl.uniform1i(pWind.u.S0, 1); gl.uniform1i(pWind.u.S1, 2);
    for (const k in sets) { const s = sets[k]; gl.bindFramebuffer(gl.FRAMEBUFFER, s.w.f); gl.viewport(0, 0, s.w.w, s.w.h); bind(1, gl.TEXTURE_2D, s.a.t[0]); bind(2, gl.TEXTURE_2D, s.a.t[1]); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, sky.f); gl.viewport(0, 0, sky.w, sky.h); gl.useProgram(pSky); gl.uniform1i(pSky.u.M, 0); gl.uniform1f(pSky.u.T, T); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function pick(p, s) { [s.a.t[0], s.a.t[1], s.a.t[2], s.w.t[0]].forEach((t, i) => { bind(1 + i, gl.TEXTURE_2D, t); const l = p.u[['S0', 'S1', 'S2', 'SW'][i]]; if (l) gl.uniform1i(l, 1 + i); }); }
  let A = mkKey(), B = mkKey(), C = mkKey();
  const TILES = TX * TY, tw = Math.ceil(CW / TX), th = Math.ceil(CH / TY);
  function tiles(k, upto) {   // draw cloud tiles of key picture k until `upto` are done
    if (k.n >= upto) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, k.f); gl.viewport(0, 0, CW, CH); gl.useProgram(pCloud); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST);
    bind(0, gl.TEXTURE_3D, n3); gl.uniform1i(pCloud.u.N, 0); gl.uniform1f(pCloud.u.T, k.t);
    for (; k.n < upto; k.n++) { gl.scissor((k.n % TX) * tw, Math.floor(k.n / TX) * th, tw, th); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.disable(gl.SCISSOR_TEST);
  }
  function bind(u, target, t) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(target, t); }

  // ---------- frame ----------
  let T = 1000 + (opt.t0 || 0), last = 0, raf = 0, ready = false, speed = opt.speed || 1, count = 0;
  A.t = T; B.t = T + KEY;
  function common(p, cam) { gl.useProgram(p); if (p.u.M) { gl.uniform1i(p.u.M, 0); } if (p.u.T) gl.uniform1f(p.u.T, T); if (p.u.cam) gl.uniform3f(p.u.cam, cam[0], cam[1], cam[2]); if (p.u.px) gl.uniform1f(p.u.px, 2 * FY / H); }
  function draw(only) {
    const on = k => !only || only === k;
    // the camera breathes a little: near grass moves against the far land
    const cam = [Math.sin(T * .061) * .16 + Math.sin(T * .023) * .10, Math.sin(T * .047 + 1) * .035, Math.sin(T * .031) * .08];
    prepass(); backdrop(cam, whole); whole = false; bind(0, gl.TEXTURE_2D, n2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.clear(gl.DEPTH_BUFFER_BIT);
    bind(0, gl.TEXTURE_2D, n2);
    common(pGrass, cam); const g = pGrass.u; gl.uniform1f(g.wq, Math.pow(Q, -.6));
    if (on('near')) { blades(pGrass, sets.near); }
    if (on('far')) { blades(pGrass, sets.far); }
    if (on('flowers')) { common(pFlower, cam); pick(pFlower, sets.flowers); gl.uniform1i(pFlower.u.vpb, 6); gl.drawArrays(gl.TRIANGLES, 0, 6 * sets.flowers.n); }
    if (on('hill')) { common(pHill, cam); gl.drawArrays(gl.TRIANGLES, 0, 48 * 42 * 6); }
    if (on('back')) { gl.useProgram(pCopy); bind(0, gl.TEXTURE_2D, backs.t[0]); gl.uniform1i(pCopy.u.I, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); bind(0, gl.TEXTURE_2D, n2); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    if (on('small')) { common(pBird, cam); gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, 88);
    common(pFig, cam); gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.blendFunc(gl.ONE, gl.ONE); common(pSeed, cam); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 150); }
  }
  const times = []; let long = 0;
  // even rhythm: every 2nd screen refresh at 120 Hz (every one at 60 Hz), never a rate in between
  const gaps = []; let every = 1, tick = 0, lateN = 0, bad = 0, lastRaf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (lastRaf) { gaps.push(now - lastRaf); if (gaps.length >= 40) { const m = gaps.sort((a, b) => a - b)[20]; every = Math.max(1, Math.round(1000 / m / (opt.fps || 60) - .1)); gaps.length = 0; } } lastRaf = now;
    if (ready && ++tick % every) return;
    const dt = last ? now - last : 0; last = now;
    if (!ready) {             // first pictures: spread over some frames as well
      if (slice < NS) { noiseSlices(8); return; }
      if (land.n < land.N) { landStrip(); return; }
      if (A.n < TILES) { tiles(A, Math.min(TILES, A.n + 8)); return; }
      if (B.n < TILES) { tiles(B, Math.min(TILES, B.n + 8)); return; }
      C.t = B.t + KEY; C.n = 0; ready = true; if (opt.onready) opt.onready();
    }
    if (dt) { times.push(dt); if (times.length > 600) times.shift(); if (dt > 25) long++; }
    T += Math.min(dt, 100) / 1000 * speed;
    tiles(C, Math.min(TILES, Math.ceil((T - A.t) / KEY * TILES * 1.08)));
    if (T >= B.t) { tiles(C, TILES); const o = A; A = B; B = C; C = o; C.t = B.t + KEY; C.n = 0; }
    draw(opt.only); count++;
    // late pictures: one step less resolution (smooth beats sharp); looks at 3 s at a time
    if (opt.busy && opt.busy()) lateN = bad = 0; else if (dt > 25) lateN++;   // a press may cost a picture: only moments of rest count
    if (count % 180 === 0) { bad = lateN > 8 ? bad + 1 : 0; if (bad > 1 && H > 1080 && !opt.fixed) { bad = 0; H = Math.max(1080, Math.round(H * .875 / 2) * 2); W = Math.round(H * 16 / 9); canvas.width = W; canvas.height = H; draw(); times.length = 0; long = 0; if (opt.onsize) opt.onsize(H); } lateN = 0; }
  }
  // measuring: real GPU time per picture (the read-back waits for the GPU)
  function bench(n = 60) {
    const px = new Uint8Array(4), sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }, t = f => { sync(); const a = performance.now(); f(); sync(); return performance.now() - a; };
    const run = this_ => { for (let i = 0; i < n; i++) { T += 1 / 120; draw(); } }; run(); const pic = t(run) / n, parts = {}; for (const k of ['none', 'near', 'far', 'flowers', 'hill', 'back', 'small']) parts[k] = +(t(() => { for (let i = 0; i < 20; i++) { T += 1 / 120; draw(k); } }) / 20).toFixed(2);
    const k = C.n; C.n = 0; const key = t(() => tiles(C, TILES)); C.n = Math.max(k, 0);
    return { size: W + 'x' + H, msPerPicture: +pic.toFixed(2), parts, cloudKeyMs: Math.round(key), cloudMsPerPictureAt120: +(key / KEY / 120).toFixed(2), gpu: (e => e && gl.getParameter(e.UNMASKED_RENDERER_WEBGL))(gl.getExtension('WEBGL_debug_renderer_info')) };
  }
  return {
    bench, gl, start() { if (!raf) { last = lastRaf = 0; raf = requestAnimationFrame(frame); } }, stop() { cancelAnimationFrame(raf); raf = 0; },
    get running() { return !!raf; }, get height() { return H; }, set speed(v) { speed = v; }, get T() { return T; }, get ready() { return ready; }, times, draw, reset() { times.length = 0; long = 0; },
    stats() { const s = [...times].sort((a, b) => a - b), n = s.length; return n ? { fps: +(1000 / (s.reduce((a, b) => a + b) / n)).toFixed(1), median: +s[n >> 1].toFixed(2), p99: +s[Math.floor(n * .99)].toFixed(2), max: +s[n - 1].toFixed(1), late: long, frames: n } : null; },
    info() { const s = this.stats(); return s ? `${W}x${H}  ${s.fps} fps  median ${s.median} ms  99% ${s.p99} ms  worst ${s.max} ms  late ${s.late}/${s.frames}` : 'clouds…'; },
    destroy() { this.stop(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
}
