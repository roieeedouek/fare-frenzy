#pragma once
#define NOISE R"(
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}
// halftone: dots on a tilted grid in world metres, gone before they get too small to draw steadily
float dots(vec2 p,float k){p=mat2(.707,.707,-.707,.707)*p;float w=max(length(dFdx(p)),length(dFdy(p)));vec2 q=fract(p)-.5;
  float r=length(q);return smoothstep(k*.62+w*.6,k*.62-w*.6,r)*smoothstep(.42,.16,w);}
// cut paper: a soft-edged step that is only ever one pixel wide
float cut(float e,float x){float w=fwidth(x)+1e-5;return smoothstep(e-w,e+w,x);}
)"
static const char *VS_MESH = R"(
layout(location=0) in vec3 aPos;layout(location=1) in vec4 aNor;layout(location=2) in vec2 aUv;layout(location=3) in vec4 aCol;
layout(location=4) in vec4 i0;layout(location=5) in vec4 i1;layout(location=6) in vec4 i2;layout(location=7) in vec4 iTint;
uniform mat4 uVP;
#ifndef DEPTH_ONLY
uniform mat4 uShadowVP;uniform vec3 uCam,uFwd;uniform vec2 uScroll;
out vec3 vW,vN;out vec2 vUv;out vec4 vC;out vec3 vS;out float vD;
#ifdef TINT_KEY
out vec4 vRaw;
#endif
#endif
void main(){vec4 p=vec4(aPos,1.);vec3 w=vec3(dot(i0,p),dot(i1,p),dot(i2,p));gl_Position=uVP*vec4(w,1.);
#ifndef DEPTH_ONLY
vW=w;vN=normalize(vec3(dot(i0.xyz,aNor.xyz),dot(i1.xyz,aNor.xyz),dot(i2.xyz,aNor.xyz)));vUv=aUv+uScroll;vC=aCol*iTint;
#ifdef TINT_KEY
vRaw=aCol;
#endif
vD=dot(w-uCam,uFwd);vS=(uShadowVP*vec4(w+vN*.14,1.)).xyz*.5+.5;
#endif
})";
static const char *FS_DEPTH = "void main(){}";
static const char *FS_MESH = NOISE R"(
in vec3 vW,vN;in vec2 vUv;in vec4 vC;in vec3 vS;in float vD;out vec4 o;
#ifdef TINT_KEY
in vec4 vRaw;
#endif
uniform sampler2D uMap,uEmap;uniform sampler2DShadow uShadow;
uniform vec3 uCam,uSunDir,uSun,uSky,uGnd,uFog,uTop,uMid,uLow,uSunC;uniform float uInk,uEmi,uLit,uRough,uMetal,uEnv,uAlpha,uTexel;
const float PI=3.14159265;
float shadow(vec3 n){
  if(vS.x<=0.||vS.x>=1.||vS.y<=0.||vS.y>=1.||vS.z>=1.)return 1.;
  // a smooth 5 x 5 tent from nine filtered samples: soft edges that do not crawl
  vec2 uv=vS.xy/uTexel+.5,st=fract(uv);uv=(floor(uv)-.5)*uTexel;
  vec3 wu=vec3(4.-3.*st.x,7.,1.+3.*st.x),wv=vec3(4.-3.*st.y,7.,1.+3.*st.y);
  vec3 ou=vec3((3.-2.*st.x)/wu.x-2.,(3.+st.x)/7.,st.x/wu.z+2.)*uTexel,ov=vec3((3.-2.*st.y)/wv.x-2.,(3.+st.y)/7.,st.y/wv.z+2.)*uTexel;
  float s=0.;for(int j=0;j<3;j++)for(int i=0;i<3;i++)s+=wu[i]*wv[j]*texture(uShadow,vec3(uv+vec2(ou[i],ov[j]),vS.z-.0007));
  vec2 e=smoothstep(.5,.44,abs(vS.xy-.5));return mix(1.,s/144.,e.x*e.y);}
