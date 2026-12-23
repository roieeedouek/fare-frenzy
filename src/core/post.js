// HDR render, bloom, then one grading pass: ink outlines, tone curve, vignette, speed blur.
// The scene's alpha channel holds 1 / distance (see surface.js), which is what the ink lines are drawn from.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const Grade = {
  uniforms: { tDiffuse: { value: null }, blur: { value: 0 }, warp: { value: 0 }, time: { value: 0 }, tint: { value: new THREE.Color(1, 1, 1) }, wet: { value: 0 }, aspect: { value: 1.7 }, px: { value: new THREE.Vector2() }, ink: { value: 1 } },
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float blur,warp,time,wet,aspect,ink;uniform vec2 px;uniform vec3 tint;varying vec2 v;
    float h(float n){return fract(sin(n*91.7)*43758.5);}
    // On any flat surface 1 / distance changes evenly across the screen, so only real edges leave a remainder.
    float edge(vec2 uv){float c=texture2D(tDiffuse,uv).a,a=texture2D(tDiffuse,uv+vec2(px.x,0.)).a,b=texture2D(tDiffuse,uv-vec2(px.x,0.)).a,
        d=texture2D(tDiffuse,uv+vec2(0.,px.y)).a,e=texture2D(tDiffuse,uv-vec2(0.,px.y)).a;
      float m=max(c,max(max(a,b),max(d,e))),l=max(a+b-2.*c,d+e-2.*c),k=max(2.*c-a-b,2.*c-d-e);
      return smoothstep(.02,.55,max(l,k*.7)/(m+1e-5))*smoothstep(.0045,.017,m);}
    void main(){vec2 uv=v;
      if(wet>.01)uv+=vec2(sin(uv.y*22.+time*4.),cos(uv.x*18.+time*3.))*.006*wet;
      vec2 c=uv-vec2(.5,.52);float r=length(c*vec2(aspect,1.))*.8;
      vec3 col=vec3(0.);
      float amt=blur*smoothstep(.16,.8,r)*.085;
      if(amt>.0004){for(int i=0;i<7;i++)col+=texture2D(tDiffuse,uv-c*amt*float(i)/6.).rgb;col/=7.;}
      else col=texture2D(tDiffuse,uv).rgb;
      float line=edge(uv)*ink*(1.-smoothstep(.0,.03,amt)*.8);
      col=mix(col,col*vec3(.1,.07,.16)+vec3(.004,.002,.012),line*.88);
      // comic speed lines while dashing
      if(warp>.01){float a=atan(c.y,c.x*aspect);float k=floor(a*38.);float l=h(k+floor(time*18.));
        col+=vec3(1.)*step(.86,l)*smoothstep(.42+.25*h(k*3.),.95,r)*warp*.55;}
      col*=.9*tint;
      col=mix(col,col*vec3(.35,.75,1.)+vec3(0.,.05,.1),wet*.75);
      // filmic shoulder that keeps saturated colours saturated
      float p=max(col.r,max(col.g,col.b));
      float q=p<.72?p:1.-(.28*.28)/(p-.44);
      col*=q/max(p,1e-4);
      col=mix(col,vec3(q),clamp((p-1.5)*.16,0.,.7));
      float l=dot(col,vec3(.2126,.7152,.0722));
      col=mix(vec3(l),col,1.13);
      col*=1.-.3*smoothstep(.55,1.15,r);
      col=clamp(col,0.,1.);
      col=mix(vec3(.018,.01,.045),vec3(1.),col); // blacks print as deep indigo
      col=mix(col*12.92,1.055*pow(col,vec3(1./2.4))-.055,step(.0031308,col));
      // a trace of noise hides banding in the sky
      col+=(h(dot(gl_FragCoord.xy,vec2(.0131,.0717)))-.5)/255.;
      gl_FragColor=vec4(col,1.);}`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    // see-through things are painted over the picture but leave the stored distance alone
    const gl = renderer.getContext(), blend = gl.blendFuncSeparate.bind(gl);
    gl.blendFuncSeparate = (a, b) => blend(a, b, gl.ZERO, gl.ONE);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.95);
    // a gradual threshold: small highlights fade in and out of the glow instead of blinking
    this.bloom.highPassUniforms.smoothWidth.value = 0.5;
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
    this.u = this.grade.uniforms;
  }
  resize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.u.aspect.value = w / h;
    // lines keep their weight on any screen
    const k = Math.max(1, (h * pr) / 900);
    this.u.px.value.set(k / (w * pr), k / (h * pr));
  }
  render(dt) {
    this.composer.render(dt);
  }
}
