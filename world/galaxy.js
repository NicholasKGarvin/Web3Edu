// Mind Galaxy: Nick's Proof of Work as a star map around a thinking brain.
// Every dated piece of work is a star on a time spiral (2015 at the core, today at the rim),
// linked in date order by the gold Proof of Work chain. Assets (brain mesh, nebula sky)
// are made in Blender by tools/blender/*.py.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const params = new URLSearchParams(location.search);
const LOW = params.get('q') === 'low' || (matchMedia('(pointer:coarse)').matches && params.get('q') !== 'high');
const STILL = params.has('still');
const ASSETS = 'assets/galaxy/';
const $ = (id) => document.getElementById(id);
const setLoad = (t) => { const el = $('load-msg'); if (el) el.textContent = t; };
addEventListener('error', (e) => setLoad('Something went wrong: ' + (e.message || 'unknown error')));
addEventListener('unhandledrejection', (e) => setLoad('Something went wrong: ' + (e.reason && e.reason.message || e.reason)));

// ---------- data ----------
const content = await (await fetch('world/content.json')).json();
const zones = content.zones;
const items = [];
for (const z of zones) for (const it of z.items) if (typeof it.block === 'number') items.push({ ...it, zone: z });
items.sort((a, b) => a.block - b.block);
const t0 = Date.parse('2015-07-01'), t1 = Date.parse('2026-12-31');
const dateT = (d) => {
  const s = d.length === 7 ? d + '-15' : d.length === 4 ? d + '-07-01' : d;
  return Math.min(1, Math.max(0, (Date.parse(s) - t0) / (t1 - t0)));
};

// ---------- renderer ----------
const W = () => innerWidth, H = () => innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: STILL });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
renderer.setSize(W(), H());
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, W() / H(), 0.1, 2000);
camera.position.set(-52, 44, 80);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.06;
controls.minDistance = 6; controls.maxDistance = 150;
controls.maxPolarAngle = Math.PI * 0.82;
controls.autoRotate = !STILL; controls.autoRotateSpeed = 0.18;
controls.target.set(-2, 0, 0);

// ---------- spiral geometry shared by the disk and the work stars ----------
const R0 = 8, R1 = 54, TURNS = 1.55;
const spiralAt = (t, arm = 0) => {
  const r = R0 + t * (R1 - R0);
  const a = t * Math.PI * 2 * TURNS + arm * Math.PI + 0.4;
  return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
};