#ifdef STD
// the noon sky, blurred by roughness: what the browser build bakes into its reflection map
vec3 envSky(vec3 d,float r){float b=.03+r*.55;float y=d.y;
  vec3 low=vec3(1.,.871,.539),mid=vec3(.028,.456,1.),top=vec3(.0033,.114,.807),floorC=vec3(.153,.159,.195);
  vec3 c=mix(low,mid,smoothstep(-.02-b,.2+b,y));c=mix(c,top,smoothstep(.12-b,.72+b,y));
  c=mix(floorC,c,smoothstep(-b,b,y));
  return c;}
#endif
void main(){
  vec4 base=vC;
#ifdef MAP
  base*=texture(uMap,vUv);
#endif
#ifdef UNLIT
  vec3 col=base.rgb;
#else
  vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;
#ifdef GROUND
  base.rgb*=.93+.09*vn(vW.xz*.043)+.05*vn(vW.xz*.19+7.); // large patches, so the texture does not look tiled
#endif
  vec3 alb=base.rgb;
  float ndl=max(dot(n,uSunDir),0.);float sh=ndl>0.?shadow(n):0.;
  vec3 hemi=mix(uGnd,uSky,.5*n.y+.5);
#ifdef STD
  vec3 V=normalize(uCam-vW),H=normalize(V+uSunDir);
  float ndv=max(dot(n,V),1e-3),ndh=max(dot(n,H),0.),vdh=max(dot(V,H),0.),a=max(uRough*uRough,.002),a2=a*a;
  vec3 f0=mix(vec3(.04),alb,uMetal),dif=alb*(1.-uMetal);
  float dd=ndh*ndh*(a2-1.)+1.,D=a2/(PI*dd*dd);
  float G=.5/max(ndl*sqrt(a2+(1.-a2)*ndv*ndv)+ndv*sqrt(a2+(1.-a2)*ndl*ndl),1e-5);
  vec3 F=f0+(1.-f0)*pow(1.-vdh,5.);
  vec3 col=(dif/PI+D*G*F)*uSun*ndl*sh+dif/PI*hemi;
  vec4 r=uRough*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);
  float a04=min(r.x*r.x,exp2(-9.28*ndv))*r.x+r.y;vec2 ab=vec2(-1.04,1.04)*a04+r.zw;
  col+=uEnv*(dif*envSky(n,1.)+envSky(reflect(-V,n),uRough)*(f0*ab.x+ab.y));
#else
  vec3 col=alb/PI*(uSun*ndl*sh+hemi);
#ifdef GROUND
  {float lit=dot(alb*uSun*ndl*sh,vec3(1.)),all=lit+dot(alb*hemi,vec3(1.)),s=1.-smoothstep(.05,.42,lit/max(all,1e-4));
    col*=mix(vec3(1.),vec3(.62,.5,.86),s*dots(vW.xz*2.1,.62)*uInk);} // shade is printed in dots
#endif
#endif
#ifdef EMAP
  col+=texture(uEmap,vUv).rgb*uEmi;
#endif
#ifdef WINDOW
  { // panes (texture alpha below 1) mirror the sky
    float pane=clamp((1.-base.a)*2.,0.,1.);vec3 wv=normalize(uCam-vW),r=reflect(-wv,n);
    float f=.2+.6*pow(1.-max(dot(n,wv),0.),3.);
    vec3 e=mix(uLow,uMid,smoothstep(-.05,.3,r.y));e=mix(e,uTop,smoothstep(.25,.9,r.y));
    e*=.82+.3*vn(vec2(atan(r.z,r.x)*3.,r.y*5.));
    e+=uSunC*pow(max(dot(r,uSunDir),0.),90.)*1.4;
    col=mix(col,e,pane*f);}
#endif
#ifdef LAMPS
  {float w=step(.97,vC.r)*step(.9,vC.g)*step(.55,vC.b)*step(vC.b,.8),rd=step(.97,vC.r)*step(vC.g,.03);col+=vC.rgb*(w*2.6+rd*1.8)*uLit;}
#endif
#endif
#ifdef ADD
  o=vec4(col*base.a*(1.-smoothstep(160.,950.,vD)*.7),1.);
