// Proof of Work universe: Nick's mind at the centre (a Blender-made glass brain holding the
// infinity-pencil logo), surrounded by one galaxy per kind of work. Every dated piece of work
// is a star in its galaxy, oldest at the core, newest at the rim; synapses link the brain to
// each galaxy, and the Proof of Work chain links every piece in date order.
// Assets come from tools/blender/*.py.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { decode, toContent, sha256, sha256full } from './pow-data.js';

const params = new URLSearchParams(location.search);
const LOW = params.get('q') === 'low' || (matchMedia('(pointer:coarse)').matches && params.get('q') !== 'high');
const STILL = params.has('still');
const ASSETS = 'assets/galaxy/';
const $ = (id) => document.getElementById(id);
const setLoad = (t) => { const el = $('load-msg'); if (el) el.textContent = t; };
addEventListener('error', (e) => setLoad('Something went wrong: ' + (e.message || 'unknown error')));
addEventListener('unhandledrejection', (e) => setLoad('Something went wrong: ' + (e.reason && e.reason.message || e.reason)));

// never let one slow or blocked asset hold the whole page on the loading screen
const within = (p, ms = 15000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// ---------- data ----------
// Nick's own universe by default; anyone else's from a share link (#u=…) or a JSON file (?src=…).
let content;
if (location.hash.startsWith('#u=')) content = await toContent(await decode(location.hash.slice(3)));
else if (params.get('src')) content = await toContent(await (await fetch(params.get('src'))).json());
else {
  content = await (await fetch('world/content.json')).json();
  // New work joins the chain without regenerating content.json:
  //   world/feed.json      newest Substack issues (.github/workflows/feed.yml, daily)
  //   world/builds.json    GitHub repos tagged proof-of-work (.github/workflows/builds.yml, daily)
  //   world/additions.json anything added with the "Add to Proof of Work" issue form
  // Each file is { zone?, items: [{ zone?, title, date, url, sub, body }] }; an item's own zone wins.
  const FEEDS = [['world/feed.json', false], ['world/builds.json', true], ['world/additions.json', true]];
  const loaded = await Promise.allSettled(FEEDS.map(([u]) => within(fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)), 5000)));
  try {
    const all = content.zones.flatMap((z) => z.items).filter((i) => typeof i.block === 'number');
    const key = (i) => ((i.url || '').split('?')[0] || 't:' + (i.title || '').trim().toLowerCase());
    const known = new Set(all.flatMap((i) => [key(i), 't:' + (i.title || '').trim().toLowerCase()]));
    let last = all.reduce((a, b) => (b.block > a.block ? b : a), all[0]);
    const lastDate = last.date;
    const fresh = [];
    loaded.forEach((r, n) => {
      if (r.status !== 'fulfilled' || !r.value) return;
      const handAdded = FEEDS[n][1];
      for (const f of r.value.items || []) {
        const zone = content.zones.find((z) => z.id === (f.zone || r.value.zone));
        if (!zone || !f.title || !f.date) continue;
        // the newsletter feed only adds issues newer than the archive; hand-added and tagged work can be older
        if (!handAdded && f.date <= lastDate) continue;
        if (known.has(key(f)) || known.has('t:' + f.title.trim().toLowerCase())) continue;
        known.add(key(f)); known.add('t:' + f.title.trim().toLowerCase());
        fresh.push({ f, zone });
      }
    });
    fresh.sort((a, b) => (a.f.date < b.f.date ? -1 : a.f.date > b.f.date ? 1 : 0));
    for (const { f, zone } of fresh) {
      const url = f.url || '';
      const hash = await sha256full(`${last.hash}|${f.date}|${f.title}|${url}`);
      const it = { title: f.title, sub: f.sub || 'Newsletter', date: f.date, url, block: last.block + 1, hash, prev: last.hash, fresh: true };
      for (const k of ['body', 'media', 'photo']) if (f[k]) it[k] = f[k];
      zone.items.unshift(it); last = it; if (zone.total) zone.total++;
    }
  } catch (e) { /* a missing or broken feed never stops the universe loading */ }
}
const CUSTOM = !!content.custom;
if (CUSTOM) {
  const who = content.owner;
  document.title = `${who} · Proof of Work`;
  $('owner').textContent = who;
  $('homelink').textContent = '✎ Edit'; $('homelink').href = 'build.html' + location.hash;
}
if (!content.zones.some((z) => z.items.length)) { setLoad('This universe has no dated work yet. Add some in the builder.'); throw new Error('empty'); }
// how many pieces a galaxy holds, counting ones not mapped as stars yet (zone.total)
const totalOf = (z) => Math.max(z.total || 0, z.items.filter((i) => typeof i.block === 'number').length);
const items = [];
for (const z of content.zones) for (const it of z.items) if (typeof it.block === 'number') items.push({ ...it, zone: z });
items.sort((a, b) => a.block - b.block);
const zones = content.zones.filter((z) => items.some((i) => i.zone.id === z.id));

// ---------- renderer ----------
const W = () => innerWidth, H = () => innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: STILL });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
renderer.setSize(W(), H());
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, W() / H(), 0.1, 3000);
const HOME = { p: new THREE.Vector3(0, 100, 206), t: new THREE.Vector3(0, -6, 0) };
camera.position.copy(HOME.p);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.06;
controls.minDistance = 5; controls.maxDistance = 420;
controls.autoRotate = !STILL; controls.autoRotateSpeed = 0.12;
controls.target.copy(HOME.t);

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
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };
const rng = (k) => { const x = Math.sin(k * 127.1) * 43758.5453; return x - Math.floor(x); };

// ---------- sky: Cycles-rendered volumetric nebula ----------
setLoad('Rendering the sky…');
const sky = await within(loader.loadAsync(ASSETS + 'nebula.jpg')).catch(() => null);
if (sky) {
  sky.mapping = THREE.EquirectangularReflectionMapping; sky.colorSpace = THREE.SRGBColorSpace;
  scene.background = sky; scene.backgroundIntensity = 0.85;
} else scene.background = new THREE.Color('#02030a');
const pmrem = new THREE.PMREMGenerator(renderer);
const studio = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

// distant background stars for depth
{
  const n = LOW ? 3000 : 8000, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = new THREE.Vector3(gauss(), gauss(), gauss()).normalize().multiplyScalar(600 + Math.random() * 900); p.set(v.toArray(), i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, color: 0x9aa6c8, transparent: true, opacity: 0.7, depthWrite: false })));
}