// soft round sprite used for clouds/glows
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,.55)');
  gr.addColorStop(0.5, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

const loader = new THREE.TextureLoader();
const gltf = new GLTFLoader();
// never let one slow or blocked asset hold the whole page on the loading screen
const within = (p, ms = 15000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// ---------- sky: Cycles-rendered volumetric nebula ----------
setLoad('Rendering the sky…');
const sky = await within(loader.loadAsync(ASSETS + 'nebula.jpg')).catch(() => null);
if (sky) {
sky.mapping = THREE.EquirectangularReflectionMapping; sky.colorSpace = THREE.SRGBColorSpace;
scene.background = sky; scene.backgroundIntensity = 0.9;
scene.backgroundRotation = new THREE.Euler(0.25, 0, 0.12);
scene.environment = sky;
} else scene.background = new THREE.Color('#02030a');

// ---------- the galaxy disk: tens of thousands of stars and dust ----------
const diskUniforms = { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() } };
{
  const N = LOW ? 22000 : 70000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), seed = new Float32Array(N);
  const cIn = new THREE.Color('#ffe2b0'), cMid = new THREE.Color('#c7b8ff'), cOut = new THREE.Color('#6e9bff'), cPink = new THREE.Color('#ff6fae'), cTeal = new THREE.Color('#5fe0e6');
  const c = new THREE.Color();
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  for (let i = 0; i < N; i++) {
    let x, y, z, t;
    const kind = Math.random();
    if (kind < 0.16) { // bulge around the brain
      const r = Math.abs(gauss()) * 6 + 2; const a = Math.random() * 6.283; const ph = (Math.random() - 0.5) * Math.PI * 0.6;
      x = Math.cos(a) * Math.cos(ph) * r; z = Math.sin(a) * Math.cos(ph) * r; y = Math.sin(ph) * r * 0.5; t = 0;
    } else if (kind < 0.82) { // two arms
      t = Math.pow(Math.random(), 0.9) * 1.12; const arm = Math.random() < 0.5 ? 0 : 1;
      const p = spiralAt(t, arm); const spread = 0.9 + t * 3.2;
      x = p.x + gauss() * spread; z = p.z + gauss() * spread; y = gauss() * (0.5 + 1.4 * (1 - t));
    } else { // halo / inter-arm field
      const r = 4 + Math.pow(Math.random(), 0.7) * 70; const a = Math.random() * 6.283;
      x = Math.cos(a) * r; z = Math.sin(a) * r; y = gauss() * 3; t = r / 70;
    }
    pos.set([x, y, z], i * 3);
    if (t < 0.25) c.copy(cIn).lerp(cMid, t / 0.25); else c.copy(cMid).lerp(cOut, Math.min(1, (t - 0.25) / 0.7));
    const r = Math.random(); if (r < 0.05) c.lerp(cPink, 0.7); else if (r < 0.08) c.lerp(cTeal, 0.6);
    const b = 0.35 + Math.random() * 0.65; col.set([c.r * b, c.g * b, c.b * b], i * 3);
    size[i] = Math.random() < 0.015 ? 2.6 + Math.random() * 2 : 0.5 + Math.pow(Math.random(), 3) * 1.6;
    seed[i] = Math.random() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: diskUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    vertexShader: `attribute float size; attribute float seed; uniform float uTime; uniform float uPx; varying vec3 vC;
      void main(){ vC = color * (0.8 + 0.2*sin(uTime*1.3 + seed));
        vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(size * uPx * 90.0 / -mv.z, 1.0, 22.0); }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 d = gl_PointCoord - .5; float r = length(d)*2.0;
      float a = exp(-r*r*5.0); if (a < 0.01) discard; gl_FragColor = vec4(vC * a * 0.95, 1.0); }`,
  });
  const disk = new THREE.Points(g, m); disk.name = 'disk'; scene.add(disk);
}

// glowing gas along the arms (cloud sprites, additive)
setLoad('Lighting the arms…');
const cloudTex = await within(loader.loadAsync(ASSETS + 'cloud.webp')).catch(() => glowTex);
cloudTex.colorSpace = THREE.SRGBColorSpace;
{
  const tints = ['#5a3cff', '#ff4f9a', '#2fb5ff', '#9d5cff', '#ffb35a'];
  const n = LOW ? 40 : 90;
  for (let i = 0; i < n; i++) {
    const t = Math.random() * 1.05; const p = spiralAt(t, i % 2);
    p.x += (Math.random() - 0.5) * 8; p.z += (Math.random() - 0.5) * 8; p.y = (Math.random() - 0.5) * 1.5;
    const tint = new THREE.Color(t < 0.15 ? '#ffcf8a' : tints[i % tints.length]);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, color: tint, transparent: true, opacity: 0.012 + Math.random() * 0.022, depthWrite: false, blending: THREE.AdditiveBlending, rotation: Math.random() * 6.28 }));
    s.position.copy(p); s.scale.setScalar(9 + Math.random() * 12); scene.add(s);
  }
  // core glow
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.0, 0.75, 0.45), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.scale.setScalar(20); scene.add(core);
}