#else
  col=mix(min(col,vec3(3.5)),uFog,smoothstep(160.,950.,vD)); // capped, so single bright pixels cannot flash
#ifdef SOLID
  o=vec4(col,gl_FragCoord.w); // 1 / distance, for the ink lines
#else
  o=vec4(col,base.a*uAlpha);
#endif
#endif
})";
static const char *VS_FULL = R"(out vec2 v;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=p;gl_Position=vec4(p*2.-1.,1.,1.);})";
static const char *FS_SKY = NOISE R"(
in vec2 v;out vec4 o;uniform vec3 uRight,uUp,uFwd;
uniform vec3 top,mid,low,sunCol,cloud,shade,sunDir;uniform float time,night;
void main(){vec2 q0=v*2.-1.;vec3 n=normalize(uFwd+uRight*q0.x+uUp*q0.y);float y=n.y;
  vec3 c=mix(low,mid,smoothstep(-.02,.2,y));c=mix(c,top,smoothstep(.12,.72,y));
  float s=dot(n,sunDir),sa=acos(clamp(s,-1.,1.));
  // the sky is printed in bands around the sun, with broad rays behind them
  vec3 sx=normalize(cross(vec3(0.,1.,0.),sunDir)),sy=cross(sunDir,sx);
  float an=atan(dot(n,sy),dot(n,sx)),ray=cut(.5,abs(fract(an*2.2282+time*.006)-.5)*2.);
  float glow=exp(-sa*2.6);
  c+=sunCol*glow*(.13+.1*ray)*(1.-night*.7);
  for(int i=0;i<3;i++){float r=.115+float(i)*.075;c+=sunCol*(.13-.035*float(i))*(1.-cut(r,sa))*(1.-night*.6);}
  if(night>.4&&y>0.){vec2 q=n.xz/(y+.35)*30.;vec2 id=floor(q);float st=h21(id);vec2 f=abs(fract(q)-.5);
    // four-pointed stars
    float k=.012+.05*h21(id+7.);c+=vec3(1.,.95,.8)*step(.955,st)*smoothstep(k,k*.35,f.x*f.y*26.+dot(f,f)*.5)*(night-.4)*1.7;}
  c=mix(c,mix(vec3(1.35,1.2,.82),vec3(.95,.97,1.15),night),1.-cut(.062,sa));
  if(night>.5)c=mix(c,vec3(.62,.68,.95),(1.-cut(.012,length(vec2(dot(n,sx)+.018,dot(n,sy)-.014))))*.7);
  // clouds: three sheets of paper, each with a lit edge and a printed underside
  if(y>.01){for(int i=0;i<3;i++){float q=float(i);
    vec2 p=n.xz/(y+.13+.05*q)*(.92+.32*q)+vec2(time*(.004+.002*q),q*5.3);
    float a=fbm(p),h=.565-.012*q+.12*smoothstep(.16,.0,y);
    float m=cut(h,a);
    if(m>0.){float a2=fbm(p+normalize(sunDir.xz+1e-4)*.11+vec2(0.,.04));
      vec3 cc=mix(cloud,mix(shade,mid,.12*q),cut(h+.05,a2)*.8);
      cc=mix(cc,shade,cut(h+.13,a2)*.6);
      c=mix(c,cc,m*(.96-.12*q)*smoothstep(.01,.05,y));}}}
  o=vec4(c,0.);})";