// ---------- galaxies: one per kind of work ----------
setLoad('Forming the galaxies…');
const cloudTex = await within(loader.loadAsync(ASSETS + 'cloud.webp')).catch(() => glowTex);
cloudTex.colorSpace = THREE.SRGBColorSpace;
const diskUniforms = { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() } };
const diskMat = new THREE.ShaderMaterial({
  uniforms: diskUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
  vertexShader: `attribute float size; attribute float seed; uniform float uTime; uniform float uPx; varying vec3 vC;
    void main(){ vC = color * (0.82 + 0.18*sin(uTime*1.3 + seed));
      vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(size * uPx * 150.0 / -mv.z, 1.0, 24.0); }`,
  fragmentShader: `varying vec3 vC; void main(){ float r = length(gl_PointCoord - .5)*2.0;
    float a = exp(-r*r*5.0); if (a < 0.01) discard; gl_FragColor = vec4(vC * a, 1.0); }`,
});
const galaxies = [];
const RING = 96;
zones.forEach((z, i) => {
  const zi = items.filter((it) => it.zone.id === z.id);
  const n = zi.length;
  const R = 11 + Math.sqrt(n) * 2.3;
  const a = (i / zones.length) * Math.PI * 2 + 0.35;
  const center = new THREE.Vector3(Math.cos(a) * RING, Math.sin(i * 1.9) * 16, Math.sin(a) * RING);
  const group = new THREE.Group(); group.position.copy(center);
  // tilt each disk so none is seen exactly edge-on from the home view
  group.rotation.set(0.35 + rng(i) * 0.5, rng(i + 4) * Math.PI * 2, (rng(i + 7) - 0.5) * 0.6);
  scene.add(group); group.updateMatrixWorld();
  const col = new THREE.Color(z.color), warm = new THREE.Color('#ffe6c0'), deep = col.clone().lerp(new THREE.Color('#1b1f5a'), 0.35);
  const arms = zi.some((it) => it.arm != null) ? Math.max(2, ...zi.map((it) => (it.arm ?? 0) + 1)) : n > 20 ? 3 : 2, twist = 1.25;
  const armAt = (t, arm) => { const r = R * (0.12 + 0.88 * t); const ang = t * Math.PI * 2 * twist + arm * (Math.PI * 2 / arms); return new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r); };
  // particles
  const N = Math.round((LOW ? 2600 : 9000) * (0.6 + Math.min(1.4, n / 25)));
  const pos = new Float32Array(N * 3), cc = new Float32Array(N * 3), size = new Float32Array(N), seed = new Float32Array(N);
  const c = new THREE.Color();
  for (let k = 0; k < N; k++) {
    let p, t;
    if (Math.random() < 0.2) { t = Math.abs(gauss()) * 0.12; p = new THREE.Vector3(gauss(), gauss() * 0.45, gauss()).multiplyScalar(R * 0.12); }
    else { t = Math.pow(Math.random(), 0.85); p = armAt(t, k % arms); const s = R * (0.025 + 0.06 * t); p.x += gauss() * s; p.z += gauss() * s; p.y = gauss() * R * 0.025 * (1.4 - t); }
    pos.set(p.toArray(), k * 3);
    c.copy(warm).lerp(col, Math.min(1, t * 1.6)).lerp(deep, Math.max(0, t - 0.6));
    const b = 0.3 + Math.random() * 0.7; cc.set([c.r * b, c.g * b, c.b * b], k * 3);
    size[k] = Math.random() < 0.02 ? 2.4 + Math.random() * 2 : 0.5 + Math.pow(Math.random(), 3) * 1.4; seed[k] = Math.random() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  group.add(new THREE.Points(g, diskMat));
  // gas clouds along the arms and a bright core
  for (let k = 0, m = LOW ? 8 : 18; k < m; k++) {
    const t = 0.15 + Math.random() * 0.8, p = armAt(t, k % arms);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, color: col.clone().lerp(new THREE.Color('#7a5cff'), Math.random() * 0.4), transparent: true, opacity: 0.025 + Math.random() * 0.03, depthWrite: false, blending: THREE.AdditiveBlending, rotation: Math.random() * 6.28 }));
    s.position.copy(p); s.scale.setScalar(R * (0.25 + Math.random() * 0.25)); group.add(s);
  }
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: warm.clone().lerp(col, 0.25), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.scale.setScalar(R * 0.75); group.add(core);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(R * 2.6); group.add(halo);
  // the work: oldest near the core, newest at the rim, along the first arm
  // items tagged with an arm (e.g. articles, blog and travel in Writing & Reflections) keep to their own arm as a cluster
  const clustered = zi.some((it) => it.arm != null);
  const byArm = {}; zi.forEach((it) => (byArm[it.arm ?? 0] = byArm[it.arm ?? 0] || []).push(it));
  zi.forEach((it, k) => {
    const grp = clustered ? byArm[it.arm ?? 0] : zi, kk = clustered ? grp.indexOf(it) : k, m = grp.length;
    const t = m === 1 ? 0.3 : 0.12 + 0.86 * (kk / (m - 1));
    const p = armAt(t, clustered ? (it.arm ?? 0) : k % arms);
    p.x += (rng(it.block) - 0.5) * R * 0.08; p.z += (rng(it.block + 5) - 0.5) * R * 0.08; p.y = (rng(it.block + 9) - 0.5) * R * 0.04;
    it.pos = p.applyMatrix4(group.matrixWorld); it.galaxy = i;
  });
  galaxies.push({ zone: z, group, center, R, n, items: zi, spin: 0.012 + rng(i) * 0.012 });
});
const BIG = CUSTOM ? {} : { featured: 2.0, speaking: 2.0, web3art: 1.8, builds: 1.9, podcasts: 1.3 };
items.forEach((it) => { it.color = new THREE.Color(it.star ? '#ffd84d' : it.zone.color); it.size = it.star ? 3.4 : BIG[it.zone.id] || 1; });