// ---------- the brain (Blender mesh) ----------
setLoad('Waking the brain…');
const brainUniforms = { uTime: { value: 0 }, uPulse: { value: 0 } };
const brain = new THREE.Group(); scene.add(brain);
{
  const g = await within(gltf.loadAsync(window.__BRAIN_URL || ASSETS + 'brain.glb'), 30000).catch((e) => { console.warn('brain', e); return { scene: new THREE.Mesh(new THREE.IcosahedronGeometry(1, 6)) }; });
  const mesh = g.scene.isMesh ? g.scene : g.scene.getObjectByProperty('type', 'Mesh');
  if (!mesh.geometry.getAttribute('color')) mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(mesh.geometry.getAttribute('position').count * 3).fill(0.8), 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: brainUniforms, vertexColors: true,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vCav;
      void main(){ vCav = color.r; vP = position; vec4 wp = modelMatrix * vec4(position,1.0);
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float uTime; uniform float uPulse; varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vCav;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      float noise(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){
        vec3 N = normalize(vN); vec3 V = normalize(vV);
        float ndv = clamp(dot(N,V),0.0,1.0); float fres = pow(1.0-ndv, 2.6);
        float cav = smoothstep(0.25, 0.95, vCav);           // 1 on the folds, 0 deep in the grooves
        vec3 L = normalize(vec3(0.4,0.8,0.5));
        float diff = max(dot(N,L),0.0); float spec = pow(max(dot(reflect(-L,N),V),0.0), 40.0);
        vec3 base = mix(vec3(0.015,0.012,0.04), vec3(0.09,0.07,0.2), cav) * (0.35 + 0.9*diff);
        // neural current flowing through the grooves
        float flow = noise(vP*3.0 + vec3(0.0, uTime*0.35, uTime*0.2));
        float sparks = smoothstep(0.62, 0.9, noise(vP*7.0 - vec3(uTime*0.6, 0.0, uTime*0.4)));
        float groove = 1.0 - cav;
        vec3 gold = vec3(1.0,0.62,0.2), cyan = vec3(0.35,0.75,1.0);
        vec3 emis = groove * (mix(cyan, gold, flow) * (0.35 + 1.6*sparks) + gold*uPulse*1.5);
        vec3 rim = fres * mix(vec3(0.35,0.45,1.3), vec3(0.9,0.5,1.4), 0.5+0.5*N.y) * 1.3;
        vec3 col = base + emis*1.25 + rim + spec*0.35*cav;
        gl_FragColor = vec4(col, 1.0); }`,
  });
  mesh.material = mat;
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox, sz = new THREE.Vector3(); bb.getSize(sz);
  const s = 12 / Math.max(sz.x, sz.y, sz.z);
  g.scene.scale.setScalar(s); g.scene.rotation.y = -0.6;
  brain.add(g.scene);
  // atmosphere shell
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0-abs(dot(normalize(vN),normalize(vV))), 1.6) * smoothstep(0.0, 0.5, abs(dot(normalize(vN),normalize(vV)))); gl_FragColor = vec4(vec3(0.35,0.4,1.0)*f*0.35, 1.0); }`,
  }));
  shell.scale.set(sz.x * s * 0.7, sz.y * s * 0.75, sz.z * s * 0.7); shell.visible = false; brain.add(shell);
  brain.position.y = 1.2;
}

// ---------- work stars ----------
setLoad('Placing 170 pieces of work…');
const starUniforms = { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() } };
const BIG = { books: 3.2, speaking: 2.1, builds: 1.7, courses: 1.7, podcasts: 1.35 };
const rng = (k) => { const x = Math.sin(k * 127.1) * 43758.5453; return x - Math.floor(x); };
// position along the spiral: half by date, half by rank, so busy years don't pile up
const ranked = items.map((it) => dateT(it.date));
const spiralT = (d) => { const x = dateT(d); let n = 0; for (const r of ranked) if (r <= x) n++; return 0.45 * x + 0.55 * (n / ranked.length); };
items.forEach((it, k) => {
  it.t = 0.45 * dateT(it.date) + 0.55 * (k / items.length);
  const p = spiralAt(it.t, 0);
  const dir = p.clone().normalize(); const side = new THREE.Vector3(-dir.z, 0, dir.x);
  p.addScaledVector(dir, (rng(k) - 0.5) * 1.2).addScaledVector(side, (rng(k + 9) - 0.5) * 0.8);
  p.y = 0.6 + (rng(k + 3) - 0.5) * 1.4;
  it.pos = p; it.color = new THREE.Color(it.zone.color); it.size = BIG[it.zone.id] || 1;
});
const starGeo = new THREE.BufferGeometry();
{
  const n = items.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), dim = new Float32Array(n), sel = new Float32Array(n);
  items.forEach((it, i) => { pos.set(it.pos.toArray(), i * 3); col.set(it.color.toArray(), i * 3); size[i] = it.size; dim[i] = 1; });
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  starGeo.setAttribute('size', new THREE.BufferAttribute(size, 1)); starGeo.setAttribute('dim', new THREE.BufferAttribute(dim, 1));
  starGeo.setAttribute('sel', new THREE.BufferAttribute(sel, 1));
}
const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
  uniforms: starUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
  vertexShader: `attribute float size; attribute float dim; attribute float sel; uniform float uTime; uniform float uPx;
    varying vec3 vC; varying float vS; varying float vSel;
    void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv;
      float tw = 0.9 + 0.1*sin(uTime*2.0 + position.x*3.1);
      vC = color * dim * tw; vS = size; vSel = sel;
      gl_PointSize = clamp((size*1.3 + sel*1.6) * uPx * 430.0 / -mv.z, 7.0*uPx, 120.0*uPx); }`,
  fragmentShader: `varying vec3 vC; varying float vS; varying float vSel;
    void main(){ vec2 d = (gl_PointCoord-.5)*2.0; float r = length(d);
      float core = exp(-r*r*60.0); float halo = exp(-r*r*7.0)*0.55; float outer = exp(-r*3.2)*0.18;
      float spikes = (exp(-abs(d.x)*40.0)*exp(-abs(d.y)*3.5) + exp(-abs(d.y)*40.0)*exp(-abs(d.x)*3.5)) * smoothstep(1.2, 2.2, vS+vSel*2.0) * 0.8;
      float ring = vSel * smoothstep(0.06,0.0,abs(r-0.62)) * 0.9;
      vec3 c = vC*(halo + outer + spikes + ring) * 2.2 + vec3(1.0)*core*length(vC)*1.3;
      float edge = smoothstep(1.0, 0.6, r); c *= edge; if (edge <= 0.0) discard;
      gl_FragColor = vec4(c, 1.0); }`,
}));
stars.frustumCulled = false; scene.add(stars);

