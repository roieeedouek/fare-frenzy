// Sky dome, sun, sea, time of day and the distant scenery that moves on its own.
import * as THREE from 'three';
import { Builder } from './builder.js';
import * as L from './layout.js';
import { terrain } from './layout.js';
import { makeRng, clamp, lerp, smooth } from '../core/util.js';
import { signUV } from './textures.js';
import { skyLight } from './surface.js';

const C = (h) => new THREE.Color(h);
// Keyframes along the shift: 0 = high noon, 0.55 = golden hour, 0.75 = dusk, 1 = night.
const KEYS = [
  { t: 0.0, top: '#0b5fe8', mid: '#2fb4ff', low: '#fff0c2', fog: '#bfe4f5', sun: '#fff1cc', si: 3.2, sky: '#b9ccff', gnd: '#d9b48a', hi: 1.35, el: 0.92, az: 2.3, cloud: '#ffffff', shade: '#8fc3f2', sea: '#0fb3c4', deep: '#0a56b0', night: 0 },
  { t: 0.4, top: '#1257dc', mid: '#4fb9f7', low: '#ffdca0', fog: '#dfe0d6', sun: '#ffdc98', si: 3.2, sky: '#bcc4f8', gnd: '#dca876', hi: 1.25, el: 0.58, az: 1.9, cloud: '#fff8e6', shade: '#a3bdf0', sea: '#12a9bd', deep: '#0d4fa8', night: 0 },
  { t: 0.62, top: '#4a2fae', mid: '#ff6f7d', low: '#ffce55', fog: '#ffab84', sun: '#ff9838', si: 3.1, sky: '#d2a8f0', gnd: '#d07a66', hi: 1.3, el: 0.24, az: 1.62, cloud: '#ffe0a8', shade: '#e2568f', sea: '#f0806c', deep: '#5a36a8', night: 0.35 },
  { t: 0.8, top: '#1c1470', mid: '#9c2fa6', low: '#ff6f6a', fog: '#9a4f9e', sun: '#ff7f86', si: 1.55, sky: '#8a72e8', gnd: '#6b3f86', hi: 1.2, el: 0.16, az: 1.55, cloud: '#ff86b0', shade: '#5a2f9c', sea: '#7a44b8', deep: '#241a7c', night: 0.85 },
  { t: 1.0, top: '#0a0838', mid: '#2a2190', low: '#7a3fb8', fog: '#352c86', sun: '#a5b0ff', si: 1.2, sky: '#6a74ec', gnd: '#46307c', hi: 1.2, el: 0.7, az: 2.1, cloud: '#5a55c0', shade: '#27237c', sea: '#2a46b0', deep: '#0d0f58', night: 1 },
].map((k) => ({ ...k, ...Object.fromEntries(['top', 'mid', 'low', 'fog', 'sun', 'sky', 'gnd', 'cloud', 'shade', 'sea', 'deep'].map((n) => [n, C(k[n])])) }));

export class Sky {
  constructor(scene, mats) {
    this.scene = scene;
    this.mats = mats;
    this.tod = -1;
    this.now = {};
    for (const n of ['top', 'mid', 'low', 'fog', 'sun', 'sky', 'gnd', 'cloud', 'shade', 'sea', 'deep']) this.now[n] = C('#fff');
    this.sunDir = new THREE.Vector3();
    scene.fog = new THREE.Fog(0xaaddff, 160, 950);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(2048, 2048);
    s.camera.left = s.camera.bottom = -95;
    s.camera.right = s.camera.top = 95;
    s.camera.near = 10;
    s.camera.far = 420;
    s.bias = -0.0004;
    s.normalBias = 0.12;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.4);
    scene.add(this.hemi);