// ---------- the mind at the centre: glass brain, neural network, 3D infinity pencil ----------
setLoad('Waking the brain…');
const brainUniforms = { uTime: { value: 0 }, uPulse: { value: 0 } };
const brain = new THREE.Group(); scene.add(brain);
const brainRings = []; let pencil = null;
{
  const g = await within(gltf.loadAsync(window.__BRAIN_URL || ASSETS + 'brain.glb'), 30000).catch((e) => { console.warn('brain', e); return { scene: new THREE.Mesh(new THREE.IcosahedronGeometry(1, 6)) }; });
  const mesh = g.scene.isMesh ? g.scene : g.scene.getObjectByProperty('type', 'Mesh');
  if (!mesh.geometry.getAttribute('color')) mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(mesh.geometry.getAttribute('position').count * 3).fill(0.8), 3));
  mesh.material = new THREE.ShaderMaterial({
    uniforms: brainUniforms, vertexColors: true, transparent: true, depthWrite: false,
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
        float cav = smoothstep(0.25, 0.95, vCav);
        vec3 L = normalize(vec3(0.4,0.8,0.5));
        float diff = max(dot(N,L),0.0); float spec = pow(max(dot(reflect(-L,N),V),0.0), 40.0);
        vec3 base = mix(vec3(0.015,0.012,0.04), vec3(0.09,0.07,0.2), cav) * (0.35 + 0.9*diff);
        float flow = noise(vP*3.0 + vec3(0.0, uTime*0.35, uTime*0.2));
        float sparks = smoothstep(0.62, 0.9, noise(vP*7.0 - vec3(uTime*0.6, 0.0, uTime*0.4)));
        float groove = 1.0 - cav;
        vec3 gold = vec3(1.0,0.62,0.2), cyan = vec3(0.35,0.75,1.0);
        vec3 emis = groove * (mix(cyan, gold, flow) * (0.35 + 1.6*sparks) + gold*uPulse*1.5);
        vec3 rim = fres * mix(vec3(0.35,0.45,1.3), vec3(0.9,0.5,1.4), 0.5+0.5*N.y);
        vec3 col = base + emis*0.9 + rim*0.8 + spec*0.6*cav;
        float alpha = clamp(0.30 + groove*0.25 + fres*0.55 + spec*0.5, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha); }`,
  });
  mesh.geometry.computeBoundingBox();
  const sz = new THREE.Vector3(); mesh.geometry.boundingBox.getSize(sz);
  const s = 24 / Math.max(sz.x, sz.y, sz.z);
  g.scene.scale.setScalar(s); g.scene.rotation.y = -0.6; g.scene.renderOrder = 3;
  brain.add(g.scene);
  const half = sz.clone().multiplyScalar(s * 0.5 * 0.8);

  // neurons wired to their nearest neighbours, with pulses travelling along each link
  const NN = LOW ? 220 : 420, pts = [];
  while (pts.length < NN) {
    const v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    if (v.lengthSq() > 1 || v.lengthSq() < 0.25) continue; // leave the middle clear for the pencil
    pts.push(v.multiply(half));
  }
  const seg = [];
  pts.forEach((a, i) => {
    pts.map((b, j) => [a.distanceToSquared(b), j]).filter((d) => d[1] > i).sort((x, y) => x[0] - y[0]).slice(0, 2)
      .forEach(([, j]) => seg.push(a.x, a.y, a.z, pts[j].x, pts[j].y, pts[j].z));
  });
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const aT = new Float32Array(seg.length / 3), aP = new Float32Array(seg.length / 3);
  for (let k = 0; k < aT.length; k += 2) { const ph = Math.random() * 10; aT[k + 1] = 1; aP[k] = aP[k + 1] = ph; }
  ng.setAttribute('aT', new THREE.BufferAttribute(aT, 1)); ng.setAttribute('aP', new THREE.BufferAttribute(aP, 1));
  const net = new THREE.LineSegments(ng, new THREE.ShaderMaterial({
    uniforms: brainUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aT; attribute float aP; varying float vT; varying float vP; varying vec3 vPos;
      void main(){ vT = aT; vP = aP; vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uPulse; varying float vT; varying float vP; varying vec3 vPos;
      void main(){ float head = fract(uTime*0.45 + vP*0.37); float p = smoothstep(0.18, 0.0, abs(vT - head));
        vec3 c = mix(vec3(0.3,0.55,1.0), vec3(1.0,0.72,0.3), smoothstep(-4.0, 4.0, vPos.y));
        gl_FragColor = vec4(c * (0.08 + p*1.4 + uPulse*0.4), 1.0); }`,
  }));
  net.renderOrder = 2; brain.add(net);

  // the infinity pencil (Blender model) floating inside, lit by a studio environment
  const pg = CUSTOM ? null : await within(gltf.loadAsync(window.__PENCIL_URL || ASSETS + 'pencil.glb'), 20000).catch((e) => { console.warn('pencil', e); return null; });
  if (pg) {
    pencil = new THREE.Group();
    const inner = pg.scene;
    inner.traverse((o) => { if (o.isMesh) { o.material.envMap = studio; o.material.envMapIntensity = 0.75; } });
    inner.rotation.set(Math.PI / 2, Math.PI, 0); // stand it up, eraser top-left like the logo
    inner.scale.setScalar(half.x * 0.78);
    pencil.add(inner); pencil.renderOrder = 1; brain.add(pencil);
    const warm = new THREE.PointLight(0xffc27a, 9, 30, 1.6); warm.position.set(0, 2, 4); brain.add(warm);
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(0.8, 0.55, 1.0), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(half.x * 4.2, half.y * 4, 1); brain.add(glow);
  for (const [r, tilt, w] of [[18, 0.32, 0.07], [20, -0.22, 0.045]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, w, 8, 256), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.05, 0.45), transparent: true, opacity: 0.32, toneMapped: false, depthWrite: false }));
    ring.rotation.set(Math.PI / 2 + tilt, 0, tilt * 0.6); ring.userData.spin = tilt > 0 ? 0.05 : -0.035; brain.add(ring); brainRings.push(ring);
  }
}

// ---------- synapses: brain to every galaxy ----------
const synUniforms = { uTime: { value: 0 } };
for (const gx of galaxies) {
  const a = new THREE.Vector3(0, 0, 0), b = gx.center.clone();
  const mid = a.clone().lerp(b, 0.5); mid.y += 18;
  const tube = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 90, 0.18, 6, false);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...synUniforms, uCol: { value: new THREE.Color(gx.zone.color) }, uOff: { value: Math.random() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uCol; uniform float uOff; varying vec2 vUv;
      void main(){ float p = pow(fract(vUv.x*2.0 - uTime*0.25 + uOff), 10.0);
        float fade = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        gl_FragColor = vec4(mix(uCol, vec3(1.0,0.8,0.5), p) * (0.12 + p*1.6) * fade, 1.0); }`,
  });
  m.uniforms.uTime = synUniforms.uTime; scene.add(new THREE.Mesh(tube, m));
}

// ---------- work stars ----------
const starUniforms = { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() } };
const starGeo = new THREE.BufferGeometry();
{
  const n = items.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), dim = new Float32Array(n).fill(1), sel = new Float32Array(n);
  items.forEach((it, i) => { pos.set(it.pos.toArray(), i * 3); col.set(it.color.toArray(), i * 3); size[i] = it.size; });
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
      gl_PointSize = clamp((size*1.3 + sel*1.6) * uPx * 520.0 / -mv.z, 6.0*uPx, 120.0*uPx); }`,
  fragmentShader: `varying vec3 vC; varying float vS; varying float vSel;
    void main(){ vec2 d = (gl_PointCoord-.5)*2.0; float r = length(d);
      float core = exp(-r*r*60.0); float halo = exp(-r*r*7.0)*0.55; float outer = exp(-r*3.2)*0.18;
      float spikes = (exp(-abs(d.x)*40.0)*exp(-abs(d.y)*3.5) + exp(-abs(d.y)*40.0)*exp(-abs(d.x)*3.5)) * smoothstep(1.2, 2.2, vS+vSel*2.0) * 0.8;
      float ring = vSel * smoothstep(0.06,0.0,abs(r-0.62)) * 0.9;
      vec3 c = vC*(halo + outer + spikes + ring) * 2.2 + vec3(1.0)*core*length(vC)*1.3;
      float edge = smoothstep(1.0, 0.6, r); c *= edge; if (edge <= 0.0) discard;
      gl_FragColor = vec4(c, 1.0); }`,
}));
stars.frustumCulled = false; stars.renderOrder = 5; scene.add(stars);