// ---------- the Proof of Work chain: gold tube with blocks flowing along it ----------
const chainUniforms = { uTime: { value: 0 } };
{
  const curve = new THREE.CatmullRomCurve3(items.map((it) => it.pos), false, 'centripetal');
  const tube = new THREE.TubeGeometry(curve, items.length * 12, 0.045, 6, false);
  const m = new THREE.ShaderMaterial({
    uniforms: chainUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){ float x = vUv.x*${items.length}.0; float blk = pow(fract(x*0.5 - uTime*0.35), 14.0);
        float head = smoothstep(0.985, 1.0, vUv.x);
        vec3 c = vec3(1.0,0.72,0.3) * (0.22 + blk*2.2 + head*3.0);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  scene.add(new THREE.Mesh(tube, m));
}

// ---------- the worlds Nick built (portals) orbit the brain ----------
const worlds = (content.portals || []).map((p, i) => {
  const color = new THREE.Color(p.color || (i ? '#ff6fae' : '#57e0ff'));
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.75, 48, 32), new THREE.MeshPhysicalMaterial({ color: color.clone().multiplyScalar(0.4), emissive: color, emissiveIntensity: 0.35, roughness: 0.25, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.2 }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.03, 8, 96), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2), toneMapped: false }));
  ring.rotation.x = Math.PI / 2.4; m.add(ring);
  scene.add(m);
  return { ...p, mesh: m, color, zone: { id: 'worlds', name: 'Virtual worlds', color: '#' + color.getHexString() }, orbit: i * Math.PI, isWorld: true };
});

// ---------- HTML overlay: year labels, hover tip ----------
const lbl = $('labels');
const years = [];
for (let y = 2016; y <= 2026; y++) {
  const t = spiralT(`${y}-01-01`); const p = spiralAt(t, 0); p.multiplyScalar(1 + 5.5 / p.length()); p.y = -0.5;
  const el = document.createElement('div'); el.className = 'yl'; el.textContent = y; lbl.append(el);
  years.push({ y, p, el, t });
}
const tip = $('tip');