static const char *VS_SEA = R"(out vec3 w;uniform mat4 uVP;uniform vec3 uCam;
void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*3200.-1600.;w=vec3(floor(uCam.x/50.+.5)*50.+p.x,0.,floor(uCam.z/50.+.5)*50.+p.y);gl_Position=uVP*vec4(w,1.);})";
static const char *FS_SEA = NOISE R"(
in vec3 w;out vec4 o;uniform vec3 uCam,sea,deep,sunCol,sunDir,fogCol,low;uniform float time,night,uShore,uQuay;
void main(){
  float shore=uShore-w.x;if(w.x>2000.)shore=400.;
  vec2 p=w.xz;
  float n1=vn(p*.11+time*.35),n2=vn(p*.23-time*.5),n=(n1+n2)*.5;
  float dist=length(uCam-w);
  float dep=smoothstep(0.,130.,shore+n*14.);
  if(w.z>uQuay)dep=1.;
  vec3 c=mix(sea*1.18+vec3(.02,.08,.07),deep,dep);
  c=mix(c,c*1.24+.03,smoothstep(.55,.57,n));
  // brush strokes riding the swell
  float bs=vn(vec2(p.x*.035+n1*1.6,p.y*.26+time*.12)),br=(1.-smoothstep(.03,.055,abs(bs-.5)))*smoothstep(.45,.62,vn(p*vec2(.05,.09)-time*.1));
  c=mix(c,mix(c*1.5+.06,vec3(1.),.35),br*(1.-smoothstep(60.,420.,dist))*(.75-night*.35));
  vec3 v=normalize(uCam-w);
  vec3 nn=normalize(vec3((n1-.5)*.35,1.,(n2-.5)*.35));
  float sp=pow(max(dot(reflect(-sunDir,nn),v),0.),70.);
  c+=sunCol*smoothstep(.2,.7,sp)*.8*smoothstep(700.,120.,dist);
  c=mix(c,low,pow(1.-max(v.y,0.),4.)*.45);
  float a=mix(.62,.95,smoothstep(0.,70.,shore));
  if(w.z>uQuay)a=.95;
  if(w.z<uQuay){
    float wv=shore+sin(w.z*.05)*3.+n*5.-3.5*sin(time*.8);
    float foam=(1.-smoothstep(1.,2.6,abs(wv-1.5)))+.75*(1.-smoothstep(.3,1.4,abs(mod(wv+time*2.2,17.)-8.)))*(1.-smoothstep(8.,44.,shore));
    c=mix(c,vec3(1.)*(1.-night*.45),clamp(foam*smoothstep(.24,.4,n),0.,1.));a=max(a,clamp(foam,0.,.9));
    if(shore<-9.)discard;}
  float f=smoothstep(300.,1300.,dist);
  o=vec4(mix(c,fogCol,f),mix(a,1.,f));})";
static const char *VS_SKID = R"(layout(location=0) in vec4 a;layout(location=1) in vec4 c;layout(location=2) in float life;uniform mat4 uVP;uniform float now;out vec4 v;
void main(){v=vec4(c.rgb,life>0.?c.a*(1.-smoothstep(.55,1.,(now-a.w)/life)):0.);gl_Position=uVP*vec4(a.xyz,1.);})";
static const char *FS_SKID = R"(in vec4 v;out vec4 o;void main(){o=v;})";
static const char *VS_CONTACT = R"(layout(location=0) in vec4 i0;layout(location=1) in vec4 i1;layout(location=2) in vec4 i2;layout(location=3) in vec4 t;
uniform mat4 uVP;out vec2 u;out float a;out vec3 col;void main(){u=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;a=t.a;col=t.rgb;vec4 p=vec4(u.x*.5,0.,u.y*.5,1.);gl_Position=uVP*vec4(dot(i0,p),dot(i1,p),dot(i2,p),1.);})";
static const char *FS_CONTACT = R"(in vec2 u;in float a;out vec4 o;void main(){vec2 q=smoothstep(1.,.45,abs(u));o=vec4(0.,0.,.02,q.x*q.y*a);})";
static const char *FS_SPLAT = R"(in vec2 u;in float a;in vec3 col;out vec4 o;
vec2 splat(vec2 p,float k){float r=length(p),t=atan(p.y,p.x);
  float e=.55+.11*sin(t*5.+k)+.08*sin(t*8.+k*2.3)+.05*sin(t*15.+k*4.1),w=max(fwidth(r)*1.2,.004),m=1.-smoothstep(e-w,e+w,r);
  for(int i=0;i<9;i++){float f=float(i),a=f*.698+sin(k*3.+f*7.)*.3,d=.74+.19*fract(sin(k+f*12.9)*437.5),s=.025+.055*fract(sin(k*1.7+f*78.2)*913.3);
    m=max(m,1.-smoothstep(s-w,s+w,length(p-d*vec2(cos(a),sin(a)))));}
  return vec2(m,1.-smoothstep(.02,.3,length(p-vec2(-.14,-.16))));}