// ---------- the Proof of Work chain (toggle): every piece linked in date order ----------
const chainUniforms = { uTime: { value: 0 } };
const chain = (() => {
  const pts = []; items.forEach((it) => pts.push(it.pos));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const m = new THREE.ShaderMaterial({
    uniforms: chainUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){ float blk = pow(fract(vUv.x*${items.length}.0*0.5 - uTime*0.35), 14.0);
        gl_FragColor = vec4(vec3(1.0,0.72,0.3) * (0.16 + blk*1.8), 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, items.length * 16, 0.09, 5, false), m);
  mesh.visible = false; scene.add(mesh); return mesh;
})();

// ---------- post-processing ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W(), H()), LOW ? 0.65 : 0.8, 0.55, 0.72));
composer.addPass(new OutputPass());
const finish = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(W(), H()) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.0,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){ vec2 c = vUv-.5; float d = dot(c,c); vec2 off = c * d * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
      col *= 1.0 - smoothstep(0.18, 0.75, d*1.6)*0.5;
      col += (h(vUv*uRes + fract(uTime)*100.0)-0.5)*0.026;
      gl_FragColor = vec4(col,1.0); }`,
});
composer.addPass(finish);

// ---------- state ----------
let selected = null, focusGx = null, yearFilter = null, query = '';
const dimAttr = starGeo.getAttribute('dim'), selAttr = starGeo.getAttribute('sel');
const matches = (it) => (!query || (it.title + ' ' + (it.sub || '') + ' ' + (it.area || '') + ' ' + it.date + ' ' + it.zone.name).toLowerCase().includes(query))
  && (!yearFilter || it.date.startsWith(yearFilter));
function applyDim() {
  items.forEach((it, i) => {
    it.on = matches(it);
    dimAttr.array[i] = !it.on ? 0.07 : selected && selected.zone.id !== it.zone.id ? 0.45 : 1;
  });
  dimAttr.needsUpdate = true;
}

let fly = null;
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
function flyTo(p, t, d = 1500, spin = false) { fly = { from: { p: camera.position.clone(), t: controls.target.clone() }, to: { p, t }, s: performance.now(), d, intro: spin }; controls.autoRotate = false; }
function viewFor(target, dist) {
  // look at `target` from outside the universe, a little above
  const out = target.clone().setY(0); if (out.lengthSq() < 1) out.set(0, 0, 1); out.normalize();
  return target.clone().addScaledVector(out, dist * 0.8).add(new THREE.Vector3(0, dist * 0.5, 0)).addScaledVector(new THREE.Vector3(-out.z, 0, out.x), dist * 0.3);
}
let presenting = false;
function frameOffset() {
  if (presenting) { if (W() > 720) camera.setViewOffset(W(), H(), -W() * 0.13, H() * 0.05, W(), H()); else camera.setViewOffset(W(), H(), 0, H() * 0.12, W(), H()); return; }
  const open = $('card').classList.contains('open');
  if (open && W() > 720) camera.setViewOffset(W(), H(), 20, 0, W(), H());
  else if (W() > 720) camera.setViewOffset(W(), H(), -120, 0, W(), H());
  else if (open) camera.setViewOffset(W(), H(), 0, H() * 0.24, W(), H());
  else camera.clearViewOffset();
}

const fmtDate = (d) => { const [y, m, day] = d.split('-'); const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; return m ? `${day ? +day + ' ' : ''}${M[+m - 1]} ${y}` : y; };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
let slideState = null;
function showSlides(list) { slideState = list && list.length ? { list, i: 0 } : null; $('c-slides').hidden = !slideState; if (slideState) setSlide(0); }
function setSlide(i) { if (!slideState) return; const n = slideState.list.length; slideState.i = (i + n) % n; $('c-img').src = slideState.list[slideState.i]; $('c-count').textContent = `${slideState.i + 1} / ${n}`; }

// Video, audio or a photo on the front of the card. YouTube loads only when played (privacy-enhanced mode).
const ytId = (u) => (/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/.exec(u || '') || [])[1];
const xId = (u) => (/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/.exec(u || '') || [])[1];
// Substack's stable podcast URL has no file extension. It redirects to a signed mp3
// that expires after about a day, so the card stores the stable URL and the player follows it.
const isAudio = (u) => /\.(mp3|m4a|wav|ogg)(\?|$)/i.test(u) || /\/api\/v1\/audio\/upload\/[^/?#]+\/src\/?$/i.test(u);
let xLoad = null;
function loadX() {
  if (window.twttr && window.twttr.widgets) return Promise.resolve(window.twttr);
  return xLoad || (xLoad = new Promise((res, rej) => {
    const sc = document.createElement('script'); sc.src = 'https://platform.twitter.com/widgets.js'; sc.async = true; sc.charset = 'utf-8';
    sc.onload = () => (window.twttr && window.twttr.widgets ? res(window.twttr) : rej());
    sc.onerror = () => { xLoad = null; rej(); };
    document.head.appendChild(sc);
  }));
}
function renderMedia(it) {
  const box = $('c-media'); box.innerHTML = ''; box.hidden = true;
  if (!it) return;
  const src = it.media || '', yt = ytId(src) || ytId(it.url);
  const add = (el) => { box.appendChild(el); box.hidden = false; return el; };
  if (yt) {
    const b = add(document.createElement('button')); b.className = 'play'; b.setAttribute('aria-label', `Play video: ${it.title}`);
    b.innerHTML = `<img alt="" loading="lazy" src="https://img.youtube.com/vi/${yt}/hqdefault.jpg"><span>Plays here</span>`;
    b.onclick = () => { box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0" title="${it.title.replace(/"/g, '&quot;')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`; };
  } else if (xId(src) || xId(it.url)) {
    // X has no plain video player to embed, so the whole post (with its video) loads, on request, in dark mode.
    const id = xId(src) || xId(it.url);
    const b = add(document.createElement('button')); b.className = 'play xbtn'; b.setAttribute('aria-label', `Show the post with video: ${it.title}`);
    b.innerHTML = `<span>Show the post and video here</span>`;
    b.onclick = () => {
      box.innerHTML = '<div class="xpost">Loading the post from x.com…</div>';
      const slot = box.firstChild;
      loadX().then((tw) => tw.widgets.createTweet(id, slot, { theme: 'dark', dnt: true, align: 'center' }))
        .then((el) => { if (el) slot.firstChild && slot.firstChild.nodeType === 3 && slot.removeChild(slot.firstChild); else slot.textContent = 'The post could not load here. Use the link below to open it on x.com.'; })
        .catch(() => { slot.textContent = 'The post could not load here. Use the link below to open it on x.com.'; });
    };
  } else if (isAudio(src)) {
    const a = add(document.createElement('audio')); a.controls = true; a.preload = 'none'; a.src = src;
  } else if (/\.(mp4|webm|mov)(\?|$)/i.test(src)) {
    const v = add(document.createElement('video')); v.controls = true; v.preload = 'metadata'; v.playsInline = true; v.src = src; if (it.photo) v.poster = it.photo;
  } else if (/open\.spotify\.com|soundcloud\.com|vimeo\.com|anchor\.fm|podcasters\.spotify/.test(src)) {
    let u = src;
    if (/open\.spotify\.com\/(?!embed)/.test(u)) u = u.replace('open.spotify.com/', 'open.spotify.com/embed/');
    else if (/soundcloud\.com/.test(u) && !/w\.soundcloud/.test(u)) u = `https://w.soundcloud.com/player/?url=${encodeURIComponent(u)}`;
    else if (/vimeo\.com\/(\d+)/.test(u)) u = `https://player.vimeo.com/video/${/vimeo\.com\/(\d+)/.exec(u)[1]}`;
    const f = add(document.createElement('iframe')); f.src = u; f.title = it.title; f.loading = 'lazy'; f.allow = 'autoplay; encrypted-media; fullscreen';
    if (!/vimeo/.test(u)) f.className = 'sound';
  } else if (!(it.slides && it.slides.length) && it.photo || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(src)) {
    const img = add(document.createElement('img')); img.className = 'photo'; img.alt = it.title; img.loading = 'lazy'; img.src = it.photo || src;
    img.onerror = () => { box.hidden = true; };
  }
}