// ---------- post-processing ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W(), H()), LOW ? 0.6 : 0.75, 0.5, 0.78);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const finish = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(W(), H()) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.0,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){ vec2 c = vUv-.5; float d = dot(c,c);
      vec2 off = c * d * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
      col *= 1.0 - smoothstep(0.18, 0.75, d*1.6)*0.55;
      col += (h(vUv*uRes + fract(uTime)*100.0)-0.5)*0.028;
      gl_FragColor = vec4(col,1.0); }`,
});
composer.addPass(finish);

// ---------- selection, filtering, flying ----------
let selected = null, hovered = null, activeZones = new Set(zones.map((z) => z.id)), query = '';
const dimAttr = starGeo.getAttribute('dim'), selAttr = starGeo.getAttribute('sel');
let filament = null;
const filUniforms = { uTime: { value: 0 } };
const filMat = new THREE.ShaderMaterial({
  uniforms: filUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uTime; varying vec2 vUv; void main(){ float p = pow(fract(vUv.x*3.0 - uTime*0.8), 6.0);
    vec3 c = mix(vec3(0.4,0.7,1.0), vec3(1.0,0.7,0.3), vUv.x) * (0.35 + p*2.5) * smoothstep(0.0,0.08,vUv.x); gl_FragColor = vec4(c,1.0); }`,
});
function drawFilament(to) {
  if (filament) { scene.remove(filament); filament.geometry.dispose(); filament = null; }
  if (!to) return;
  const a = brain.position.clone().add(new THREE.Vector3(0, 2.2, 0));
  const mid = a.clone().lerp(to, 0.5); mid.y += 4 + to.length() * 0.12;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, to);
  filament = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.05, 6, false), filMat);
  scene.add(filament);
}

function applyFilter() {
  const q = query.trim().toLowerCase();
  items.forEach((it, i) => {
    const on = activeZones.has(it.zone.id) && (!q || (it.title + ' ' + (it.sub || '') + ' ' + (it.area || '') + ' ' + it.date).toLowerCase().includes(q));
    it.on = on; dimAttr.array[i] = on ? 1 : 0.08;
  });
  dimAttr.needsUpdate = true;
}

let fly = null;
// keep the selected star clear of the card: shift the view left while the card is open on wide screens
function frameOffset() {
  const open = $('card').classList.contains('open');
  if (open && W() > 720) camera.setViewOffset(W(), H(), 200, 0, W(), H());
  else if (open) camera.setViewOffset(W(), H(), 0, H() * 0.24, W(), H());
  else camera.clearViewOffset();
}
function flyTo(target, dist = 16) {
  const from = { p: camera.position.clone(), t: controls.target.clone() };
  const out = target.clone().setY(0); if (out.lengthSq() < 1) out.set(0, 0, 1); out.normalize();
  const to = { t: target.clone(), p: target.clone().addScaledVector(out, dist * 0.75).add(new THREE.Vector3(0, dist * 0.55, 0)).addScaledVector(new THREE.Vector3(-out.z, 0, out.x), dist * 0.35) };
  fly = { from, to, s: performance.now(), d: 1400 };
  controls.autoRotate = false;
}
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const fmtDate = (d) => {
  const [y, m, day] = d.split('-'); const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return m ? `${day ? +day + ' ' : ''}${M[+m - 1]} ${y}` : y;
};
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
let slideState = null;
function showSlides(list) {
  const box = $('c-slides'); slideState = list && list.length ? { list, i: 0 } : null;
  box.hidden = !slideState; if (slideState) setSlide(0);
}
function setSlide(i) {
  if (!slideState) return; const n = slideState.list.length; slideState.i = (i + n) % n;
  $('c-img').src = slideState.list[slideState.i]; $('c-count').textContent = `${slideState.i + 1} / ${n}`;
}

