// Shader touches shared by the world materials: steady shadows, windows that mirror the sky,
// and gentle large-scale colour drift so ground textures do not look tiled.
import * as THREE from 'three';

/** Sky colours for reflections; Sky hands over its live values. */
export const skyLight = Object.fromEntries(['top', 'mid', 'low', 'sunCol', 'sunDir'].map((k) => [k, { value: k === 'sunDir' ? new THREE.Vector3(0, 1, 0) : new THREE.Color(1, 1, 1) }]));
/** How strongly shadows are printed in dots: full by day, gone when the sun is. */
skyLight.ink = { value: 1 };

export const NOISE = `
float sh21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
/* halftone: dots on a tilted grid in world metres, gone before they get too small to draw steadily */
float dots(vec2 p,float k){p=mat2(.707,.707,-.707,.707)*p;float w=max(length(dFdx(p)),length(dFdy(p)));vec2 q=fract(p)-.5;
  float r=length(q);return smoothstep(k*.62+w*.6,k*.62-w*.6,r)*smoothstep(.42,.16,w);}
float svn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(sh21(i),sh21(i+vec2(1,0)),f.x),mix(sh21(i+vec2(0,1)),sh21(i+vec2(1,1)),f.x),f.y);}`;

/** kind: 'ground' or 'window' (texture alpha below 1 marks the panes). */
export function surface(mat, kind) {
  mat.customProgramCacheKey = () => kind;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { rTop: skyLight.top, rMid: skyLight.mid, rLow: skyLight.low, rSun: skyLight.sunCol, rDir: skyLight.sunDir, rInk: skyLight.ink });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;vWN=mat3(modelMatrix)*objectNormal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;varying vec3 vWN;uniform vec3 rTop,rMid,rLow,rSun,rDir;uniform float rInk;${NOISE}`);
    if (kind === 'ground')
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb*=.93+.09*svn(vWP.xz*.043)+.05*svn(vWP.xz*.19+7.);`).replace('#include <opaque_fragment>', `
        { float lit=dot(reflectedLight.directDiffuse,vec3(1.)),all=lit+dot(reflectedLight.indirectDiffuse,vec3(1.));
          float sh=1.-smoothstep(.05,.42,lit/max(all,1e-4));
          outgoingLight*=mix(vec3(1.),vec3(.62,.5,.86),sh*dots(vWP.xz*2.1,.62)*rInk); }
        #include <opaque_fragment>`);
    else
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
        { float pane=clamp((1.-sampledDiffuseColor.a)*2.,0.,1.);
          vec3 wn=normalize(vWN),wv=normalize(cameraPosition-vWP),r=reflect(-wv,wn);
          float f=.2+.6*pow(1.-max(dot(wn,wv),0.),3.);
          vec3 e=mix(rLow,rMid,smoothstep(-.05,.3,r.y));e=mix(e,rTop,smoothstep(.25,.9,r.y));
          e*=.82+.3*svn(vec2(atan(r.z,r.x)*3.,r.y*5.));
          e+=rSun*pow(max(dot(r,rDir),0.),90.)*1.4;
          outgoingLight=mix(outgoingLight,e,pane*f); }
        #include <opaque_fragment>`);
  };
  return mat;
}

/** three.js turns its shadow samples by a random angle per pixel, which sparkles in motion.
 *  This is a fixed, smooth 5 x 5 tent instead. Also caps highlights so single pixels cannot flash. */
export function steadyRendering() {
  const C = THREE.ShaderChunk, src = C.shadowmap_pars_fragment;
  const a = src.indexOf('// Hardware PCF with LinearFilter'), end = ') * 0.2;', b = src.indexOf(end, a);
  if (a > 0 && b > 0)
    C.shadowmap_pars_fragment = src.slice(0, a) + `
      vec2 tx=1./shadowMapSize,uv=shadowCoord.xy*shadowMapSize+.5,st=fract(uv);uv=(floor(uv)-.5)*tx;
      vec3 wu=vec3(4.-3.*st.x,7.,1.+3.*st.x),wv=vec3(4.-3.*st.y,7.,1.+3.*st.y);
      vec3 ou=vec3((3.-2.*st.x)/wu.x-2.,(3.+st.x)/7.,st.x/wu.z+2.)*tx.x,ov=vec3((3.-2.*st.y)/wv.x-2.,(3.+st.y)/7.,st.y/wv.z+2.)*tx.y;
      shadow=0.;
      for(int j=0;j<3;j++)for(int i=0;i<3;i++)shadow+=wu[i]*wv[j]*texture(shadowMap,vec3(uv+vec2(ou[i],ov[j]),shadowCoord.z));
      shadow/=144.;` + src.slice(b + end.length);
  C.opaque_fragment = C.opaque_fragment.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', 'gl_FragColor = vec4( min( outgoingLight, vec3( 3.5 ) ), diffuseColor.a );\n#ifdef OPAQUE\ngl_FragColor.a = gl_FragCoord.w; // 1 / distance, for the ink lines\n#endif');
}