void main(){vec2 m=splat(u*1.05,floor(a));o=vec4(col*(.78+.34*m.y),m.x*fract(a)*.92);})";
// one picture holds two: a soft dot on the left, a cartoon puff (negative size) on the right
static const char *VS_PART = R"(layout(location=0) in vec4 a;layout(location=1) in vec4 b;uniform mat4 uVP;uniform vec3 uRight,uUp;out vec2 u;out vec4 c;out float k;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)-.5;k=step(a.w,0.);float n=floor(b.a),r=n*2.4*k;c=vec4(b.rgb,b.a-n);
  u=mat2(cos(r),sin(r),-sin(r),cos(r))*q;gl_Position=uVP*vec4(a.xyz+(uRight*q.x+uUp*q.y)*abs(a.w),1.);})";
static const char *FS_PART = R"(in vec2 u;in vec4 c;in float k;out vec4 o;uniform sampler2D uMap;
void main(){vec2 q=clamp(u,-.49,.49);vec4 t=texture(uMap,vec2((q.x+.5+k)*.5,q.y+.5));o=vec4(c.rgb*mix(vec3(1.),t.rgb,k),c.a*t.a);})";

static const char *FS_BRIGHT = R"(in vec2 v;out vec4 o;uniform sampler2D uMap;uniform vec2 uPx;
void main(){vec3 s=vec3(0.);for(int i=0;i<4;i++){vec3 c=min(texture(uMap,v+(vec2(i&1,i>>1)-.5)*uPx).rgb,vec3(24.));
  float l=dot(c,vec3(.299,.587,.114));s+=c*smoothstep(.95,1.45,l);}o=vec4(s*.25,1.);})";
static const char *FS_DOWN = R"(in vec2 v;out vec4 o;uniform sampler2D uMap;uniform vec2 uPx;
vec3 t(float x,float y){return texture(uMap,v+vec2(x,y)*uPx).rgb;}
void main(){vec3 c=t(0.,0.)*.125+(t(-1.,-1.)+t(1.,-1.)+t(-1.,1.)+t(1.,1.))*.125
  +(t(-2.,0.)+t(2.,0.)+t(0.,-2.)+t(0.,2.))*.0625+(t(-2.,-2.)+t(2.,-2.)+t(-2.,2.)+t(2.,2.))*.03125;o=vec4(c,1.);})";
static const char *FS_UP = R"(in vec2 v;out vec4 o;uniform sampler2D uMap;uniform vec2 uPx;
vec3 t(float x,float y){return texture(uMap,v+vec2(x,y)*uPx).rgb;}
void main(){vec3 c=t(0.,0.)*4.+(t(-1.,0.)+t(1.,0.)+t(0.,-1.)+t(0.,1.))*2.+t(-1.,-1.)+t(1.,-1.)+t(-1.,1.)+t(1.,1.);o=vec4(c/16.,1.);})";
static const char *FS_GRADE = R"(in vec2 v;out vec4 o;uniform sampler2D uMap,uBloom;uniform float blur,warp,time,wet,aspect,uBloomK;uniform vec2 uPx;
float h(float n){return fract(sin(n*91.7)*43758.5);}
// On any flat surface 1 / distance changes evenly across the screen, so only real edges leave a remainder.
float edge(vec2 uv){float c=texture(uMap,uv).a,a=texture(uMap,uv+vec2(uPx.x,0.)).a,b=texture(uMap,uv-vec2(uPx.x,0.)).a,
    d=texture(uMap,uv+vec2(0.,uPx.y)).a,e=texture(uMap,uv-vec2(0.,uPx.y)).a;
  float m=max(c,max(max(a,b),max(d,e))),l=max(a+b-2.*c,d+e-2.*c),k=max(2.*c-a-b,2.*c-d-e);
  return smoothstep(.02,.55,max(l,k*.7)/(m+1e-5))*smoothstep(.0045,.017,m);}