function select(it, { fly: doFly = true } = {}) {
  selected = it;
  selAttr.array.fill(0);
  if (it && !it.isWorld) selAttr.array[items.indexOf(it)] = 1;
  selAttr.needsUpdate = true;
  const card = $('card');
  if (!it) { card.classList.remove('open'); drawFilament(null); frameOffset(); return; }
  const pos = it.isWorld ? it.mesh.position.clone() : it.pos;
  drawFilament(pos);
  brainUniforms.uPulse.value = 1;
  $('c-tag').textContent = it.zone.name; $('c-tag').style.setProperty('--z', it.zone.color);
  $('c-title').textContent = it.title;
  $('c-sub').textContent = [it.sub && !it.sub.includes(it.date) ? it.sub : (it.sub || '').split(' · ')[0], it.date ? fmtDate(it.date) : ''].filter(Boolean).join(' · ');
  $('c-body').textContent = it.body || ''; $('c-body').hidden = !it.body;
  const link = $('c-link');
  if (it.url) { link.href = it.url; link.textContent = `Open on ${host(it.url)} →`; link.hidden = false; } else link.hidden = true;
  if (it.isWorld) $('c-block').innerHTML = 'A world I built · step inside on oncyber';
  else $('c-block').innerHTML = `<b>Block #${it.block}</b> of ${items.length}<br>hash <code>${it.hash}</code><br>prev <code>${it.prev || 'genesis'}</code>`;
  $('c-prev').disabled = it.isWorld || it.block === items[0].block; $('c-next').disabled = it.isWorld || it === items[items.length - 1];
  showSlides(it.slides);
  card.classList.add('open');
  const yr = it.date ? it.date.slice(0, 4) : '';
  document.querySelectorAll('#time button').forEach((b) => b.classList.toggle('on', b.dataset.y === yr));
  if (doFly) flyTo(pos, it.isWorld ? 12 : 20);
  frameOffset();
}
const step = (d) => { if (!selected || selected.isWorld) return; const i = items.indexOf(selected) + d; if (items[i]) select(items[i]); };

// ---------- UI wiring ----------
const chips = $('chips');
for (const z of zones) {
  const n = items.filter((i) => i.zone.id === z.id).length; if (!n) continue;
  const b = document.createElement('button'); b.className = 'chip on'; b.dataset.z = z.id; b.style.setProperty('--z', z.color);
  b.innerHTML = `<i></i>${z.name}<span>${n}</span>`;
  b.onclick = (e) => {
    if (e.shiftKey || e.metaKey) { activeZones = new Set([z.id]); }
    else if (activeZones.has(z.id)) activeZones.delete(z.id); else activeZones.add(z.id);
    if (!activeZones.size) activeZones = new Set(zones.map((x) => x.id));
    chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', activeZones.has(c.dataset.z)));
    applyFilter();
  };
  chips.append(b);
}
$('count').textContent = `${items.length} pieces of work · ${items[0].date.slice(0, 4)} to today`;
const search = $('q'), results = $('results');
function renderResults() {
  const q = query.trim().toLowerCase(); results.innerHTML = '';
  if (!q) { results.hidden = true; return; }
  const hits = items.filter((i) => i.on).slice().sort((a, b) => (b.size - a.size) || (b.block - a.block)).slice(0, 8);
  for (const it of hits) {
    const b = document.createElement('button'); b.style.setProperty('--z', it.zone.color);
    b.innerHTML = `<i></i><span class="t"></span><span class="d">${it.date.slice(0, 7)}</span>`; b.querySelector('.t').textContent = it.title;
    b.onclick = () => { select(it); results.hidden = true; search.blur(); };
    results.append(b);
  }
  if (!hits.length) results.innerHTML = '<div class="none">Nothing matches yet</div>';
  results.hidden = false;
}
search.addEventListener('input', () => { query = search.value; applyFilter(); renderResults(); });
search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const f = results.querySelector('button'); if (f) f.click(); }
  if (e.key === 'Escape') { search.value = ''; query = ''; applyFilter(); renderResults(); search.blur(); }
});
const time = $('time');
for (let y = 2015; y <= 2026; y++) {
  const b = document.createElement('button'); b.dataset.y = y; b.textContent = y;
  const n = items.filter((i) => i.date.startsWith(String(y))).length; b.style.setProperty('--n', Math.min(1, n / 30));
  b.onclick = () => { const it = items.find((i) => i.date.startsWith(String(y)) && i.on) || items.find((i) => i.date.startsWith(String(y))); if (it) select(it); };
  time.append(b);
}
$('c-close').onclick = () => select(null);
$('c-prev').onclick = () => step(-1); $('c-next').onclick = () => step(1);
$('s-prev').onclick = () => setSlide(slideState.i - 1); $('s-next').onclick = () => setSlide(slideState.i + 1);
$('home').onclick = () => { select(null); fly = { from: { p: camera.position.clone(), t: controls.target.clone() }, to: { p: new THREE.Vector3(-52, 44, 80), t: new THREE.Vector3(-2, 0, 0) }, s: performance.now(), d: 1600 }; };
addEventListener('keydown', (e) => {
  if (document.activeElement === search) return;
  if (e.key === '/') { e.preventDefault(); search.focus(); }
  else if (e.key === 'ArrowRight' || e.key === ']') step(1);
  else if (e.key === 'ArrowLeft' || e.key === '[') step(-1);
  else if (e.key === 'Escape') select(null);
});