    const U = (this.uniforms = {
      top: { value: this.now.top }, mid: { value: this.now.mid }, low: { value: this.now.low }, sunCol: { value: this.now.sun },
      cloud: { value: this.now.cloud }, shade: { value: this.now.shade }, sunDir: { value: this.sunDir }, time: { value: 0 }, night: { value: 0 },
      sea: { value: this.now.sea }, deep: { value: this.now.deep }, fogCol: { value: this.now.fog },
    });
    for (const k in skyLight) if (k !== 'ink') skyLight[k].value = U[k].value;
    const noise = /* glsl */ `
      float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}`;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1500, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
        vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform vec3 top,mid,low,sunCol,cloud,shade,sunDir;uniform float time,night;varying vec3 d;${noise}
          // cut paper: a soft-edged step that is only ever one pixel wide
          float cut(float e,float x){float w=fwidth(x)+1e-5;return smoothstep(e-w,e+w,x);}
          void main(){vec3 n=normalize(d);float y=n.y;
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
            gl_FragColor=vec4(c,0.);}`,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    const sea = new THREE.PlaneGeometry(3200, 3200, 1, 1);
    sea.rotateX(-Math.PI / 2);
    this.sea = new THREE.Mesh(
      sea,
      new THREE.ShaderMaterial({
        transparent: true, uniforms: U,
        vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
        fragmentShader: `uniform vec3 sea,deep,sunCol,sunDir,fogCol,low;uniform float time,night;varying vec3 w;${noise}
          void main(){
            float shore=${(L.BEACH_EDGE - 3 / 0.085).toFixed(1)}-w.x; // metres out from the waterline
            if(w.x>2000.)shore=400.;
            vec2 p=w.xz;
            float n1=vn(p*.11+time*.35),n2=vn(p*.23-time*.5),n=(n1+n2)*.5;
            float dist=length(cameraPosition-w);
            float dep=smoothstep(0.,130.,shore+n*14.);
            if(w.z>${L.QUAY_EDGE.toFixed(1)})dep=1.;
            vec3 c=mix(sea*1.18+vec3(.02,.08,.07),deep,dep);
            c=mix(c,c*1.24+.03,smoothstep(.55,.57,n));
            // brush strokes riding the swell
            float bs=vn(vec2(p.x*.035+n1*1.6,p.y*.26+time*.12)),br=smoothstep(.055,.03,abs(bs-.5))*smoothstep(.45,.62,vn(p*vec2(.05,.09)-time*.1));
            c=mix(c,mix(c*1.5+.06,vec3(1.),.35),br*smoothstep(420.,60.,dist)*(.75-night*.35));
            vec3 v=normalize(cameraPosition-w);
            vec3 nn=normalize(vec3((n1-.5)*.35,1.,(n2-.5)*.35));
            float sp=pow(max(dot(reflect(-sunDir,nn),v),0.),70.);
            c+=sunCol*smoothstep(.2,.7,sp)*.8*smoothstep(700.,120.,dist);
            c=mix(c,low,pow(1.-max(v.y,0.),4.)*.45);
            float a=mix(.62,.95,smoothstep(0.,70.,shore));
            if(w.z>${L.QUAY_EDGE.toFixed(1)})a=.95;
            // foam bands rolling in
            if(w.z<${L.QUAY_EDGE.toFixed(1)}){
              float wv=shore+sin(w.z*.05)*3.+n*5.-3.5*sin(time*.8);
              float foam=smoothstep(2.6,1.,abs(wv-1.5))+.75*smoothstep(1.4,.3,abs(mod(wv+time*2.2,17.)-8.))*smoothstep(44.,8.,shore);
              c=mix(c,vec3(1.)*(1.-night*.45),clamp(foam*smoothstep(.24,.4,n),0.,1.));a=max(a,clamp(foam,0.,.9));
              if(shore<-9.)discard;}
            float f=smoothstep(300.,1300.,dist);
            gl_FragColor=vec4(mix(c,fogCol,f),mix(a,1.,f));}`,
      }),
    );
    this.sea.position.y = L.SEA;
    this.sea.renderOrder = 2;
    scene.add(this.sea);
    this.movers(scene);
  }

  /** Set time of day 0 (noon) .. 1 (night). */
  setTime(t) {
    if (Math.abs(t - this.tod) < 0.0005) return;
    this.tod = t;
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = clamp((t - a.t) / (b.t - a.t), 0, 1);
    for (const n of Object.keys(this.now)) this.now[n].copy(a[n]).lerp(b[n], k);
    const el = lerp(a.el, b.el, k), az = lerp(a.az, b.az, k);
    // the sun sets over the ocean (-x)
    this.sunDir.set(-Math.sin(az) * Math.cos(el) * 1, Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    this.night = lerp(a.night, b.night, k);
    this.uniforms.night.value = this.night;
    skyLight.ink.value = clamp(1 - (this.night - 0.3) / 0.4, 0, 1);
    this.sun.color.copy(this.now.sun);
    this.sun.intensity = lerp(a.si, b.si, k);
    this.hemi.color.copy(this.now.sky);
    this.hemi.groundColor.copy(this.now.gnd);
    this.hemi.intensity = lerp(a.hi, b.hi, k);
    this.scene.fog.color.copy(this.now.fog);
    const lit = smooth(clamp((this.night - 0.15) / 0.6, 0, 1));
    this.lit = lit;
    for (const [m, s] of this.mats.night) m.emissiveIntensity = (m === this.mats.sign || m === this.mats.board ? 0.12 : 0) + lit * s;
  }

  movers(scene) {
    const mat = this.mats;
    // blimp
    const b = new Builder(false);
    b.at(0, 0, 0, Math.PI / 2);
    const pts = [];
    for (let k = 0; k <= 14; k++) pts.push([Math.sin(Math.pow(k / 14, 0.85) * Math.PI) * 8, -24 + (48 * k) / 14]);
    b.at().lathe('flat', 0, 0, pts, 20, ['#ffc400', '#ffc400', '#ffc400', '#ffc400', '#fff', '#fff', '#fff', '#fff', '#fff', '#fff', '#ffc400', '#ffc400', '#ffc400', '#ffc400']);
    for (let k = 0; k < 4; k++) {
      const a = k * 1.571 + 0.785;
      b.quad('flat2', [Math.sin(a) * 3, -23, Math.cos(a) * 3], [Math.sin(a) * 9, -25, Math.cos(a) * 9], [Math.sin(a) * 9, -18, Math.cos(a) * 9], [Math.sin(a) * 6, -13, Math.cos(a) * 6], '#ff4b33');
    }
    this.blimp = new THREE.Group();
    const inner = new THREE.Group();
    for (const g of b.geometries()) inner.add(new THREE.Mesh(g.geometry, mat[g.mat]));
    inner.rotation.x = Math.PI / 2; // nose along +z
    this.blimp.add(inner);
    const s = new Builder(false);
    s.box('flat', -1.6, -10.5, -4, 1.6, -7.6, 5, '#2b2f3a');
    for (const yaw of [Math.PI / 2, -Math.PI / 2]) {
      s.at(0, 0, 0, yaw);
      s.rect('sign', [-11, -2.8, 8.25], [11, -2.8, 8.25], [11, 2.7, 8.25], [-11, 2.7, 8.25], '#fff', ...signUV(31));
    }
    for (const g of s.geometries()) this.blimp.add(new THREE.Mesh(g.geometry, mat[g.mat]));
    scene.add(this.blimp);

    // hot-air balloons
    this.balloons = [];
    const cols = [['#ff4b33', '#ffc400'], ['#19b5fe', '#ffffff'], ['#ff5dae', '#8f6bff'], ['#36c46b', '#fff3c0']];
    cols.forEach((c, i) => {
      const q = new Builder(false);
      if (i % 2 === 0) q.lathe('flat', 0, 0, [[1.2, 0], [4, 3], [6.4, 7.5], [6.6, 10.5], [5.4, 13.6], [3, 15.6], [0, 16.4]], 16, c);
      q.box('flat', -1, -4, -1, 1, -2.4, 1, '#8a5a30');
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) q.beam('flat', [x, -2.4, z], [x, 0.4, z], 0.06, '#5a3a1c');
      if (i === 1) whale(q);
      if (i === 3) pineapple(q);
      const m = new THREE.Mesh(q.single(), mat.flat);
      m.position.set([-250, 210, 420, -90][i], [115, 130, 105, 140][i], [-150, 60, -240, 330][i]);
      m.scale.setScalar(1.3);
      scene.add(m);
      this.balloons.push(m);
    });

    // sailboats
    const rng = makeRng(4);
    this.boats = [];
    for (let i = 0; i < 12; i++) {
      const q = new Builder(false);
      q.box('flat', -1.2, -0.4, -4, 1.2, 0.9, 3, '#fff', { bottom: '#ff4b33' });
      q.quad('flat2', [-1.2, -0.4, 3], [0, 0, 5.2], [0, 1, 5.4], [-1.2, 0.9, 3], '#fff');
      q.quad('flat2', [1.2, -0.4, 3], [0, 0, 5.2], [0, 1, 5.4], [1.2, 0.9, 3], '#fff');
      q.beam('flat', [0, 0.8, 0], [0, 11, 0], 0.09, '#8a5a30');
      q.tri('flat2', [0, 1.6, -0.2], [0, 1.6, -4], [0, 10.6, -0.2], rng.pick(['#ffffff', '#ffc400', '#ff5dae', '#19b5fe']));
      q.tri('flat2', [0, 1.6, 0.3], [0, 1.4, 4], [0, 9, 0.3], '#ffffff');
      const g = new THREE.Group();
      for (const e of q.geometries()) g.add(new THREE.Mesh(e.geometry, mat[e.mat]));
      const south = i % 3 === 0;
      g.userData = { x: south ? rng.range(-400, 400) : L.X0 - rng.range(190, 420), z: south ? L.QUAY_EDGE + rng.range(90, 260) : rng.range(-360, 420), a: rng() * 6, s: rng.range(4, 9) };
      scene.add(g);
      this.boats.push(g);
    }

    // seagulls (two-triangle flappers)
    const gull = new THREE.BufferGeometry();
    gull.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.5, 0, 0, -0.4, 1.4, 0.35, -0.1, 0, 0, -0.4, 0, 0, 0.5, -1.4, 0.35, -0.1], 3));
    this.gulls = new THREE.InstancedMesh(gull, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 40);
    this.gulls.frustumCulled = false;
    this.gullData = Array.from({ length: 40 }, () => ({ x: L.X0 - rng.range(20, 150), z: rng.range(-340, 420), r: rng.range(8, 34), h: rng.range(14, 38), a: rng() * 6, s: rng.range(0.25, 0.6), f: rng.range(5, 9) }));
    scene.add(this.gulls);
  }
  /** Ferris wheel on the pier. */
  addFerris({ x, y, z, r }) {
    const b = new Builder(false);
    const n = 12, cols = ['#ff4b33', '#ffc400', '#19b5fe', '#36c46b', '#ff5dae', '#8f6bff'];
    for (const zz of [-1.6, 1.6])
      for (let k = 0; k < n * 2; k++) {
        const a = (k / (n * 2)) * 6.283, c = ((k + 1) / (n * 2)) * 6.283;
        b.beam('flat', [Math.cos(a) * r, Math.sin(a) * r, zz], [Math.cos(c) * r, Math.sin(c) * r, zz], 0.22, '#ffffff');
        if (k % 2 === 0) b.beam('flat', [0, 0, zz], [Math.cos(a) * r, Math.sin(a) * r, zz], 0.13, '#ff8fb8');
      }
    b.at(0, 0, 0).beam('flat', [0, 0, -2.6], [0, 0, 2.6], 0.7, '#ffc400');
    this.wheel = new THREE.Mesh(b.single(), this.mats.flat2);
    this.wheel.castShadow = true;
    this.wheel.position.set(x, y, z);
    this.scene.add(this.wheel);
    this.cabins = [];
    for (let k = 0; k < n; k++) {
      const q = new Builder(false);
      q.box('flat', -1, -2.6, -1.1, 1, -1.4, 1.1, cols[k % 6]);
      q.lathe('flat', 0, 0, [[1.7, -0.5], [0, 0.4]], 8, cols[k % 6]);
      for (const s of [-0.9, 0.9]) q.box('flat', s - 0.06, -1.5, -0.06, s + 0.06, -0.4, 0.06, '#fff');
      const m = new THREE.Mesh(q.single(), this.mats.flat);
      this.scene.add(m);
      this.cabins.push(m);
    }
    this.ferris = { x, y, z, r, n };
  }

  update(dt, time, focus, camPos) {
    this.uniforms.time.value = time;
    this.dome.position.copy(camPos);
    this.sea.position.x = Math.round(camPos.x / 50) * 50;
    this.sea.position.z = Math.round(camPos.z / 50) * 50;
    // snap the shadow frustum so edges do not crawl
    // (whole shadow-map pixels, measured along the light's own axes)
    const S = this._snap || (this._snap = { r: new THREE.Vector3(), u: new THREE.Vector3(), p: new THREE.Vector3() });
    S.r.set(0, 1, 0).cross(this.sunDir).normalize();
    S.u.copy(this.sunDir).cross(S.r);
    // the box sits ahead of the camera, where shadows are seen
    S.p.set(focus.x - camPos.x, 0, focus.z - camPos.z).normalize().multiplyScalar(34).add(focus);
    const px = 190 / this.sun.shadow.mapSize.x, a0 = S.p.dot(S.r), b0 = S.p.dot(S.u);
    S.p.addScaledVector(S.r, Math.round(a0 / px) * px - a0).addScaledVector(S.u, Math.round(b0 / px) * px - b0);
    this.sun.target.position.copy(S.p);
    this.sun.position.copy(S.p).addScaledVector(this.sunDir, 220);
    const a = time * 0.035;
    this.blimp.position.set(Math.cos(a) * 260 + 20, 150 + Math.sin(time * 0.4) * 3, Math.sin(a) * 210);
    this.blimp.rotation.y = -a;
    this.balloons.forEach((m, i) => (m.position.y += Math.sin(time * 0.5 + i * 2) * dt * 1.2));
    for (const g of this.boats) {
      const u = g.userData;
      u.a += dt * 0.02;
      g.position.set(u.x + Math.cos(u.a) * 40, Math.sin(time + u.x) * 0.25, u.z + Math.sin(u.a) * 60);
      g.rotation.set(0, -u.a, Math.sin(time * 0.8 + u.z) * 0.08);
    }
    const m = this._m || (this._m = new THREE.Matrix4()), e = this._e || (this._e = new THREE.Euler()), p = this._p || (this._p = new THREE.Vector3()), q = this._q || (this._q = new THREE.Quaternion()), s = this._s || (this._s = new THREE.Vector3());
    this.gullData.forEach((g, i) => {
      const an = g.a + time * g.s;
      e.set(0, -an, -0.35);
      m.compose(p.set(g.x + Math.cos(an) * g.r, g.h + Math.sin(time + g.a) * 2, g.z + Math.sin(an) * g.r), q.setFromEuler(e), s.set(1, 1 + 1.6 * Math.sin(time * g.f + g.a), 1));
      this.gulls.setMatrixAt(i, m);
    });
    this.gulls.instanceMatrix.needsUpdate = true;
    if (this.wheel) {
      const { x, y, z, r, n } = this.ferris;
      this.wheel.rotation.z = time * 0.16;
      this.cabins.forEach((c, k) => {
        const an = time * 0.16 + (k / n) * 6.283;
        c.position.set(x + Math.cos(an) * r, y + Math.sin(an) * r, z);
        c.rotation.z = Math.sin(time * 1.3 + k) * 0.06;
      });
    }
  }
}

/** Two of the balloons are not round. */
function whale(q) {
  const B = '#2f7fe0', W = '#eaf6ff';
  // along z, belly in white: stacked slices of an egg
  const N = 14, S = 14, at = (k, j) => {
    const t = k / N, a = (j / S) * Math.PI * 2, r = 5.4 * Math.sin(Math.PI * Math.min(1, t * 1.02) ** 0.62) + 0.35 * (1 - t);
    return [Math.sin(a) * r, 7.6 + Math.cos(a) * r * 0.86 + t * t * 3.4, 9 - t * 21];
  };
  for (let k = 0; k < N; k++) for (let j = 0; j < S; j++) q.quad('flat', at(k, j + 1), at(k, j), at(k + 1, j), at(k + 1, j + 1), j > 4 && j < 9 && k < 10 ? W : B);
  for (const s of [-1, 1]) {
    const f = (a, b, c, d) => (q.quad('flat', a, b, c, d, B), q.quad('flat', d, c, b, a, B));
    f([0, 11, -11], [s * 5.5, 13.4, -14.5], [s * 4.8, 12.8, -17], [0, 11.6, -13.2]);
    f([s * 4.6, 5.4, 2.6], [s * 9.6, 3, 0.6], [s * 9, 2.8, -1.6], [s * 4.6, 5, -1.4]);
    q.sphere('flat', s * 4.2, 8.2, 5.2, 0.75, '#ffffff', 10, 6).sphere('flat', s * 4.6, 8.2, 5.6, 0.42, '#1b1030', 8, 5);
  }
  q.beam('flat', [0, 12.2, 3], [0, 14.6, 3], 0.25, W);
  for (const s of [-1, 1]) q.beam('flat', [0, 14.4, 3], [s * 1.6, 15.6, 3], 0.25, W);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) q.beam('flat', [x, 0.2, z], [x * 1.6, 3.6, z * 2], 0.07, '#5a3a1c');
}
function pineapple(q) {
  const pts = [];
  for (let k = 0; k <= 9; k++) pts.push([k === 0 ? 1.4 : Math.sin(Math.PI * (0.1 + 0.8 * (k / 9))) * 5.6 + 0.3, (k / 9) * 13]);
  q.lathe('flat', 0, 0, pts, 12, ['#ffc72e', '#f0a01f'], { flat: true });
  for (let r = 0; r < 3; r++) for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 6.283 + r * 0.45, k = [3.4, 2.4, 1.2][r], h = [16, 18.4, 20.6][r], x = Math.cos(a), z = Math.sin(a), n = 0.34;
    const A = [Math.cos(a - n) * 1.9, 12.8, Math.sin(a - n) * 1.9], C = [Math.cos(a + n) * 1.9, 12.8, Math.sin(a + n) * 1.9], T = [x * k, h, z * k];
    q.tri('flat', A, C, T, r % 2 ? '#39d36b' : '#1fae5b').tri('flat', C, A, T, '#0f8f5a');
  }
  q.box('flat', -3.6, 7.2, 4.3, 3.6, 7.8, 5.6, '#1b1030');
  for (const s of [-1, 1]) q.box('flat', s * 1.9 - 1.45, 6, 4.5, s * 1.9 + 1.45, 7.8, 5.9, '#1b1030');
}

/** Hills around the city, the red bridge and the far shore. */
export function buildBackdrop(b, props) {
  const rng = makeRng(31);
  const noise = (x, z) => Math.sin(x * 0.013 + 1.7) * Math.cos(z * 0.011) * 0.5 + Math.sin(x * 0.031 + z * 0.027) * 0.25 + 0.5;
  const zN = L.Z0 - CURB_, xE = L.X1 + CURB_;
  const hill = (x, z) => {
    const out = Math.max(zN - z, x - xE, 0);
    const base = terrain(clamp(x, L.X0, L.X1), clamp(z, L.Z0, L.Z1));
    let h = base + 2 + smooth(clamp(out / 220, 0, 1)) * (50 + 75 * noise(x, z)) + noise(x * 3, z * 3) * Math.min(out * 0.12, 9);
    if (x < L.BEACH_EDGE - 10) h = lerp(h, -9, smooth(clamp((L.BEACH_EDGE - 10 - x) / 110, 0, 1)));
    if (z > L.QUAY_EDGE) h = lerp(h, -9, smooth(clamp((z - L.QUAY_EDGE - 160) / 160, 0, 1)));
    return h;
  };
  const col = (h, x, z) => (h < 1.5 ? '#d9c08a' : (Math.floor(x / 47) + Math.floor(z / 53)) % 3 === 0 ? '#79bb4c' : h > 105 ? '#8fb35c' : '#6aad45');
  const grid = (x0, z0, x1, z1, nx, nz) => {
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const a = lerp(x0, x1, i / nx), c = lerp(x0, x1, (i + 1) / nx), d = lerp(z0, z1, j / nz), e = lerp(z0, z1, (j + 1) / nz);
        const H = [hill(a, e), hill(c, e), hill(c, d), hill(a, d)];
        const cc = col((H[0] + H[2]) / 2, a, d);
        b.at().tri('flat', [a, H[0], e], [c, H[1], e], [c, H[2], d], cc).tri('flat', [a, H[0], e], [c, H[2], d], [a, H[3], d], col((H[0] + H[2]) / 2, c, e));
      }
  };
  grid(-760, zN - 420, xE + 0, zN, 34, 13);
  grid(xE, zN - 420, xE + 440, L.QUAY_EDGE + 340, 13, 38);
  for (let k = 0; k < 420; k++) {
    const north = rng.chance(0.55);
    const x = north ? rng.range(L.X0 - 60, xE + 60) : xE + rng.range(6, 220);
    const z = north ? zN - rng.range(6, 200) : rng.range(zN, L.QUAY_EDGE + 60);
    const y = hill(x, z);
    if (y > 4) props.add(rng.chance(0.7) ? 'pine' : 'tree', x, z, { s: rng.range(1.1, 2.1), y: y - 0.4 });
  }
  // suspension bridge across the bay mouth, south-west
  const R = '#f2452d', y = 34;
  const A = [-560, L.QUAY_EDGE + 330], dir = 0.0;
  b.at(A[0], 0, A[1], dir);
  b.box('flat', -520, y, -7, 620, y + 3, 7, R, { under: true });
  b.box('flat', -520, y + 3, -5.5, 620, y + 3.1, 5.5, '#5d606b');
  for (const tx of [-190, 190]) {
    for (const s of [-1, 1]) b.box('flat', tx - 4, -8, s * 9 - 2.5, tx + 4, 118, s * 9 + 2.5, R);
    for (const yy of [58, 80, 102, 115]) b.box('flat', tx - 3, yy, -9, tx + 3, yy + 4, 9, R, { under: true });
    b.box('concrete', tx - 11, -8, -16, tx + 11, 8, 16, '#cfc8ba');
  }
  for (const s of [-1, 1]) {
    const cable = (x) => (Math.abs(x) <= 190 ? y + 8 + 72 * (x / 190) ** 2 : lerp(117, y + 4, (Math.abs(x) - 190) / 260));
    for (let x = -450; x < 450; x += 15) {
      b.beam('flat', [x, cable(x), s * 9], [x + 15, cable(x + 15), s * 9], 0.8, R);
      b.beam('flat', [x, y + 2, s * 9], [x, cable(x), s * 9], 0.25, R);
    }
  }
  b.at();
  // far shore skyline
  for (let k = 0; k < 60; k++) {
    const x = -260 + k * 17 + rng.range(-6, 6), h = rng.range(15, 80) * (0.5 + 0.5 * Math.sin(k * 0.21) ** 2);
    b.walls('office', x, -5, L.QUAY_EDGE + 520, x + rng.range(10, 18), h, L.QUAY_EDGE + 540, rng.pick(['#b8d3ea', '#cfdcea', '#d9cfe6', '#e8d9cf']), '#c6dcec', 28, 0);
  }
  b.box('flat', -330, -6, L.QUAY_EDGE + 500, 800, 3, L.QUAY_EDGE + 620, '#8fbf6b');
}
const CURB_ = L.CURB;
