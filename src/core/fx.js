// Particles, skid marks and flying coins.
import * as THREE from 'three';
import { particleTex } from '../world/textures.js';

const MAX = 900, SKID = 1600, COINS = 60, SPLATS = 48;
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** x: coverage, y: a wet highlight. p in -1..1, k picks the shape. */
const SPLAT = `vec2 splat(vec2 p,float k){float r=length(p),t=atan(p.y,p.x);
  float e=.55+.11*sin(t*5.+k)+.08*sin(t*8.+k*2.3)+.05*sin(t*15.+k*4.1),w=max(fwidth(r)*1.2,.004),m=1.-smoothstep(e-w,e+w,r);
  for(int i=0;i<9;i++){float f=float(i),a=f*.698+sin(k*3.+f*7.)*.3,d=.74+.19*fract(sin(k+f*12.9)*437.5),s=.025+.055*fract(sin(k*1.7+f*78.2)*913.3);
    m=max(m,1.-smoothstep(s-w,s+w,length(p-d*vec2(cos(a),sin(a)))));}
  return vec2(m,1.-smoothstep(.02,.3,length(p-vec2(-.14,-.16))));}
`;

export class Fx {
  constructor(scene) {
    this.p = Array.from({ length: MAX }, () => ({ life: 0 }));
    this.head = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 3).fill(-999);
    this.col = new Float32Array(MAX * 4);
    this.size = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { map: { value: particleTex() }, scale: { value: 800 } },
        vertexShader: 'attribute float size;attribute vec4 color;varying vec4 c;varying vec3 k;uniform float scale;void main(){c=color;float a=float(gl_VertexID)*2.4;k=vec3(cos(a),sin(a),step(size,0.));vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=min(abs(size)*scale/-p.z,420.);gl_Position=projectionMatrix*p;}',
        fragmentShader: 'uniform sampler2D map;varying vec4 c;varying vec3 k;void main(){vec2 q=gl_PointCoord-.5;if(k.z>.5)q=clamp(mat2(k.x,k.y,-k.y,k.x)*q,-.5,.5);vec4 t=texture2D(map,vec2((q.x+.5+k.z)*.5,.5-q.y));gl_FragColor=vec4(c.rgb*mix(vec3(1.),t.rgb,k.z),c.a*t.a);}',
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);

    const s = new THREE.BufferGeometry();
    this.sp = new Float32Array(SKID * 12);
    this.sc = new Float32Array(SKID * 12);
    this.sa = new Float32Array(SKID * 12).fill(-1); // birth, lifetime, strength
    const idx = [];
    for (let i = 0; i < SKID; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    s.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage));
    s.setAttribute('a', new THREE.BufferAttribute(this.sa, 3).setUsage(THREE.DynamicDrawUsage));
    s.setAttribute('c', new THREE.BufferAttribute(this.sc, 3).setUsage(THREE.DynamicDrawUsage));
    s.setIndex(idx);
    this.now = { value: 0 };
    this.skids = new THREE.Mesh(s, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      uniforms: { now: this.now },
      vertexShader: 'attribute vec3 a,c;uniform float now;varying vec4 v;void main(){v=vec4(c,a.y>0.?a.z*(1.-smoothstep(.55,1.,(now-a.x)/a.y)):0.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec4 v;void main(){gl_FragColor=v;}',
    }));
    this.skids.frustumCulled = false;
    this.skids.renderOrder = 1;
    scene.add(this.skids);
    this.skidHead = 0;
    this.last = {};

    // soft shadows that keep cars on the ground, in shade as well as in the sun
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.under = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'varying vec2 v;varying float a;void main(){v=uv*2.-1.;a=instanceColor.r;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec2 v;varying float a;void main(){vec2 q=smoothstep(1.,.45,abs(v));gl_FragColor=vec4(0.,0.,.02,q.x*q.y*a);}',
    }), 96);
    this.under.setColorAt(0, _c.set(0));
    this.under.frustumCulled = false;
    this.under.count = 0;
    this.under.renderOrder = 1;
    scene.add(this.under);

    // paint splats: each trick leaves its mark on the city
    this.splats = new THREE.InstancedMesh(quad.clone(), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { now: this.now },
      vertexShader: 'attribute vec3 s;uniform float now;varying vec2 v;varying vec3 c;varying float k,a;void main(){v=(uv*2.-1.)*1.05;c=instanceColor;k=s.z;float g=now-s.x;a=1.-smoothstep(.7,1.,g/s.y);float w=1.-exp(-g*22.);gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position.x*w,position.y,position.z*w,1.);}',
      fragmentShader: SPLAT + 'varying vec2 v;varying vec3 c;varying float k,a;void main(){vec2 m=splat(v,k);gl_FragColor=vec4(c*(.78+.34*m.y),m.x*a*.92);}',
    }), SPLATS);
    this.splatA = new THREE.InstancedBufferAttribute(new Float32Array(SPLATS * 3).fill(-99), 3);
    this.splats.geometry.setAttribute('s', this.splatA);
    this.splats.setColorAt(0, _c.set(0));
    for (let i = 0; i < SPLATS; i++) this.splats.setMatrixAt(i, _m.makeScale(0, 0, 0));
    this.splats.frustumCulled = false;
    this.splats.renderOrder = 1;
    this.splatHead = 0;
    scene.add(this.splats);

    this.coins = Array.from({ length: COINS }, () => ({ life: 0 }));
    this.coinMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 12).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd21f }), COINS);
    this.coinMesh.frustumCulled = false;
    scene.add(this.coinMesh);
    this.coinHead = 0;
  }
  spawn(x, y, z, vx, vy, vz, size, life, color, { grow = 0, alpha = 1, grav = 0, drag = 1, puff = 0 } = {}) {
    const q = this.p[this.head];
    this.head = (this.head + 1) % MAX;
    _c.set(color);
    Object.assign(q, { x, y, z, vx, vy, vz, size, life, max: life, r: _c.r, g: _c.g, b: _c.b, grow, alpha, grav, drag, puff });
  }
  /** A small cartoon puff: it pops up, swells a little and is gone. */
  smoke(x, y, z, vx, vz, color = '#ffffff', k = 1) {
    this.spawn(x, y, z, vx * 0.12 + (Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 1.1, vz * 0.12 + (Math.random() - 0.5) * 1.6, (0.45 + Math.random() * 0.25) * k, 0.4 + Math.random() * 0.3, color, { grow: 1.9 * k, alpha: 0.72, drag: 2.2, puff: 1 });
  }
  sparks(x, y, z, n = 14, color = '#ffd76b', pow = 9) {
    for (let i = 0; i < n; i++) this.spawn(x, y, z, (Math.random() - 0.5) * pow * 1.6, Math.random() * pow, (Math.random() - 0.5) * pow * 1.6, 0.16 + Math.random() * 0.14, 0.35 + Math.random() * 0.4, i % 3 ? color : '#ffffff', { grav: 22 });
  }
  burst(x, y, z, n, colors, pow = 8, size = 0.35) {
    for (let i = 0; i < n; i++) this.spawn(x, y, z, (Math.random() - 0.5) * pow * 2, Math.random() * pow * 1.3, (Math.random() - 0.5) * pow * 2, size * (0.6 + Math.random()), 0.8 + Math.random() * 0.8, colors[i % colors.length], { grav: 13, drag: 0.6 });
  }
  splash(x, z, k = 1) {
    for (let i = 0; i < 46 * k; i++) {
      const a = Math.random() * 6.28, r = 2 + Math.random() * 7;
      this.spawn(x, 0.2, z, Math.cos(a) * r, 5 + Math.random() * 9 * k, Math.sin(a) * r, 0.6 + Math.random() * 0.7, 0.9 + Math.random() * 0.5, i % 3 ? '#ffffff' : '#a5e8ff', { grav: 20, alpha: 0.8 });
    }
  }
  coin(x, y, z, vx, vz) {
    const c = this.coins[this.coinHead];
    this.coinHead = (this.coinHead + 1) % COINS;
    Object.assign(c, { life: 0.9, x, y, z, vx: vx + (Math.random() - 0.5) * 5, vy: 7 + Math.random() * 4, vz: vz + (Math.random() - 0.5) * 5, a: Math.random() * 6 });
  }
  /** Extend ribbon `id` (rubber, paint or a streak through the air), or break it when `on` is false. */
  skid(id, on, x, y, z, rx, rz, { strength = 1, color = '#121217', life = 45, w = 0.15, ry = 0 } = {}) {
    const l = this.last[id];
    if (!on) {
      this.last[id] = null;
      return;
    }
    const cur = [x - rx * w, y + 0.05 - ry * w, z - rz * w, x + rx * w, y + 0.05 + ry * w, z + rz * w];
    _c.set(color);
    const a = [this.now.value, life, strength], c = [_c.r, _c.g, _c.b];
    if (l) {
      const d = Math.hypot(x - l.x, y - l.y, z - l.z);
      if (d < 0.45) return;
      if (d < 5) {
        const i = this.skidHead * 12;
        this.skidHead = (this.skidHead + 1) % SKID;
        this.sp.set([...l.cur, cur[3], cur[4], cur[5], cur[0], cur[1], cur[2]], i);
        this.sa.set([...l.a, ...l.a, ...a, ...a], i);
        this.sc.set([...l.c, ...l.c, ...c, ...c], i);
        this.dirty = true;
      }
    }
    this.last[id] = { x, y, z, cur, a, c };
  }
  /** Leave a splat of paint on the ground. */
  splat(x, y, z, pitch, yaw, roll, size, color, life = 40) {
    const i = this.splatHead, m = this.splats;
    this.splatHead = (i + 1) % SPLATS;
    m.setMatrixAt(i, _m.compose(_p.set(x, y + 0.05 + i * 0.0006, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), _s.set(size, 1, size)));
    m.setColorAt(i, _c.set(color));
    this.splatA.setXYZ(i, this.now.value, life, Math.random() * 60);
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = this.splatA.needsUpdate = true;
  }
  /** Fresh streets for a new run. */
  wash() {
    this.sa.fill(-1);
    this.splatA.array.fill(-99);
    this.splatA.needsUpdate = this.dirty = true;
    this.last = {};
  }
  /** Contact shadow for a car this frame; `lift` is its height above the ground. */
  shade(x, y, z, yaw, pitch, roll, width, length, lift = 0) {
    const m = this.under, i = m.count;
    if (i >= 96 || lift > 5) return;
    m.count = i + 1;
    _e.set(pitch, yaw, roll, 'YXZ');
    _m.compose(_p.set(x, y + 0.045, z), _q.setFromEuler(_e), _s.set(width + 0.7 + lift * 0.3, 1, length + 0.7 + lift * 0.3));
    m.setMatrixAt(i, _m);
    m.setColorAt(i, _c.setRGB(0.62 * (1 - lift / 5), 0, 0));
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
  }
  update(dt) {
    const { pos, col, size } = this;
    for (let i = 0; i < MAX; i++) {
      const q = this.p[i];
      if (q.life <= 0) {
        if (size[i]) {
          size[i] = 0;
          col[i * 4 + 3] = 0;
        }
        continue;
      }
      q.life -= dt;
      const d = Math.exp(-q.drag * dt);
      q.vx *= d;
      q.vz *= d;
      q.vy = q.vy * d - q.grav * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      q.size += q.grow * dt;
      const k = Math.max(0, q.life / q.max);
      pos[i * 3] = q.x;
      pos[i * 3 + 1] = q.y;
      pos[i * 3 + 2] = q.z;
      col[i * 4] = q.r;
      col[i * 4 + 1] = q.g;
      col[i * 4 + 2] = q.b;
      col[i * 4 + 3] = q.alpha * Math.min(1, k * 1.6);
      size[i] = q.puff ? -q.size : q.size;
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = true;
    this.now.value += dt;
    if (this.dirty) {
      const g = this.skids.geometry.attributes;
      g.position.needsUpdate = g.a.needsUpdate = g.c.needsUpdate = true;
      this.dirty = false;
    }
    this.coins.forEach((c, i) => {
      if (c.life > 0) {
        c.life -= dt;
        c.vy -= 20 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        c.a += dt * 14;
        _m.compose(_p.set(c.x, c.y, c.z), _q.setFromEuler(_e.set(0, c.a, 0)), _s.setScalar(Math.min(1, c.life * 4)));
      } else _m.makeScale(0, 0, 0);
      this.coinMesh.setMatrixAt(i, _m);
    });
    this.coinMesh.instanceMatrix.needsUpdate = true;
  }
}