function focusGalaxy(gx, { flyThere = true } = {}) {
  focusGx = gx; renderList();
  if (gx && flyThere) flyTo(viewFor(gx.center, gx.R * 2.6), gx.center.clone());
}
function select(it, { flyThere = true } = {}) {
  selected = it;
  selAttr.array.fill(0); if (it) selAttr.array[items.indexOf(it)] = 1; selAttr.needsUpdate = true;
  applyDim();
  const card = $('card');
  if (!it) { renderMedia(null); card.classList.remove('open', 'flipped'); frameOffset(); renderList(); return; }
  brainUniforms.uPulse.value = 1;
  focusGx = galaxies[it.galaxy];
  $('c-tag').textContent = it.zone.name; $('c-tag').style.setProperty('--z', it.zone.color);
  $('c-title').textContent = it.title;
  $('c-sub').textContent = [it.sub && !it.sub.includes(it.date) ? it.sub : (it.sub || '').split(' · ')[0], fmtDate(it.date)].filter(Boolean).join(' · ');
  renderMedia(it);
  const link = $('c-link');
  if (it.url) { link.href = it.url; link.textContent = `Open on ${host(it.url)} →`; link.hidden = false; } else link.hidden = true;
  $('c-block').innerHTML = `<b>Block #${it.block}</b> of ${items.length} · hash <code>${it.hash.slice(0, 12)}…</code>`;
  renderBack(it);
  $('c-prev').disabled = it === items[0]; $('c-next').disabled = it === items[items.length - 1];
  showSlides(it.slides);
  card.classList.add('open');
  if (flyThere) flyTo(viewFor(it.pos, 16), it.pos.clone(), 1300);
  frameOffset(); renderList();
}
const step = (d) => { if (!selected) return; const i = items.indexOf(selected) + d; if (items[i]) select(items[i]); };

// ---------- browse panel ----------
const list = $('list'), search = $('q');
function row(it) {
  const b = document.createElement('button'); b.className = 'it' + (it === selected ? ' on' : ''); b.style.setProperty('--z', it.zone.color);
  b.innerHTML = `<i></i><span class="t"></span><span class="d">${it.date.slice(0, 7)}</span>`; b.querySelector('.t').textContent = it.title;
  b.onclick = () => { stopTour(); select(it); if (W() <= 720) document.body.classList.remove('browsing'); };
  return b;
}
function renderList() {
  list.innerHTML = '';
  const filtering = query || yearFilter;
  if (!filtering && !focusGx) {
    for (const gx of galaxies) {
      const b = document.createElement('button'); b.className = 'gx'; b.style.setProperty('--z', gx.zone.color);
      b.innerHTML = `<i></i><span class="t">${gx.zone.name}</span><span class="d">${totalOf(gx.zone)}</span><span class="go">›</span>`;
      b.onclick = () => { stopTour(); focusGalaxy(gx); };
      list.append(b);
    }
    $('list-head').textContent = 'Galaxies';
    $('back').hidden = true;
    return;
  }
  let shown = items.filter((it) => it.on && (!focusGx || filtering || it.galaxy === galaxies.indexOf(focusGx)));
  shown = shown.slice().sort((a, b) => b.block - a.block);
  $('list-head').textContent = filtering ? `${shown.length} match${shown.length === 1 ? '' : 'es'}${yearFilter ? ' in ' + yearFilter : ''}` : `${focusGx.zone.name} · ${shown.length}`;
  $('back').hidden = false;
  if (!shown.length) list.innerHTML = '<div class="none">Nothing matches</div>';
  for (const it of shown) list.append(row(it));
  const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
$('back').onclick = () => { query = ''; search.value = ''; yearFilter = null; markYears(); focusGx = null; select(null); goHome(); };
search.addEventListener('input', () => { query = search.value.trim().toLowerCase(); applyDim(); renderList(); document.body.classList.add('browsing'); });
search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const f = list.querySelector('button.it'); if (f) f.click(); }
  if (e.key === 'Escape') { search.value = ''; query = ''; applyDim(); renderList(); search.blur(); }
});
$('browse').onclick = () => document.body.classList.toggle('browsing');
if (CUSTOM) search.placeholder = 'Search ' + (content.owner === 'My' ? 'my' : content.owner.split(' ')[0] + "'s") + ' work…';
$('count').textContent = (CUSTOM && content.tagline ? content.tagline + ' · ' : '') + `${content.zones.reduce((a, z) => a + totalOf(z), 0)} pieces of work · ${galaxies.length} galaxies · ${items[0].date.slice(0, 4)} to today`;

// timeline: a year filter across all galaxies
const time = $('time');
function markYears() { time.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.y === yearFilter)); }
const y0 = +items[0].date.slice(0, 4), y1 = Math.max(+items[items.length - 1].date.slice(0, 4), new Date().getFullYear());
for (let y = y0; y <= y1; y++) {
  const b = document.createElement('button'); b.dataset.y = y; b.textContent = y;
  const n = items.filter((i) => i.date.startsWith(String(y))).length; b.style.setProperty('--n', Math.min(1, n / 30));
  b.onclick = () => { stopTour(); yearFilter = yearFilter === String(y) ? null : String(y); markYears(); applyDim(); renderList(); document.body.classList.add('browsing'); };
  time.append(b);
}

// guided tour of highlights
const featured = (() => {
  const by = (id, k, newest = true) => items.filter((i) => i.zone.id === id).sort((a, b) => (newest ? b.block - a.block : a.block - b.block)).slice(0, k);
  if (CUSTOM) return galaxies.map((g) => g.items[g.items.length - 1]);
  return [...items.filter((i) => i.star), ...by('speaking', 3), ...by('builds', 3), ...by('web3weekly', 1), ...by('podcasts', 1), ...by('writing', 1), ...by('featured', 2).filter((i) => !i.star), ...by('web3art', 2), ...by('writing', 1, false)];
})();
let tour = null;
function stopTour() { if (tour) { clearInterval(tour); tour = null; $('tour').classList.remove('on'); $('tour').textContent = '▶ Tour highlights'; } }
$('tour').onclick = () => {
  if (tour) return stopTour();
  let k = 0; const next = () => { select(featured[k % featured.length]); k++; };
  next(); tour = setInterval(next, 7000); $('tour').classList.add('on'); $('tour').textContent = '■ Stop tour';
};
$('chain').onclick = () => { chain.visible = !chain.visible; $('chain').classList.toggle('on', chain.visible); };
function goHome() { flyTo(HOME.p.clone(), HOME.t.clone(), 1600); }
$('home').onclick = () => { stopTour(); focusGx = null; select(null); goHome(); };