void main(){vec2 uv=v;
  if(wet>.01)uv+=vec2(sin(uv.y*22.+time*4.),cos(uv.x*18.+time*3.))*.006*wet;
  vec2 c=uv-vec2(.5,.52);float r=length(c*vec2(aspect,1.))*.8;
  vec3 col=vec3(0.);float amt=blur*smoothstep(.16,.8,r)*.085;
  if(amt>.0004){for(int i=0;i<9;i++)col+=texture(uMap,uv-c*amt*float(i)/8.).rgb;col/=9.;}
  else col=texture(uMap,uv).rgb;
  col+=texture(uBloom,uv).rgb*uBloomK;
  float line=edge(uv)*(1.-smoothstep(0.,.03,amt)*.8);
  col=mix(col,col*vec3(.1,.07,.16)+vec3(.004,.002,.012),line*.88);
  if(warp>.01){float a=atan(c.y,c.x*aspect);float k=floor(a*38.);float l=h(k+floor(time*18.));
    col+=vec3(1.)*step(.86,l)*smoothstep(.42+.25*h(k*3.),.95,r)*warp*.55;}
  col*=.9;
  col=mix(col,col*vec3(.35,.75,1.)+vec3(0.,.05,.1),wet*.75);
  float p=max(col.r,max(col.g,col.b));float q=p<.72?p:1.-(.28*.28)/(p-.44);
  col*=q/max(p,1e-4);col=mix(col,vec3(q),clamp((p-1.5)*.16,0.,.7));
  float l=dot(col,vec3(.2126,.7152,.0722));col=mix(vec3(l),col,1.13);
  col*=1.-.3*smoothstep(.55,1.15,r);col=clamp(col,0.,1.);
  col=mix(vec3(.018,.01,.045),vec3(1.),col); // blacks print as deep indigo
  col=mix(col*12.92,1.055*pow(col,vec3(1./2.4))-.055,step(.0031308,col));
  col+=(h(dot(gl_FragCoord.xy,vec2(.0131,.0717)))-.5)/255.;
  o=vec4(col,1.);})";
// 2D: p.x mode, others per mode. 0 fill, 1 text, 2 icon, 3 map, 4 ring/disc, 5 checks
static const char *VS_UI = R"(layout(location=0) in vec4 a;layout(location=1) in vec4 c;layout(location=2) in vec4 c2;layout(location=3) in vec4 p;layout(location=4) in vec2 k;
out vec2 u;out vec4 vc,vc2;flat out vec4 vp;out vec2 vk;void main(){u=a.zw;vc=c;vc2=c2;vp=p;vk=k;gl_Position=vec4(a.x/960.-1.,1.-a.y/540.,0.,1.);})";
static const char *FS_UI = R"(in vec2 u;in vec4 vc,vc2;flat in vec4 vp;in vec2 vk;out vec4 o;uniform sampler2D uFont,uIcons,uMapT;
void main(){int m=int(vp.x+.5);vec4 c=vc;
  vec4 icon=texture(uIcons,u),mp=texture(uMapT,u);float sd=(texture(uFont,u).r*255.-128.)/127.*14.;
  float fw=max(fwidth(sd),1e-4);vec2 du=fwidth(u);float cl=length(vk),cw=max(fwidth(cl),1e-5);
  if(m==1)c.a*=clamp((sd+vp.y)/fw+.5,0.,1.);
  else if(m==2)c*=icon;
  else if(m==3)c*=mp;
  else if(m==4){float r=length(u),w=max(fwidth(r),1e-5);float a=clamp((1.-r)/w,0.,1.)*clamp((r-vp.y)/w+.5,0.,1.);
    if(vp.w>0.){float t=atan(u.x,-u.y);float g=smoothstep(vp.w,vp.w-.02,abs(t));vec4 q=t<vp.z?vc:vc2;c=q;a*=g;}
    c.a*=a;}
  else if(m==5){vec2 q=floor(u);c=mod(q.x+q.y,2.)<.5?vc:vc2;}
  else if(m==6)c=mix(vc,vc2,u.x);
  if(vp.x>=0.&&cl>0.)c.a*=clamp((1.-cl)/cw,0.,1.);
  o=c;})";