// picking in screen space (stars are points, so this is cheaper and kinder than raycasting)
const v = new THREE.Vector3();
function pick(cx, cy, radius = 22) {
  let best = null, bd = radius * radius;
  const consider = (it, p, s = 1) => { v.copy(p).project(camera); if (v.z > 1) return;
    const x = (v.x + 1) / 2 * W(), y = (1 - v.y) / 2 * H(); const d = (x - cx) ** 2 + (y - cy) ** 2; if (d < bd * s) { bd = d / s; best = it; } };
  for (const it of items) if (it.on) consider(it, it.pos, it.size);
  for (const w of worlds) consider(w, w.mesh.position, 3);
  return best;
}
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; controls.autoRotate = false; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  const it = pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 34 : 22);
  if (it) select(it);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  hovered = pick(e.clientX, e.clientY);
  renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab';
  if (hovered) { tip.textContent = hovered.title; tip.style.setProperty('--z', hovered.zone.color); tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; tip.classList.add('on'); }
  else tip.classList.remove('on');
});

addEventListener('resize', () => {
  camera.aspect = W() / H(); frameOffset(); camera.updateProjectionMatrix();
  renderer.setSize(W(), H()); composer.setSize(W(), H()); finish.uniforms.uRes.value.set(W(), H());
});

applyFilter();

// ---------- loop ----------
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  for (const u of [diskUniforms, brainUniforms, starUniforms, chainUniforms, filUniforms]) u.uTime.value = t;
  finish.uniforms.uTime.value = t;
  brainUniforms.uPulse.value = Math.max(0, brainUniforms.uPulse.value - dt * 0.8);
  brain.rotation.y = Math.sin(t * 0.15) * 0.25; brain.position.y = 1.2 + Math.sin(t * 0.6) * 0.15;
  worlds.forEach((w, i) => { const a = t * 0.12 + w.orbit; w.mesh.position.set(Math.cos(a) * 10.5, 3.2 + Math.sin(t * 0.5 + i) * 0.4, Math.sin(a) * 10.5); w.mesh.rotation.y = t * 0.3; });
  if (fly) {
    const k = Math.min(1, (performance.now() - fly.s) / fly.d), e = ease(k);
    camera.position.lerpVectors(fly.from.p, fly.to.p, e); controls.target.lerpVectors(fly.from.t, fly.to.t, e);
    if (k >= 1) fly = null;
  }
  controls.update();
  for (const yl of years) {
    v.copy(yl.p).project(camera);
    const vis = v.z < 1 && Math.abs(v.x) < 0.95 && v.y > -0.8 && v.y < 0.6;
    const far = Math.min(1, Math.max(0, (camera.position.distanceTo(controls.target) - 26) / 14));
    yl.el.style.opacity = vis ? far : 0;
    if (vis) yl.el.style.transform = `translate(${(v.x + 1) / 2 * W()}px, ${(1 - v.y) / 2 * H()}px)`;
  }
  composer.render(dt);
  if (!STILL) requestAnimationFrame(frame);
}
$('loading').classList.add('done'); if (STILL) $('loading').style.display = 'none';
if (STILL) {
  // deterministic frame for screenshots: ?still&sel=<block>
  clock.elapsedTime = 3.0;
  const s = params.get('sel'); if (s) { const it = items.find((i) => i.block === +s); if (it) { select(it); camera.position.copy(fly.to.p); controls.target.copy(fly.to.t); fly = null; } }
  const cp = params.get('cam'); if (cp) { const [x, y, z, tx, ty, tz] = cp.split(',').map(Number); camera.position.set(x, y, z); controls.target.set(tx, ty, tz); }
  controls.update(); frame(); window.__ready = true;
} else { requestAnimationFrame(frame); window.__ready = true; }
window.__galaxy = { items, camera, controls, select, flyTo, worlds };