// ---------- the back of the card: context, neighbours and a proof you can re-check ----------
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => { const [y, m, day] = d.split('-'); return m ? `${day ? +day + ' ' : ''}${FULL[+m - 1]} ${y}` : y; };
const ago = (d) => {
  const [y, m = '6'] = d.split('-'), now = new Date(), months = (now.getFullYear() - +y) * 12 + (now.getMonth() + 1 - +m);
  if (months < 1) return 'this month'; if (months < 12) return `${months} month${months > 1 ? 's' : ''} ago`;
  const yrs = Math.round(months / 12); return `about ${yrs} year${yrs > 1 ? 's' : ''} ago`;
};
const kindOf = (it) => (it.sub || '').split(' · ')[0] || 'Piece of work';
function nearRow(x) {
  const li = document.createElement('li'), b = document.createElement('button');
  b.innerHTML = '<i></i><span></span><em></em>'; b.style.setProperty('--z', x.zone.color);
  b.querySelector('span').textContent = x.title; b.querySelector('em').textContent = x.date.slice(0, 7);
  b.onclick = () => { stopTour(); select(x); }; li.append(b); return li;
}
function renderBack(it) {
  const z = it.zone, same = items.filter((x) => x.zone === z), k = same.indexOf(it);
  $('b-tag').textContent = z.name; $('b-tag').style.setProperty('--z', z.color);
  $('b-title').textContent = it.title;
  const about = it.body || [z.blurb || (CUSTOM ? `One of ${same.length} pieces in ${content.owner === 'My' ? 'my' : content.owner + "'s"} ${z.name} galaxy.` : '')].filter(Boolean).join(' ');
  $('b-about').textContent = about; $('b-about').hidden = !about;
  const facts = [['Kind', kindOf(it)], ['When', `${longDate(it.date)} · ${ago(it.date)}`], ['In its galaxy', `#${k + 1} of ${same.length} in ${z.name}${k === same.length - 1 ? ' (newest)' : k === 0 ? ' (first)' : ''}`]];
  const place = (it.sub || '').split(' · ').find((p) => /,\s*[A-Z]/.test(p)); if (place) facts.push(['Where', place]);
  const dl = $('b-facts'); dl.innerHTML = '';
  for (const [a, b] of facts) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; dl.append(dt, dd); }
  if (it.url) { const dt = document.createElement('dt'), dd = document.createElement('dd'), a = document.createElement('a'); dt.textContent = 'Source'; a.href = it.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = host(it.url) + ' ↗'; dd.append(a); dl.append(dt, dd); }
  else { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = 'Source'; dd.textContent = 'Not online (kept in the archive)'; dl.append(dt, dd); }
  // what came right before and after in the same galaxy, and what else happened that month
  const near = $('b-near'); near.innerHTML = '';
  const nb = [same[k - 1], same[k + 1]].filter(Boolean);
  if (nb.length) { const h = document.createElement('h4'); h.textContent = `Before and after, in ${z.name}`; const ul = document.createElement('ul'); nb.forEach((x) => ul.append(nearRow(x))); near.append(h, ul); }
  const month = items.filter((x) => x !== it && x.zone !== z && x.date.slice(0, 7) === it.date.slice(0, 7)).slice(0, 4);
  if (month.length && it.date.length > 4) { const h = document.createElement('h4'); h.textContent = `Also from ${longDate(it.date.slice(0, 7))}`; const ul = document.createElement('ul'); month.forEach((x) => ul.append(nearRow(x))); near.append(h, ul); }
  const prevBlock = items.find((x) => x.block === it.block - 1);
  $('b-proof').innerHTML = `<h4>Proof of work</h4><b>Block #${it.block}</b> of ${items.length}<br>hash <code></code><br>prev <code></code><br>` +
    `<span>${prevBlock ? `Links to block #${prevBlock.block}: ${prevBlock.title.length > 40 ? prevBlock.title.slice(0, 38) + '…' : prevBlock.title}` : 'The genesis block: where the chain starts.'}</span><br><button id="b-verify">Verify this block</button>`;
  $('b-proof').querySelector('span').textContent = $('b-proof').querySelector('span').textContent; // keep titles as text
  const codes = $('b-proof').querySelectorAll('code'); codes[0].textContent = it.hash; codes[1].textContent = it.prev || 'none (first block)';
  $('b-verify').onclick = async () => {
    const btn = $('b-verify'); btn.textContent = 'Checking…';
    const h = await sha256full(`${it.prev || ''}|${it.date}|${it.title}|${it.url || ''}`);
    const linked = !prevBlock || (it.prev || '').slice(0, 16) === prevBlock.hash.slice(0, 16);
    const ok = h.startsWith(it.hash) && linked;
    btn.className = ok ? 'ok' : 'bad';
    btn.textContent = ok ? '✓ Verified: SHA-256 of prev | date | title | link matches, and it links to the block before' : '✗ This block does not match its contents';
  };
}
$('c-flip').onclick = () => $('card').classList.add('flipped');
$('c-unflip').onclick = () => $('card').classList.remove('flipped');
$('c-close2').onclick = () => { stopTour(); select(null); };
$('c-close').onclick = () => { stopTour(); select(null); };
$('c-prev').onclick = () => { stopTour(); step(-1); }; $('c-next').onclick = () => { stopTour(); step(1); };
$('s-prev').onclick = () => setSlide(slideState.i - 1); $('s-next').onclick = () => setSlide(slideState.i + 1);
addEventListener('keydown', (e) => {
  if (document.activeElement === search) return;
  if (e.key === '/') { e.preventDefault(); search.focus(); }
  else if (e.key === 'ArrowRight' || e.key === ']') { stopTour(); step(1); }
  else if (e.key === 'ArrowLeft' || e.key === '[') { stopTour(); step(-1); }
  else if (e.key === 'Escape') { stopTour(); select(null); }
});

// ---------- labels: galaxy names (clickable), and work titles when you are close ----------
const lbl = $('labels'), v = new THREE.Vector3();
for (const gx of galaxies) {
  const el = document.createElement('button'); el.className = 'gl'; el.style.setProperty('--z', gx.zone.color);
  el.innerHTML = `<b></b><span>${totalOf(gx.zone)}</span>`; el.querySelector('b').textContent = gx.zone.name;
  el.onclick = () => { stopTour(); focusGalaxy(gx); };
  lbl.append(el); gx.label = el;
}
const pool = Array.from({ length: 16 }, () => { const d = document.createElement('div'); d.className = 'sl'; lbl.append(d); return d; });
const toScreen = (p) => { v.copy(p).project(camera); return v.z < 1 ? [(v.x + 1) / 2 * W(), (1 - v.y) / 2 * H()] : null; };
function updateLabels() {
  const camD = camera.position.distanceTo(controls.target);
  let near = null, nd = Infinity;
  for (const gx of galaxies) { const d = camera.position.distanceTo(gx.center); if (d < nd) { nd = d; near = gx; } }
  const inside = near && nd < near.R * 3.4;
  for (const gx of galaxies) {
    const s = toScreen(gx.center.clone().add(new THREE.Vector3(0, gx.R * 0.42, 0)));
    const show = s && s[0] > 40 && s[0] < W() - 40 && s[1] > 40 && s[1] < H() - 40 && !(inside && gx === near) && camD > 25;
    gx.label.style.opacity = show ? 1 : 0; gx.label.style.pointerEvents = show ? 'auto' : 'none';
    if (s) gx.label.style.transform = `translate(${s[0]}px, ${s[1]}px) translate(-50%, -100%)`;
  }
  let k = 0;
  if (inside) {
    const cand = near.items.filter((it) => it.on).map((it) => ({ it, s: toScreen(it.pos), d: camera.position.distanceToSquared(it.pos) }))
      .filter((c) => c.s && c.s[0] > 0 && c.s[0] < W() && c.s[1] > 0 && c.s[1] < H()).sort((a, b) => a.d - b.d);
    const placed = [];
    for (const c of cand) {
      if (k >= pool.length) break;
      if (placed.some((p) => Math.abs(p[0] - c.s[0]) < 230 && Math.abs(p[1] - c.s[1]) < 22)) continue; // avoid overlaps
      placed.push(c.s);
      const el = pool[k++]; const t = c.it.title;
      el.textContent = t.length > 34 ? t.slice(0, 32) + '…' : t;
      el.classList.toggle('on', c.it === selected);
      el.style.transform = `translate(${c.s[0] + 9}px, ${c.s[1]}px) translateY(-50%)`; el.style.opacity = 1;
    }
  }
  for (; k < pool.length; k++) pool[k].style.opacity = 0;
}

// ---------- picking ----------
const tip = $('tip');
function pick(cx, cy, radius = 22) {
  let best = null, bd = radius * radius;
  for (const it of items) {
    if (!it.on) continue; const s = toScreen(it.pos); if (!s) continue;
    const d = ((s[0] - cx) ** 2 + (s[1] - cy) ** 2) / it.size; if (d < bd) { bd = d; best = it; }
  }
  return best;
}
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; controls.autoRotate = false; if (fly && fly.intro) fly.d = Math.min(fly.d, performance.now() - fly.s + 400); });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  const it = pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 34 : 22);
  if (it) { stopTour(); select(it); return; }
  // clicking a galaxy's glow flies into it
  for (const gx of galaxies) { const s = toScreen(gx.center); if (s && Math.hypot(s[0] - e.clientX, s[1] - e.clientY) < 40) { stopTour(); focusGalaxy(gx); return; } }
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  const h = pick(e.clientX, e.clientY);
  renderer.domElement.style.cursor = h ? 'pointer' : 'grab';
  if (h) { tip.innerHTML = ''; const b = document.createElement('b'); b.textContent = h.title; tip.append(b, ` · ${h.zone.name} · ${h.date.slice(0, 7)}`); tip.style.setProperty('--z', h.zone.color); tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; tip.classList.add('on'); }
  else tip.classList.remove('on');
});
addEventListener('resize', () => {
  camera.aspect = W() / H(); frameOffset(); camera.updateProjectionMatrix();
  renderer.setSize(W(), H()); composer.setSize(W(), H()); finish.uniforms.uRes.value.set(W(), H());
});
applyDim(); renderList(); frameOffset();

// ---------- loop ----------
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  for (const u of [diskUniforms, brainUniforms, starUniforms, chainUniforms, synUniforms]) u.uTime.value = t;
  finish.uniforms.uTime.value = t;
  brainUniforms.uPulse.value = Math.max(0, brainUniforms.uPulse.value - dt * 0.8);
  brain.rotation.y = Math.sin(t * 0.15) * 0.3; brain.position.y = Math.sin(t * 0.6) * 0.25;
  for (const r of brainRings) r.rotation.z += r.userData.spin * dt;
  if (pencil) { pencil.rotation.y = Math.sin(t * 0.4) * 0.5; pencil.position.y = Math.sin(t * 0.9) * 0.2; }
  if (fly) {
    const k = Math.min(1, Math.max(0, (performance.now() - fly.s) / fly.d)), e = fly.intro ? 1 - Math.pow(1 - k, 4) : ease(k);
    camera.position.lerpVectors(fly.from.p, fly.to.p, e); controls.target.lerpVectors(fly.from.t, fly.to.t, e);
    if (k >= 1) { if (fly.intro) controls.autoRotate = true; fly = null; }
  }
  controls.update();
  updateLabels();
  composer.render(dt);
  if (!STILL) requestAnimationFrame(frame);
}
$('loading').classList.add('done'); if (STILL) $('loading').style.display = 'none';
if (STILL) {
  // deterministic frame for screenshots: ?still&sel=<block> | &gx=<zone id> | &cam=x,y,z,tx,ty,tz
  clock.elapsedTime = 3.0;
  const s = params.get('sel'); if (s) { const it = items.find((i) => i.block === +s); if (it) select(it); }
  const gz = params.get('gx'); if (gz) { const gx = galaxies.find((g) => g.zone.id === gz); if (gx) focusGalaxy(gx); }
  if (fly) { camera.position.copy(fly.to.p); controls.target.copy(fly.to.t); fly = null; }
  const cp = params.get('cam'); if (cp) { const [x, y, z, tx, ty, tz] = cp.split(',').map(Number); camera.position.set(x, y, z); controls.target.set(tx, ty, tz); }
  controls.update(); frame(); window.__ready = true;
} else {
  if (!params.has('nointro') && !params.has('present')) {
    camera.position.set(260, 380, -520); controls.target.set(0, 0, 0); controls.autoRotate = false;
    fly = { from: { p: camera.position.clone(), t: controls.target.clone() }, to: { p: HOME.p.clone(), t: HOME.t.clone() }, s: performance.now() + 300, d: 5600, intro: true };
  }
  requestAnimationFrame(frame); window.__ready = true;
  // deep links from the front door: ?gx=<galaxy id>, ?sel=<block>, ?find=<search text>
  const dGx = galaxies.find((g) => g.zone.id === params.get('gx')), dSel = params.has('sel') && items.find((i) => i.block === +params.get('sel')), dFind = params.get('find');
  const deep = !!(dGx || dSel || dFind);
  if (deep) setTimeout(() => {
    if (dSel) select(dSel); else if (dGx) focusGalaxy(dGx);
    if (dFind) { search.value = dFind; search.dispatchEvent(new Event('input')); document.body.classList.add('browsing'); }
  }, params.has('nointro') ? 0 : 2400);
  // first visit: a short welcome that says what this is and how to get around
  const seenKey = 'pow-intro-' + (CUSTOM ? content.owner : 'nick');
  let seen = false; try { seen = !!localStorage.getItem(seenKey); } catch {}
  if (!seen && !deep && !params.has('nointro') && !params.has('present')) {
    if (CUSTOM) { $('i-owner').textContent = content.owner === 'My' ? 'my' : content.owner + "'s"; $('i-lede').textContent = (content.tagline ? content.tagline + '. ' : '') + 'Each galaxy is one kind of work, and each star is one piece, chained in time like blocks.'; }
    setTimeout(() => $('intro').classList.add('on'), 2600);
    $('i-go').onclick = () => { $('intro').classList.remove('on'); try { localStorage.setItem(seenKey, '1'); } catch {} };
  }
}

// ---------- presenter mode: a full-screen talk opener (?present, or the Present button) ----------
// Arrow keys, Page Up/Down (most clickers), space or a click step through: title, brain, each galaxy, the chain, a closing QR card.
// ?present&auto=12 advances on its own every 12 seconds and loops, for a booth or a lobby screen.
{
  const real = items.filter((i) => i.hash);
  const years = (list) => { const ys = list.map((i) => i.date.slice(0, 4)).sort(); return ys[0] === ys[ys.length - 1] ? ys[0] : `${ys[0]} to ${ys[ys.length - 1]}`; };
  const short = (t) => (t.length > 72 ? t.slice(0, 70).trim() + '…' : t);
  const first = real.map((i) => i.date).sort()[0].slice(0, 4);
  const who = CUSTOM ? content.owner : 'Nick Garvin';
  const shareUrl = (() => {
    if (!CUSTOM) return 'https://nicholaskgarvin.github.io/Web3Edu/';
    const u = new URL(location.href); u.searchParams.delete('present'); u.searchParams.delete('auto'); return u.href;
  })();
  const wide = HOME.p.clone().multiplyScalar(1.55);
  const stops = [
    { kick: 'Proof of Work', title: who, text: `${content.zones.reduce((a, z) => a + totalOf(z), 0)} pieces of work. ${galaxies.length} galaxies. ${first} to today.` + (CUSTOM ? '' : ' 11,000 followers on X. 13,000+ on LinkedIn.'), cam: () => [wide, HOME.t.clone()] },
    { kick: 'The centre', title: CUSTOM ? 'Where it all connects' : 'One thread through it all', text: 'Every galaxy is wired back to one mind. Each kind of work feeds the others.', cam: () => [new THREE.Vector3(0, 7, 50), new THREE.Vector3(0, 0, 0)] },
    ...galaxies.map((gx, i) => {
      const done = gx.items.filter((it) => it.hash);
      return { kick: `Galaxy ${i + 1} of ${galaxies.length}`, z: gx.zone.color, title: gx.zone.name, text: `${totalOf(gx.zone)} ${totalOf(gx.zone) === 1 ? 'piece' : 'pieces'} · ${years(done)}`,
        list: done.slice().sort((a, b) => b.block - a.block).slice(0, 3).map((it) => short(it.title)), cam: () => [viewFor(gx.center, gx.R * 2.3), gx.center.clone()] };
    }),
    { kick: 'The chain', title: 'Every piece is a block', text: `Chained in time order with SHA-256, the way a blockchain is: ${real.length} blocks since ${first}. That is the proof of work.`, chain: true, cam: () => [HOME.p.clone().multiplyScalar(1.2).setY(190), HOME.t.clone()] },
    { end: true, cam: () => [wide.clone().multiplyScalar(1.1), HOME.t.clone()] },
  ];
  let k = 0, auto = null, chainWas = false;
  const bar = $('p-bar'); bar.innerHTML = stops.map(() => '<i></i>').join('');
  const qrDone = { v: false };
  function drawQr() {
    if (qrDone.v || typeof qrcode === 'undefined') return;
    try { const q = qrcode(0, 'L'); q.addData(shareUrl); q.make(); $('p-qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: 'QR code for ' + shareUrl }) + '<div id="p-qr-cap">Scan to explore</div>'; qrDone.v = true; } catch (e) { $('p-qr').hidden = true; }
  }
  function endCard() {
    if (CUSTOM) {
      $('p-end-t').innerHTML = 'Explore <span></span> universe'; $('p-end-t').querySelector('span').textContent = who === 'My' ? 'my' : who + "'s";
      $('p-end-p').textContent = 'Scan the code to fly through every piece yourself, then make your own.';
      $('p-end-links').innerHTML = '';
    } else {
      $('p-end-t').innerHTML = 'Explore it <span>yourself</span>';
      $('p-end-p').textContent = 'Scan the code to fly through every piece of work, or make a universe of your own.';
      $('p-end-links').innerHTML = '<div><b>Book</b> · Designing for AGENCY, on Amazon</div><div><b>Newsletter</b> · Web3Weekly, 88 issues · consciousconcepts.substack.com</div><div><b>X</b> · @NicholasKGarvin · 11,000 followers</div><div><b>LinkedIn</b> · in/nick-garvin · 13,000+ followers</div><div><b>Web</b> · nicholaskgarvin.github.io/Web3Edu</div>';
    }
  }
  function show(i) {
    k = (i + stops.length) % stops.length; const st = stops[k];
    bar.querySelectorAll('i').forEach((el, j) => { el.className = j < k ? 'done' : j === k ? 'now' : ''; });
    const cap = $('p-cap'); cap.classList.remove('on');
    $('p-end').classList.toggle('on', !!st.end);
    chain.visible = !!st.chain;
    const [p, t] = st.cam(); flyTo(p, t, k === 0 ? 2600 : 2200, true);
    if (st.end) { drawQr(); return; }
    setTimeout(() => {
      if (stops[k] !== st) return;
      cap.style.setProperty('--z', st.z || 'var(--gold)');
      $('p-kick').textContent = st.kick; $('p-title').textContent = st.title; $('p-text').textContent = st.text;
      const ul = $('p-list'); ul.innerHTML = ''; (st.list || []).forEach((x) => { const li = document.createElement('li'); li.textContent = x; ul.append(li); });
      cap.classList.add('on');
    }, 650);
  }
  function enter(full) {
    if (presenting) return;
    stopTour(); select(null); focusGx = null; renderList();
    try { $('intro').classList.remove('on'); } catch {}
    presenting = true; chainWas = chain.visible; document.body.classList.add('presenting'); controls.enabled = false; endCard();
    if (full && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    frameOffset(); show(0);
    setTimeout(() => $('p-help').classList.add('gone'), 6000);
    const a = +params.get('auto'); if (a > 0) auto = setInterval(() => show(k + 1), a * 1000);
  }
  function exit() {
    if (!presenting) return;
    presenting = false; document.body.classList.remove('presenting'); controls.enabled = true; chain.visible = chainWas;
    $('p-cap').classList.remove('on'); $('p-end').classList.remove('on'); clearInterval(auto); auto = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    frameOffset(); goHome();
  }
  const NEXT = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'], BACK = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'];
  addEventListener('keydown', (e) => {
    if (!presenting) return;
    e.stopImmediatePropagation();
    if (NEXT.includes(e.key)) { e.preventDefault(); show(k + 1); }
    else if (BACK.includes(e.key)) { e.preventDefault(); show(k - 1); }
    else if (e.key === 'Home') show(0); else if (e.key === 'End') show(stops.length - 1);
    else if (e.key === 'f' || e.key === 'F') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
    else if (e.key === 'Escape') exit();
  }, true);
  const inEnd = (e) => e.target.closest && e.target.closest('#p-end .box');
  addEventListener('pointerdown', (e) => { if (presenting && !inEnd(e)) e.stopPropagation(); }, true);
  addEventListener('pointerup', (e) => { if (!presenting || inEnd(e)) return; e.stopPropagation(); show(e.clientX < innerWidth * 0.25 ? k - 1 : k + 1); }, true);
  addEventListener('wheel', (e) => { if (presenting) e.stopPropagation(); }, true);
  $('present').onclick = () => enter(true);
  if (params.has('present')) enter(false);
  window.__present = { enter, exit, show, stops: () => stops.length, at: () => k };
}
window.__galaxy = { items, galaxies, camera, controls, select, focusGalaxy };
