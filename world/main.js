// Nick's virtual brain: a walkable Three.js world built from world/content.json.
// No build step: world.html loads this as an ES module and Three.js comes from a CDN via the import map.
// Each zone in content.json becomes an area around the central logo, joined to it by a glowing
// "synapse"; each item becomes a clickable panel. Add ?q=low to the URL for the light version.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const params = new URLSearchParams(location.search);
const touch = matchMedia('(pointer: coarse)').matches;
const HIGH = params.get('q') ? params.get('q') !== 'low' : !touch;

const loadingEl = document.getElementById('loading');
const say = (t) => { if (loadingEl) loadingEl.textContent = t; };

say('Loading your work…');
const content = await (await fetch('world/content.json')).json();
const ZONES = content.zones.map((z) => ({ ...z, color: new THREE.Color(z.color).getHex() }));
// make sure canvas text uses the page font
await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
say('Building the world…');

// ---------------------------------------------------------------------------
// Renderer, scene, camera, post-processing
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, HIGH ? 1.75 : 1.25));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = HIGH;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const FOG = 0x060813;
scene.background = new THREE.Color(FOG);
scene.fog = new THREE.FogExp2(FOG, 0.0095);

// soft studio reflections on every glossy material
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 600);
const EYE = 1.7;

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: HIGH ? 4 : 0 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.5, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// lights: a cool moonlight with soft shadows, a dim sky fill, and a light per zone
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x0a0a12, 0.55));
const moon = new THREE.DirectionalLight(0xcfd9ff, 1.4);
moon.position.set(30, 50, 20);
moon.castShadow = HIGH;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 140 });
moon.shadow.bias = -0.0004;
moon.shadow.normalBias = 0.03;
scene.add(moon, moon.target);

// ---------------------------------------------------------------------------
// Sky: a gradient dome with stars
// ---------------------------------------------------------------------------
{
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x01020a) }, mid: { value: new THREE.Color(0x0b0f2a) }, glow: { value: new THREE.Color(0x2a1648) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 glow; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = mix(mid, top, smoothstep(0.0, 0.6, h));
          c += glow * pow(1.0 - abs(h), 6.0) * 0.8; gl_FragColor = vec4(c, 1.0); }`,
    })
  );
  scene.add(sky);
  const n = 2500, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, y = Math.abs(u) * 0.95 + 0.05;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(t) * r * 350, y * 350, Math.sin(t) * r * 350], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const colliders = [];  // oriented boxes the player can't walk into: {cx, cz, cos, sin, hw, hd}
const clickables = []; // meshes that open a panel when clicked
const spinners = [];   // meshes that slowly rotate
const globes = [];     // travel globes, slowly turning
const screens = [];    // slide screens, cycling
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const glowMat = (color, strength = 2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), toneMapped: false });

const glowSprite = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

function fitLines(g, text, maxW, maxLines, size, minSize) {
  for (let s = size; s >= minSize; s -= 2) {
    g.font = `700 ${s}px Satoshi, system-ui, sans-serif`;
    const rows = [];
    let row = '';
    for (const word of text.split(/\s+/)) {
      const test = row ? row + ' ' + word : word;
      if (g.measureText(test).width > maxW && row) { rows.push(row); row = word; } else row = test;
    }
    rows.push(row);
    if (rows.length <= maxLines || s - 2 < minSize) return { rows: rows.slice(0, maxLines), size: s };
  }
}

// Panel face: dark glass card with the title and a coloured sub-line.
function panelTexture(title, sub, accent) {
  const w = 448, h = 252, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#141826'); grd.addColorStop(1, '#0a0c14');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = accent; g.globalAlpha = 0.12; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  g.fillStyle = accent; g.fillRect(28, 30, 40, 5);
  g.textBaseline = 'top'; g.textAlign = 'left';
  const { rows, size } = fitLines(g, title, w - 56, 3, 40, 24);
  g.fillStyle = '#e9ecf5';
  rows.forEach((r, i) => g.fillText(r, 28, 52 + i * size * 1.15));
  g.font = '700 21px Satoshi, system-ui, sans-serif';
  g.fillStyle = accent;
  g.fillText(sub || '', 28, h - 46);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Neon sign: glowing text on a transparent background.
function signTexture(text, accent) {
  const w = 1024, h = 192, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const { size } = fitLines(g, text, w - 60, 1, 110, 40);
  g.font = `700 ${size}px Satoshi, system-ui, sans-serif`;
  g.shadowColor = accent; g.shadowBlur = 24;
  g.fillStyle = '#ffffff';
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Everything in a zone is built in that zone's local frame: origin at the zone centre,
// +z pointing back toward the hub (the entrance side). Colliders are kept local until placed.
class Area {
  constructor() { this.group = new THREE.Group(); this.local = []; scene.add(this.group); }
  place(x, z, rotY) {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = rotY;
    this.group.updateMatrixWorld(true);
    for (const c of this.local) {
      const p = new THREE.Vector3(c.x, 0, c.z).applyMatrix4(this.group.matrixWorld);
      const r = rotY + c.rot;
      colliders.push({ cx: p.x, cz: p.z, cos: Math.cos(r), sin: Math.sin(r), hw: c.w / 2, hd: c.d / 2 });
    }
  }
  add(obj) { this.group.add(obj); return obj; }
  collider(x, z, w, d, rot = 0) { this.local.push({ x, z, w, d, rot }); }
  box(w, h, d, x, y, z, mat, { collide = true, rot = 0, shadow = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rot;
    mesh.castShadow = mesh.receiveShadow = shadow && HIGH;
    this.add(mesh);
    if (collide) this.collider(x, z, w, d, rot);
    return mesh;
  }
  floor(geo, color) {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, envMapIntensity: 0.2 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.03;
    m.receiveShadow = HIGH;
    return this.add(m);
  }
  sign(text, color, x, y, z, rot = 0, width = 7) {
    const mat = new THREE.MeshBasicMaterial({ map: signTexture(text, hex(color)), transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) });
    const geo = new THREE.PlaneGeometry(width, width * 0.1875);
    const g = new THREE.Group();
    const back = new THREE.Mesh(geo, mat);
    back.rotation.y = Math.PI; // second face so the text reads correctly from behind too
    g.add(new THREE.Mesh(geo, mat), back);
    g.position.set(x, y, z);
    g.rotation.y = rot;
    return this.add(g);
  }
  light(color, x, y, z, intensity = 30, dist = 26) {
    const l = new THREE.PointLight(color, intensity, dist, 1.6);
    l.position.set(x, y, z);
    return this.add(l);
  }
  // A clickable glass panel with a glowing frame, facing local direction `rot`.
  panel(zone, item, x, y, z, rot, w = 2.4, h = 1.35) {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.06), glowMat(zone.color, 1.6));
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, h + 0.04, 0.08), new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 0.3, metalness: 0.7 }));
    back.position.z = 0.012;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: panelTexture(item.title, item.sub, hex(zone.color)), color: 0xdddddd }));
    face.position.z = 0.06;
    g.add(frame, back, face);
    g.position.set(x, y, z);
    g.rotation.y = rot;
    this.add(g);
    face.userData = frame.userData = { zone, item };
    clickables.push(face, frame);
    return g;
  }
}

const wallMat = new THREE.MeshStandardMaterial({ color: 0x10131c, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.5 });
const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1a1d27, roughness: 0.3, metalness: 0.8 });

// Lay out n items on a wall of `cols` columns and `rows` rows, centred on 0.
const PW = 2.4, PH = 1.35, GAPX = 2.75, ROWY = [1.35, 3.0, 4.65];
function wallSlots(n, cols) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    out.push({ u: (c - (Math.min(cols, n - r * cols) - 1) / 2) * GAPX, y: ROWY[r] });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Zone styles. Each lays out any number of items; the area grows to fit.
// Each returns the zone's radius (used for spacing and the zone label).
// ---------------------------------------------------------------------------
const STYLES = {
  // Open-air hall: three tall walls of panels with glowing trim.
  hall(a, zone) {
    const n = zone.items.length, col = zone.color, T = 0.4;
    const rows = n <= 6 ? 1 : n <= 18 ? 2 : 3;
    const H = ROWY[rows - 1] + 1.6;
    const cols = Math.max(2, Math.ceil(n / (3 * rows)));
    const W = Math.max(12, cols * GAPX + 2), D = Math.max(10, cols * GAPX + 3);
    a.floor(new THREE.PlaneGeometry(W, D), new THREE.Color(col).multiplyScalar(0.07).getHex());
    a.box(W, H, T, 0, H / 2, -D / 2, wallMat);
    a.box(T, H, D, -W / 2, H / 2, 0, wallMat);
    a.box(T, H, D, W / 2, H / 2, 0, wallMat);
    // glowing trim along the tops and bases of the walls
    const trim = glowMat(col, 2.2);
    for (const y of [0.05, H]) {
      a.box(W, 0.06, T + 0.04, 0, y, -D / 2, trim, { collide: false, shadow: false });
      a.box(T + 0.04, 0.06, D, -W / 2, y, 0, trim, { collide: false, shadow: false });
      a.box(T + 0.04, 0.06, D, W / 2, y, 0, trim, { collide: false, shadow: false });
    }
    a.box(0.5, H + 1, 0.5, -W / 2, (H + 1) / 2, D / 2, darkMetal);
    a.box(0.5, H + 1, 0.5, W / 2, (H + 1) / 2, D / 2, darkMetal);
    a.box(0.08, H + 1, 0.52, -W / 2, (H + 1) / 2, D / 2, trim, { collide: false, shadow: false });
    a.box(0.08, H + 1, 0.52, W / 2, (H + 1) / 2, D / 2, trim, { collide: false, shadow: false });
    a.sign(zone.name, col, 0, H + 1.4, D / 2, 0, Math.min(W, 10));
    a.light(col, 0, H, 0, 35, Math.max(W, D) + 8);
    const per = cols * rows, items = zone.items;
    const back = items.slice(0, per), left = items.slice(per, per * 2), right = items.slice(per * 2);
    const z0 = -D / 2 + T / 2 + 0.05, x0 = W / 2 - T / 2 - 0.05;
    wallSlots(back.length, cols).forEach((s, i) => a.panel(zone, back[i], s.u, s.y, z0, 0));
    wallSlots(left.length, cols).forEach((s, i) => a.panel(zone, left[i], -x0, s.y, s.u - 0.5, Math.PI / 2));
    wallSlots(right.length, cols).forEach((s, i) => a.panel(zone, right[i], x0, s.y, s.u - 0.5, -Math.PI / 2));
    return Math.hypot(W, D) / 2 + 1;
  },

  // Gallery: panels on stands in arcs, a glowing shape floating above each.
  gallery(a, zone) {
    const n = zone.items.length, col = zone.color;
    const shapes = [
      () => new THREE.IcosahedronGeometry(0.42, 0),
      () => new THREE.OctahedronGeometry(0.45),
      () => new THREE.TorusGeometry(0.34, 0.11, 12, 32),
      () => new THREE.TorusKnotGeometry(0.26, 0.09, 64, 8),
      () => new THREE.DodecahedronGeometry(0.4),
    ];
    const shapeMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.8, roughness: 0.2, metalness: 0.4 });
    // arcs of increasing radius, each spanning ~200 degrees on the far side
    const arcs = [];
    let left = n, r = 7;
    while (left > 0) {
      const cap = Math.max(3, Math.floor((Math.PI * 1.1 * r) / 2.9));
      const k = Math.min(cap, left);
      arcs.push({ r, k });
      left -= k; r += 3.6;
    }
    const outer = arcs[arcs.length - 1].r;
    a.floor(new THREE.CircleGeometry(outer + 3, 64), new THREE.Color(col).multiplyScalar(0.06).getHex());
    const rim = new THREE.Mesh(new THREE.RingGeometry(outer + 2.9, outer + 3.05, 96), glowMat(col, 2));
    rim.rotation.x = -Math.PI / 2; rim.position.y = 0.04;
    a.add(rim);
    a.sign(zone.name, col, 0, 4.6, outer + 2.5, 0, 9);
    a.light(col, 0, 7, 0, 35, outer * 2 + 8);
    let idx = 0;
    arcs.forEach(({ r, k }, ai) => {
      const step = Math.min(Math.PI / 4, (Math.PI * 1.1) / Math.max(k - 1, 1));
      for (let i = 0; i < k; i++, idx++) {
        const it = zone.items[idx];
        const ang = Math.PI + (i - (k - 1) / 2) * step + (ai % 2 ? step / 2 : 0) * 0; // far side (local -z)
        const x = Math.sin(ang) * r, z = Math.cos(ang) * r;
        const face = Math.atan2(-x, -z); // face the centre
        a.panel(zone, it, x, 1.75, z, face, 2.3, 1.3);
        a.box(0.12, 1.1, 0.12, x, 0.55, z, darkMetal, { collide: false });
        a.collider(x, z, 1.4, 1.4);
        if (zone.noShapes) continue;
        const s = new THREE.Mesh(shapes[idx % shapes.length](), shapeMat);
        s.position.set(x, 3.1, z);
        s.castShadow = HIGH;
        s.userData = { zone, item: it };
        clickables.push(s); spinners.push(s);
        a.add(s);
      }
    });
    return outer + 3;
  },

  // Globe: a glowing wireframe Earth with a pin for every item that has lat/lon,
  // and the items' panels on stands in an arc behind it.
  globe(a, zone) {
    const col = zone.color;
    const r = STYLES.gallery(a, { ...zone, items: zone.items, noShapes: true });
    const G = new THREE.Group();
    G.position.y = 3.4;
    a.add(G);
    const R = 2.4;
    G.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.985, 48, 32), new THREE.MeshStandardMaterial({ color: 0x050811, roughness: 0.6, metalness: 0.3, transparent: true, opacity: 0.85 })));
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(R, 24, 16)), new THREE.LineBasicMaterial({ color: new THREE.Color(col).multiplyScalar(0.9), transparent: true, opacity: 0.45 }));
    G.add(wire);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite, color: new THREE.Color(col).multiplyScalar(0.6), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    halo.scale.setScalar(R * 3.4);
    G.add(halo);
    const pinMat = glowMat(0xffffff, 2.5);
    for (const it of zone.items) {
      if (typeof it.lat !== 'number' || typeof it.lon !== 'number') continue;
      const phi = (90 - it.lat) * Math.PI / 180, th = (it.lon + 180) * Math.PI / 180;
      const v = new THREE.Vector3(-Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), pinMat);
      pin.position.copy(v).multiplyScalar(R * 1.01);
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.35, 6), glowMat(col, 2));
      stalk.position.copy(v).multiplyScalar(R + 0.17);
      stalk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      pin.position.copy(v).multiplyScalar(R + 0.36);
      pin.userData = { zone, item: it };
      clickables.push(pin);
      G.add(stalk, pin);
    }
    a.collider(0, 0, 3, 3);
    const base = a.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 0.5, 48), darkMetal));
    base.position.y = 0.25;
    globes.push(G);
    return r;
  },

  // Plaza: a glowing fountain, benches, and a big board of panels at the back.
  plaza(a, zone) {
    const n = zone.items.length, col = zone.color;
    const rows = n <= 8 ? 2 : 3;
    const cols = Math.max(2, Math.ceil(n / rows)), bw = cols * GAPX + 1.2;
    const r = Math.max(10, bw / 2 + 2);
    a.floor(new THREE.CircleGeometry(r + 1, 64), new THREE.Color(col).multiplyScalar(0.06).getHex());
    const rim = new THREE.Mesh(new THREE.RingGeometry(r + 0.9, r + 1.05, 96), glowMat(col, 2));
    rim.rotation.x = -Math.PI / 2; rim.position.y = 0.04;
    a.add(rim);
    a.sign(zone.name, col, 0, 4.6, r + 0.5, 0, 9);
    a.light(col, 0, 7, 0, 35, r * 2 + 8);
    const basin = a.add(new THREE.Mesh(new THREE.CylinderGeometry(2, 2.2, 0.7, 48), darkMetal));
    basin.position.y = 0.35; basin.castShadow = basin.receiveShadow = HIGH;
    const water = a.add(new THREE.Mesh(new THREE.CircleGeometry(1.85, 48), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.2, roughness: 0.05, metalness: 0.2 })));
    water.rotation.x = -Math.PI / 2; water.position.y = 0.66;
    const beam = a.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, 6, 16, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })));
    beam.position.y = 3.6;
    a.collider(0, 0, 4.4, 4.4);
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2 + Math.PI / 6;
      a.box(2.4, 0.45, 0.7, Math.cos(t) * 5.5, 0.22, Math.sin(t) * 5.5, darkMetal, { collide: false, rot: -t + Math.PI / 2 });
    }
    const bz = -r + 1, H = ROWY[rows - 1] + 1.3;
    a.box(bw, H, 0.4, 0, H / 2, bz, wallMat);
    a.box(bw, 0.06, 0.44, 0, H, bz, glowMat(col, 2.2), { collide: false, shadow: false });
    wallSlots(n, cols).forEach((s, i) => a.panel(zone, zone.items[i], s.u, s.y, bz + 0.25, 0));
    const talk = zone.items.find((it) => it.slides && it.slides.length);
    if (talk) slideScreen(talk, zone, a, 0, bz - 0.5, 0, H + 0.4, talk.title);
    return r + 1;
  },
};

// ---------------------------------------------------------------------------
// Build the zones, then lay them out in a ring that fits their sizes
// ---------------------------------------------------------------------------
const areas = ZONES.map((zone) => {
  const a = new Area();
  zone.radius = (STYLES[zone.style] || STYLES.gallery)(a, zone);
  return a;
});
const N = ZONES.length;
const HUB_R = 12;
let RING = 0;
ZONES.forEach((z, i) => {
  const next = ZONES[(i + 1) % N];
  RING = Math.max(RING, HUB_R + z.radius + 6);
  if (N > 1) RING = Math.max(RING, (z.radius + next.radius + 5) / (2 * Math.sin(Math.PI / N)));
});
const CHAIN_R = RING + Math.max(...ZONES.map((z) => z.radius)) + 7; // the Proof of Work chain circles everything
const WORLD_R = CHAIN_R + 9;
scene.fog.density = 2.2 / WORLD_R;

// ground: dark glossy floor with a faint glowing grid
{
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#3a4a7a'; g.lineWidth = 2; g.strokeRect(0, 0, 256, 256);
  g.fillStyle = '#6f86c8'; g.fillRect(0, 0, 6, 6);
  const grid = new THREE.CanvasTexture(c);
  grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
  grid.repeat.set(WORLD_R / 2, WORLD_R / 2);
  grid.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(WORLD_R + 60, 128), new THREE.MeshStandardMaterial({
    color: 0x07080d, roughness: 0.4, metalness: 0.6, envMapIntensity: 0.2, emissive: 0xffffff, emissiveMap: grid, emissiveIntensity: 0.3,
  }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = HIGH;
  scene.add(ground);
}

// hub: mirror floor, plinth, glowing rings, the logo and an orbiting particle cloud
const hubFloor = HIGH
  ? new Reflector(new THREE.CircleGeometry(HUB_R - 1, 96), { textureWidth: 1024, textureHeight: 1024, color: 0x6a7090, clipBias: 0.003 })
  : new THREE.Mesh(new THREE.CircleGeometry(HUB_R - 1, 96), new THREE.MeshStandardMaterial({ color: 0x0c0e16, roughness: 0.1, metalness: 0.9 }));
hubFloor.rotation.x = -Math.PI / 2;
hubFloor.position.y = 0.02;
scene.add(hubFloor);
for (const [r, s] of [[HUB_R - 1, 1.6], [HUB_R - 1.6, 0.6]]) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.06, r + 0.06, 128), glowMat(0x9fb4ff, s));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.035;
  scene.add(m);
}
const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.5, 0.7, 64), darkMetal);
plinth.position.y = 0.35;
plinth.castShadow = plinth.receiveShadow = HIGH;
scene.add(plinth);
colliders.push({ cx: 0, cz: 0, cos: 1, sin: 0, hw: 3.3, hd: 3.3 });
const plinthRing = new THREE.Mesh(new THREE.TorusGeometry(3.05, 0.05, 12, 128), glowMat(0xffffff, 1.5));
plinthRing.rotation.x = Math.PI / 2; plinthRing.position.y = 0.72;
scene.add(plinthRing);

const logo = new THREE.Group();
logo.position.y = 4;
scene.add(logo);
const gyro = [];
for (const [r, tilt] of [[3.6, 0.35], [4.1, -0.5]]) {
  const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 8, 160), glowMat(0xaec2ff, 1.3));
  t.rotation.set(Math.PI / 2 + tilt, 0, 0);
  logo.add(t); gyro.push(t);
}
const hubLight = new THREE.PointLight(0xc9d4ff, 35, 26, 1.6);
hubLight.position.set(0, 5, 0);
scene.add(hubLight);

// orbiting "thought" particles around the logo
const cloud = (() => {
  const n = HIGH ? 600 : 300, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 3.5, y = (Math.random() - 0.5) * 3;
    pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ map: glowSprite, color: new THREE.Color(0.35, 0.45, 0.9), size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  p.position.y = 4;
  scene.add(p);
  return p;
})();

const logoReady = new Promise((resolve) => {
  new THREE.TextureLoader().load('assets/logo-mark.png', (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const aspect = tex.image.width / tex.image.height;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1.15, 1.2, 1.3), side: THREE.FrontSide });
    const geo = new THREE.PlaneGeometry(2.6 * aspect, 2.6);
    const back = new THREE.Mesh(geo, mat);
    back.rotation.y = Math.PI; // second face so the logo reads correctly from behind
    logo.add(new THREE.Mesh(geo, mat), back);
    resolve();
  }, undefined, resolve);
});

// drifting dust motes across the whole world
const dust = (() => {
  const n = HIGH ? 1800 : 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * WORLD_R;
    pos.set([Math.cos(a) * r, Math.random() * 12, Math.sin(a) * r], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ map: glowSprite, color: 0x8899cc, size: 0.12, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(p);
  return p;
})();

// place each zone, and join it to the hub with a glowing path and an overhead synapse
const pulses = [];
ZONES.forEach((zone, i) => {
  const ang = (i / N) * Math.PI * 2;
  const dx = Math.sin(ang), dz = -Math.cos(ang);
  const rotY = Math.atan2(-dx, -dz); // local +z faces the hub
  zone.center = new THREE.Vector3(dx * RING, 0, dz * RING);
  areas[i].place(zone.center.x, zone.center.z, rotY);

  // ground path with glowing edges
  const start = HUB_R - 1, end = RING - zone.radius + 0.5, len = end - start, mid = (start + end) / 2;
  const path = new THREE.Mesh(new THREE.PlaneGeometry(3.2, len), new THREE.MeshStandardMaterial({ color: 0x0d0f17, roughness: 0.2, metalness: 0.8 }));
  path.rotation.set(-Math.PI / 2, 0, rotY);
  path.position.set(dx * mid, 0.025, dz * mid);
  path.receiveShadow = HIGH;
  scene.add(path);
  for (const side of [-1.6, 1.6]) {
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.07, len), glowMat(zone.color, 2.2));
    edge.rotation.set(-Math.PI / 2, 0, rotY);
    edge.position.set(dx * mid + Math.cos(ang) * side, 0.03, dz * mid + Math.sin(ang) * side);
    scene.add(edge);
  }

  // synapse: an arc from the logo to the zone, with pulses of light running along it
  const from = new THREE.Vector3(dx * 1.2, 4.2, dz * 1.2);
  const to = new THREE.Vector3(dx * (end + 1), 6.5, dz * (end + 1));
  const ctrl = new THREE.Vector3(dx * (start + len * 0.4), 13, dz * (start + len * 0.4));
  const curve = new THREE.QuadraticBezierCurve3(from, ctrl, to);
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.025, 6, false), glowMat(zone.color, 1.4)));
  const pm = new THREE.SpriteMaterial({ map: glowSprite, color: new THREE.Color(zone.color).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  for (let k = 0; k < 3; k++) {
    const s = new THREE.Sprite(pm);
    s.scale.setScalar(0.9);
    scene.add(s);
    pulses.push({ s, curve, t: k / 3, speed: 0.12 + (i % 3) * 0.02 });
  }

  // neon signpost at the hub
  const post = new Area();
  post.sign(zone.name, zone.color, 0, 2.7, 0, 0, 4.6);
  post.place(dx * (HUB_R - 2.5), dz * (HUB_R - 2.5), rotY);
});

// ---------------------------------------------------------------------------
// Portal: the origin story (Nick's first metaverse world), behind the spawn point
// ---------------------------------------------------------------------------
// A big screen on posts that cycles through a talk's slides. Built inside area `a` in its
// local frame at (x, z), facing local direction `rot`; `lift` is the height of the screen's bottom.
function slideScreen(P, zone, a, x, z, rot, lift = 5.4, label = 'Slides · click to browse') {
  const W = 6.4, H = 3.6, cy = lift + H / 2;
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xcccccc });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  face.position.set(0, cy, 0.08);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, H + 0.2, 0.1), glowMat(zone.color, 1.4));
  frame.position.set(0, cy, 0);
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, H + 0.3, 0.1), darkMetal);
  back.position.set(0, cy, -0.07);
  g.add(face, frame, back);
  for (const px of [-W / 3, W / 3]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, lift, 0.25), darkMetal);
    post.position.set(px, lift / 2, -0.07);
    post.castShadow = HIGH;
    g.add(post);
  }
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  a.add(g);
  a.sign(label, zone.color, x, cy + H / 2 + 0.55, z, rot, 4.4);
  a.collider(x, z, W * 0.8, 0.6, rot);
  const loader = new THREE.TextureLoader();
  const sc = { P, i: 0, next: 0, show(i) {
    sc.i = (i + P.slides.length) % P.slides.length;
    loader.load(P.slides[sc.i], (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      if (mat.map) mat.map.dispose();
      mat.map = tex; mat.needsUpdate = true;
    });
  } };
  face.userData = frame.userData = { zone, item: P, screen: sc };
  clickables.push(face, frame);
  screens.push(sc);
  sc.show(0);
}

const portalMats = [];
{
  const P = (content.portals || []).find((p) => p.slides && p.slides.length);
  if (P) {
    const a = new Area();
    slideScreen(P, { name: P.title, color: new THREE.Color(P.color).getHex() }, a, 0, 0, Math.PI, 5.4, 'Workshop slides · click to browse');
    a.place(0, HUB_R + 7, 0);
  }
}
(content.portals || []).forEach((P, pi, all) => {
  const col = new THREE.Color(P.color || '#8f7bff').getHex();
  const zone = { name: 'Origin', color: col };
  const a = new Area();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.09, 16, 128), glowMat(col, 1.5));
  ring.position.y = 2.2;
  const portalMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { t: { value: 0 }, c: { value: new THREE.Color(col) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float t; uniform vec3 c; varying vec2 vUv;
      void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
        float swirl = sin(a * 5.0 + r * 12.0 - t * 2.5) * 0.5 + 0.5;
        float glow = smoothstep(1.0, 0.0, r);
        vec3 col = mix(c * 0.35, vec3(0.55, 0.65, 1.0), swirl * 0.45) * (0.35 + 0.5 * glow);
        gl_FragColor = vec4(col * 0.8, smoothstep(1.0, 0.9, r) * (0.55 + 0.35 * swirl)); }`,
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.65, 64), portalMat);
  disc.position.y = 2.2;
  disc.userData = ring.userData = { zone, item: P };
  clickables.push(disc, ring);
  a.add(ring); a.add(disc);
  a.box(1.6, 0.4, 0.8, 0, 0.2, 0, darkMetal);
  a.sign(P.title, col, 0, 4.4, 0, 0, 4.2);
  a.light(col, 0, 2.2, 1.5, 6, 8);
  portalMats.push(portalMat);

  a.place(((all.length - 1) / 2 - pi) * 5, HUB_R + 3, 0); // first portal on the left as you face them
});

// ---------------------------------------------------------------------------
// Proof of Work: every dated item as a block on a chain that circles the world,
// oldest (the genesis block) at north, running clockwise to today.
// ---------------------------------------------------------------------------
const blocks = [];
{
  const all = [];
  for (const zone of ZONES) for (const item of zone.items) if (typeof item.block === 'number') all.push({ zone, item });
  all.sort((a, b) => a.item.block - b.item.block);
  const n = all.length, SPAN = Math.PI * 2 * 0.95; // leave a gap for the block being mined
  const pos = (k) => { const a = (k / n) * SPAN; return new THREE.Vector3(Math.sin(a) * CHAIN_R, 1.25, -Math.cos(a) * CHAIN_R); };
  const geo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
  const edges = new THREE.EdgesGeometry(geo);
  const mats = new Map(), cores = new Map();
  const coreGeo = new THREE.OctahedronGeometry(0.2);
  const coreMat = (col) => { if (!cores.has(col)) cores.set(col, glowMat(col, 1.8)); return cores.get(col); };
  const blockMat = (col) => {
    if (!mats.has(col)) mats.set(col, new THREE.MeshStandardMaterial({ color: 0x0c0f18, emissive: col, emissiveIntensity: 0.05, roughness: 0.1, metalness: 0.5, transparent: true, opacity: 0.55 }));
    return mats.get(col);
  };
  const linkPts = [];
  let lastYear = '';
  all.forEach(({ zone, item }, k) => {
    const p = pos(k);
    const m = new THREE.Mesh(geo, blockMat(zone.color));
    m.position.copy(p);
    m.rotation.y = -(k / n) * SPAN;
    m.castShadow = HIGH;
    const e = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: new THREE.Color(zone.color).multiplyScalar(2.2), toneMapped: false }));
    const core = new THREE.Mesh(coreGeo, coreMat(zone.color));
    m.add(e, core);
    m.userData = { zone, item };
    scene.add(m);
    clickables.push(m);
    blocks.push(m);
    colliders.push({ cx: p.x, cz: p.z, cos: 1, sin: 0, hw: 0.55, hd: 0.55 });
    if (k > 0) linkPts.push(pos(k - 1), p);
    // a neon year marker where each new year starts
    const year = item.date.slice(0, 4);
    if (year !== lastYear) {
      lastYear = year;
      const a = (k / n) * SPAN, out = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a));
      const mk = new Area();
      mk.box(0.35, 4.2, 0.35, 0, 2.1, 0, darkMetal);
      mk.box(0.4, 0.06, 0.4, 0, 4.2, 0, glowMat(0xffffff, 2), { collide: false, shadow: false });
      mk.sign(k === 0 ? `${year} · Genesis` : year, 0xffd27a, 0, 4.9, 0, 0, k === 0 ? 4.6 : 2.6);
      const mp = out.clone().multiplyScalar(CHAIN_R + 1.6);
      mk.place(mp.x, mp.z, Math.atan2(-out.x, -out.z));
    }
  });
  const lg = new THREE.BufferGeometry().setFromPoints(linkPts);
  scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(1.6), toneMapped: false })));
  // walkway ring under the chain
  for (const r of [CHAIN_R - 1.6, CHAIN_R + 1.6]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.04, r + 0.04, 256), glowMat(0xffd27a, 1.4));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
    scene.add(ring);
  }
  // the next block, still being mined
  const next = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(1.5), wireframe: true, toneMapped: false }));
  next.position.copy(pos(n + 2));
  scene.add(next);
  spinners.push(next);
  next.userData = { zone: { name: 'Proof of Work', color: 0xffd27a }, item: { title: `Block #${n}: being mined`, sub: 'What comes next', body: `${n} blocks so far, from ${all[0].item.date} to ${all[n - 1].item.date}.` } };
  clickables.push(next);
}

// ---------------------------------------------------------------------------
// City skyline: lit towers beyond the edge of the world, so it feels like a place
// ---------------------------------------------------------------------------
{
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 128; y += 8) for (let x = 4; x < 64; x += 8) {
    if (Math.random() < 0.38) {
      g.fillStyle = ['#ffd9a0', '#9fd0ff', '#ffffff', '#ffb36b'][Math.floor(Math.random() * 4)];
      g.globalAlpha = 0.4 + Math.random() * 0.6;
      g.fillRect(x, y, 4, 5);
    }
  }
  g.globalAlpha = 1;
  const win = new THREE.CanvasTexture(c);
  win.colorSpace = THREE.SRGBColorSpace;
  win.wrapS = win.wrapT = THREE.RepeatWrapping;
  win.repeat.set(2, 3);
  const mat = new THREE.MeshStandardMaterial({ color: 0x0a0c14, roughness: 0.4, metalness: 0.6, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.9 });
  const n = HIGH ? 260 : 140;
  const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = WORLD_R + 18 + Math.random() * 70;
    const h = 12 + Math.pow(Math.random(), 2) * 90, w = 6 + Math.random() * 12;
    p.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI);
    sc.set(w, h, w * (0.6 + Math.random() * 0.8));
    towers.setMatrixAt(i, m4.compose(p, q, sc));
  }
  scene.add(towers);
  // red aircraft lights on the tallest towers
  const beacons = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: new THREE.Color(3, 0.4, 0.4), size: 3, sizeAttenuation: false, toneMapped: false }));
  const bp = [];
  for (let i = 0; i < n; i++) { towers.getMatrixAt(i, m4); m4.decompose(p, q, sc); if (sc.y > 60) bp.push(p.x, sc.y + 0.5, p.z); }
  beacons.geometry.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  scene.add(beacons);
}

// ---------------------------------------------------------------------------
// The player: a third-person avatar with walk, sprint, jump and a hoverboard
// ---------------------------------------------------------------------------
const ACCENT = 0x7fd4ff;
const avatar = (() => {
  const root = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color: 0x1b2030, roughness: 0.35, metalness: 0.6 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9dde8, roughness: 0.3, metalness: 0.2 });
  const glow = glowMat(ACCENT, 2.2);
  const part = (geo, mat, x, y, z, parent = root) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = HIGH; parent.add(m); return m; };
  const body = new THREE.Group(); root.add(body);
  part(new THREE.CapsuleGeometry(0.26, 0.5, 6, 12), suit, 0, 1.15, 0, body);
  part(new THREE.BoxGeometry(0.36, 0.05, 0.3), glow, 0, 1.0, 0, body);          // belt light
  const head = part(new THREE.SphereGeometry(0.2, 20, 14), skin, 0, 1.72, 0, body);
  part(new THREE.BoxGeometry(0.3, 0.08, 0.12), glow, 0, 1.74, -0.15, body);     // visor
  const limb = (x, y, len, w, mat) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); body.add(pivot);
    part(new THREE.CapsuleGeometry(w, len, 4, 8), mat, 0, -len / 2 - w, 0, pivot);
    return pivot;
  };
  const armL = limb(-0.36, 1.45, 0.42, 0.08, suit), armR = limb(0.36, 1.45, 0.42, 0.08, suit);
  const legL = limb(-0.14, 0.82, 0.5, 0.1, suit), legR = limb(0.14, 0.82, 0.5, 0.1, suit);
  part(new THREE.SphereGeometry(0.05, 8, 6), glow, -0.36, 0.9, 0, body);
  part(new THREE.SphereGeometry(0.05, 8, 6), glow, 0.36, 0.9, 0, body);
  // hoverboard
  const board = new THREE.Group();
  const deck = part(new THREE.BoxGeometry(0.55, 0.07, 1.5), new THREE.MeshStandardMaterial({ color: 0x10131c, roughness: 0.2, metalness: 0.8 }), 0, 0, 0, board);
  part(new THREE.BoxGeometry(0.5, 0.02, 1.4), glowMat(0xff5fcf, 2.5), 0, -0.05, 0, board);
  const thrust = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite, color: new THREE.Color(2.5, 0.6, 2), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  thrust.scale.set(1.6, 0.6, 1); thrust.position.y = -0.12; board.add(thrust);
  board.position.y = 0.25; board.visible = false;
  root.add(board);
  scene.add(root);
  return { root, body, head, armL, armR, legL, legR, board, deck };
})();

const player = {
  pos: new THREE.Vector3(0, 0, 8), vel: new THREE.Vector3(), vy: 0, ground: true,
  heading: Math.PI, camYaw: 0, camPitch: 0.28, camDist: 6.5, riding: false, r: 0.45, phase: 0,
};
const keys = new Set();
const modal = document.getElementById('modal');
const canvas = renderer.domElement;

const promptEl = document.getElementById('prompt');
const toastEl = document.getElementById('toast');
let toastTimer = 0;
function toast(t) { toastEl.textContent = t; toastEl.style.opacity = 1; clearTimeout(toastTimer); toastTimer = setTimeout(() => (toastEl.style.opacity = 0), 1800); }

function toggleBoard() {
  player.riding = !player.riding;
  avatar.board.visible = player.riding;
  toast(player.riding ? 'Hoverboard on · F to step off' : 'Walking');
}
function jump() { if (player.ground) { player.vy = player.riding ? 9 : 7.5; player.ground = false; } }

// fast travel: 1-9 jumps to a zone's entrance, 0 back to the logo
function travel(i) {
  let target, look;
  if (i === 0) { target = new THREE.Vector3(0, 0, 8); look = new THREE.Vector3(); }
  else {
    const z = ZONES[i - 1]; if (!z) return;
    const dir = z.center.clone().normalize();
    target = z.center.clone().addScaledVector(dir, -(z.radius + 2)); look = z.center;
  }
  player.pos.copy(target); player.vel.set(0, 0, 0);
  player.camYaw = Math.atan2(-(look.x - target.x), -(look.z - target.z));
  player.heading = player.camYaw;
  camera.position.set(target.x, 3, target.z + 6);
  toast(i === 0 ? 'Web3Edu' : ZONES[i - 1].name);
}

addEventListener('keydown', (e) => {
  if (modal.classList.contains('open')) {
    if (e.key === 'Escape' || e.key.toLowerCase() === 'e') closeModal();
    if (modalSlides && e.key === 'ArrowRight') showSlide(modalSlides.i + 1);
    if (modalSlides && e.key === 'ArrowLeft') showSlide(modalSlides.i - 1);
    return;
  }
  const k = e.key.toLowerCase();
  if (k === ' ') { jump(); e.preventDefault(); }
  if (k === 'f' && !e.repeat) toggleBoard();
  if (k === 'e' && !e.repeat && nearest) openModal(nearest.userData);
  if (/^[0-9]$/.test(k)) travel(Number(k));
  if (k === 'tab') e.preventDefault();
  keys.add(k);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

// mouse: click to grab the mouse (pointer lock) and steer the camera; wheel zooms
const locked = () => document.pointerLockElement === canvas;
canvas.addEventListener('mousemove', (e) => {
  if (!locked()) return;
  player.camYaw -= e.movementX * 0.0025;
  player.camPitch = Math.max(-0.35, Math.min(1.2, player.camPitch + e.movementY * 0.0022));
});
canvas.addEventListener('wheel', (e) => { player.camDist = Math.max(2.5, Math.min(14, player.camDist + e.deltaY * 0.005)); }, { passive: true });
document.addEventListener('pointerlockchange', () => document.body.classList.toggle('locked', locked()));

// pointer: unlocked mouse and touch drag to orbit; a tap/click opens what's under it
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.45) return; // left side is the joystick
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId };
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId || locked()) return;
  const k = e.pointerType === 'touch' ? 0.007 : 0.005;
  player.camYaw -= (e.clientX - drag.x) * k;
  player.camPitch = Math.max(-0.35, Math.min(1.2, player.camPitch + (e.clientY - drag.y) * k));
  drag.x = e.clientX; drag.y = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
  drag = null;
  if (moved > 6) return;
  if (locked()) { const hit = pick(innerWidth / 2, innerHeight / 2); if (hit) { document.exitPointerLock(); openModal(hit.userData); } return; }
  const hit = pick(e.clientX, e.clientY);
  if (hit) openModal(hit.userData);
  else if (e.pointerType === 'mouse') canvas.requestPointerLock?.()?.catch?.(() => {});
});

const ray = new THREE.Raycaster();
ray.far = 30;
const ndc = new THREE.Vector2();
function pick(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(clickables, false)[0];
  return hit ? hit.object : null;
}

// touch: virtual joystick on the left, buttons on the right
const stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 };
const stickEl = document.getElementById('stick'), knobEl = document.getElementById('knob');
canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) if (t.clientX < innerWidth * 0.45 && stick.id === null) {
    stick.id = t.identifier; stick.x = t.clientX; stick.y = t.clientY; stick.dx = stick.dy = 0;
    stickEl.style.display = 'block'; stickEl.style.left = t.clientX - 60 + 'px'; stickEl.style.top = t.clientY - 60 + 'px';
    knobEl.style.transform = 'translate(0px,0px)';
  }
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) if (t.identifier === stick.id) {
    let dx = t.clientX - stick.x, dy = t.clientY - stick.y;
    const l = Math.hypot(dx, dy); if (l > 50) { dx *= 50 / l; dy *= 50 / l; }
    stick.dx = dx / 50; stick.dy = dy / 50;
    knobEl.style.transform = `translate(${dx}px,${dy}px)`;
  }
}, { passive: true });
const endStick = (e) => { for (const t of e.changedTouches) if (t.identifier === stick.id) { stick.id = null; stick.dx = stick.dy = 0; stickEl.style.display = 'none'; } };
canvas.addEventListener('touchend', endStick); canvas.addEventListener('touchcancel', endStick);
document.getElementById('b-jump').addEventListener('pointerdown', (e) => { e.preventDefault(); jump(); });
document.getElementById('b-board').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleBoard(); });
document.getElementById('b-use').addEventListener('pointerdown', (e) => { e.preventDefault(); if (nearest) openModal(nearest.userData); });

function collides(x, z) {
  for (const b of colliders) {
    const dx = x - b.cx, dz = z - b.cz;
    const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
    if (Math.abs(lx) < b.hw + player.r && Math.abs(lz) < b.hd + player.r) return true;
  }
  return Math.hypot(x, z) > WORLD_R;
}

// the closest thing you can open, within reach and roughly in front of you
let nearest = null;
const tmpV = new THREE.Vector3();
function findNearest() {
  let best = null, bd = 4.2;
  const fx = -Math.sin(player.heading), fz = -Math.cos(player.heading);
  for (const o of clickables) {
    o.getWorldPosition(tmpV);
    const dx = tmpV.x - player.pos.x, dz = tmpV.z - player.pos.z, d = Math.hypot(dx, dz);
    const facing = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
    const score = d - facing * 1.2;
    if (d < 4.2 && facing > -0.2 && score < bd) { bd = score; best = o; }
  }
  if (best !== nearest) {
    nearest = best;
    if (nearest) {
      const it = nearest.userData.item;
      promptEl.innerHTML = '';
      const key = document.createElement('b'); key.textContent = touch ? 'Use' : 'E';
      const label = document.createElement('span'); label.textContent = it.title.length > 60 ? it.title.slice(0, 58) + '…' : it.title;
      promptEl.append(key, label);
    }
    promptEl.style.opacity = nearest ? 1 : 0;
  }
}

const wish = new THREE.Vector3(), camFwd = new THREE.Vector3(), camRight = new THREE.Vector3();
const camTarget = new THREE.Vector3(), camWant = new THREE.Vector3();
const GRAV = 24;
function updatePlayer(dt, t) {
  // input in camera space
  let f = 0, s = 0;
  if (keys.has('w') || keys.has('arrowup')) f += 1;
  if (keys.has('s') || keys.has('arrowdown')) f -= 1;
  if (keys.has('d') || keys.has('arrowright')) s += 1;
  if (keys.has('a') || keys.has('arrowleft')) s -= 1;
  if (stick.id !== null) { f = -stick.dy; s = stick.dx; }
  camFwd.set(-Math.sin(player.camYaw), 0, -Math.cos(player.camYaw));
  camRight.set(Math.cos(player.camYaw), 0, -Math.sin(player.camYaw));
  wish.copy(camFwd).multiplyScalar(f).addScaledVector(camRight, s);
  const amt = Math.min(1, wish.length());
  if (amt > 0.01) wish.normalize();
  const sprint = keys.has('shift') || (stick.id !== null && amt > 0.95);
  const top = player.riding ? 24 : sprint ? 12 : 6;
  const accel = player.riding ? 2.2 : 12; // the board drifts, feet grip
  const want = wish.clone().multiplyScalar(top * amt);
  player.vel.lerp(want, 1 - Math.exp(-accel * dt));

  // move with wall sliding
  const mx = player.vel.x * dt, mz = player.vel.z * dt;
  if (!collides(player.pos.x + mx, player.pos.z)) player.pos.x += mx; else player.vel.x *= -0.2;
  if (!collides(player.pos.x, player.pos.z + mz)) player.pos.z += mz; else player.vel.z *= -0.2;

  // jump and gravity
  player.vy -= GRAV * dt;
  player.pos.y += player.vy * dt;
  const floor = player.riding ? 0.35 : 0;
  if (player.pos.y <= floor) { player.pos.y = floor; player.vy = 0; player.ground = true; }

  // avatar faces where it's going and animates
  const speed = Math.hypot(player.vel.x, player.vel.z);
  let turn = 0;
  if (speed > 0.3) {
    const target = Math.atan2(-player.vel.x, -player.vel.z);
    let d = target - player.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    player.heading += d * (1 - Math.exp(-(player.riding ? 4 : 12) * dt));
    turn = d;
  }
  avatar.root.position.copy(player.pos);
  avatar.root.rotation.y = player.heading;
  player.phase += dt * (player.riding ? 0 : speed * 1.9);
  const sw = player.riding ? 0 : Math.min(1, speed / 6) * 0.8;
  const air = player.ground ? 0 : 0.5;
  avatar.legL.rotation.x = Math.sin(player.phase) * sw - air * 0.6 + (player.riding ? 0.35 : 0);
  avatar.legR.rotation.x = -Math.sin(player.phase) * sw + air * 0.3 + (player.riding ? -0.35 : 0);
  avatar.armL.rotation.x = -Math.sin(player.phase) * sw * 0.9 - air;
  avatar.armR.rotation.x = Math.sin(player.phase) * sw * 0.9 - air;
  avatar.armL.rotation.z = player.riding ? -0.9 : 0.08;
  avatar.armR.rotation.z = player.riding ? 0.9 : -0.08;
  avatar.body.rotation.x = player.riding ? -0.08 - Math.min(speed / 24, 1) * 0.15 : -Math.min(speed / 12, 1) * 0.12;
  avatar.body.rotation.z = player.riding ? Math.max(-0.35, Math.min(0.35, (turn || 0) * 0.6)) : 0;
  avatar.body.position.y = player.riding ? 0.15 + Math.sin(t * 3) * 0.03 : Math.abs(Math.sin(player.phase)) * 0.04 * sw;
  if (player.riding) avatar.board.rotation.z = avatar.body.rotation.z * 0.6;

  // chase camera
  camTarget.set(player.pos.x, player.pos.y + 1.6, player.pos.z);
  const cp = Math.cos(player.camPitch), dist = player.camDist + (player.riding ? 1.5 : 0);
  camWant.set(
    camTarget.x + Math.sin(player.camYaw) * cp * dist,
    camTarget.y + Math.sin(player.camPitch) * dist,
    camTarget.z + Math.cos(player.camYaw) * cp * dist
  );
  if (camWant.y < 0.4) camWant.y = 0.4;
  camera.position.lerp(camWant, 1 - Math.exp(-10 * dt));
  camera.lookAt(camTarget);
  const fov = 62 + Math.min(speed / 24, 1) * 16;
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt)); camera.updateProjectionMatrix(); }

  // keep the shadow area centred on the player
  moon.position.set(player.pos.x + 30, 50, player.pos.z + 20);
  moon.target.position.set(player.pos.x, 0, player.pos.z);
}

// minimap: north-up, zones, chain and you
const mini = document.getElementById('minimap'), mg = mini.getContext('2d');
function drawMinimap() {
  const W = mini.width, S = (W / 2 - 6) / WORLD_R;
  mg.clearRect(0, 0, W, W);
  mg.save(); mg.translate(W / 2, W / 2);
  mg.fillStyle = 'rgba(8,10,18,0.78)'; mg.beginPath(); mg.arc(0, 0, W / 2 - 2, 0, Math.PI * 2); mg.fill();
  mg.strokeStyle = 'rgba(255,210,122,0.7)'; mg.lineWidth = 2; mg.beginPath(); mg.arc(0, 0, CHAIN_R * S, 0, Math.PI * 2); mg.stroke();
  mg.fillStyle = '#ffffff'; mg.beginPath(); mg.arc(0, 0, 4, 0, Math.PI * 2); mg.fill();
  mg.font = '700 10px Satoshi, system-ui, sans-serif'; mg.textAlign = 'center';
  ZONES.forEach((z, i) => {
    mg.fillStyle = hex(z.color); mg.globalAlpha = 0.85;
    mg.beginPath(); mg.arc(z.center.x * S, z.center.z * S, Math.max(5, z.radius * S), 0, Math.PI * 2); mg.fill();
    mg.globalAlpha = 1; mg.fillStyle = '#000'; mg.fillText(String(i + 1), z.center.x * S, z.center.z * S + 3.5);
  });
  // you
  mg.translate(player.pos.x * S, player.pos.z * S); mg.rotate(-player.heading);
  mg.fillStyle = '#7fd4ff'; mg.strokeStyle = '#000'; mg.lineWidth = 1.5;
  mg.beginPath(); mg.moveTo(0, -8); mg.lineTo(5.5, 6); mg.lineTo(0, 3); mg.lineTo(-5.5, 6); mg.closePath(); mg.fill(); mg.stroke();
  mg.restore();
}
// legend for fast travel
document.getElementById('legend').innerHTML = '';
ZONES.forEach((z, i) => {
  const b = document.createElement('button');
  b.textContent = `${i + 1} ${z.name}`; b.style.borderColor = hex(z.color);
  b.addEventListener('click', () => travel(i + 1));
  document.getElementById('legend').append(b);
});

// zone name at the top of the screen
const zoneEl = document.getElementById('zone');
let currentZone = null;
function updateZone() {
  let name = player.pos.length() < HUB_R ? 'Web3Edu' : '';
  for (const z of ZONES) if (player.pos.distanceTo(z.center) < z.radius) name = `${z.name} · ${z.items.length}`;
  if (blocks.length && Math.abs(player.pos.length() - CHAIN_R) < 4) {
    const a = (Math.atan2(player.pos.x, -player.pos.z) + Math.PI * 2) % (Math.PI * 2);
    const k = Math.min(blocks.length - 1, Math.round((a / (Math.PI * 2 * 0.95)) * blocks.length));
    const it = blocks[k].userData.item;
    name = `Proof of Work · block #${it.block} · ${it.date.slice(0, 7)}`;
  }
  if (name !== currentZone) {
    currentZone = name;
    zoneEl.textContent = name;
    zoneEl.style.opacity = name ? 1 : 0;
  }
}

// ---------------------------------------------------------------------------
// Panel modal
// ---------------------------------------------------------------------------
let modalSlides = null;
function showSlide(i) {
  const img = document.getElementById('m-img');
  modalSlides.i = (i + modalSlides.list.length) % modalSlides.list.length;
  img.src = modalSlides.list[modalSlides.i];
  document.getElementById('m-count').textContent = `${modalSlides.i + 1} / ${modalSlides.list.length}`;
}
document.getElementById('m-prev').addEventListener('click', () => showSlide(modalSlides.i - 1));
document.getElementById('m-next').addEventListener('click', () => showSlide(modalSlides.i + 1));
function openModal({ zone, item, screen }) {
  if (document.pointerLockElement) document.exitPointerLock();
  const hasSlides = !!(item.slides && item.slides.length);
  document.getElementById('m-slides').style.display = hasSlides ? 'block' : 'none';
  modalSlides = hasSlides ? { list: item.slides, i: 0 } : null;
  if (hasSlides) showSlide(screen ? screen.i : 0);
  const tag = document.getElementById('m-tag');
  tag.textContent = zone.name;
  tag.style.background = hex(zone.color);
  document.getElementById('m-title').textContent = item.title;
  document.getElementById('m-body').textContent = [item.sub, item.area && item.area !== zone.name ? item.area : ''].filter(Boolean).join(' · ') + (item.body ? '\n' + item.body : '')
    + (typeof item.block === 'number' ? `\nBlock #${item.block} · hash ${item.hash} · previous ${item.prev}` : '');
  const link = document.getElementById('m-link');
  link.style.display = item.url ? 'inline-block' : 'none';
  if (item.url) link.href = item.url;
  modal.classList.add('open');
  keys.clear();
}
function closeModal() { modal.classList.remove('open'); }
document.getElementById('m-close').addEventListener('click', closeModal);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

await logoReady;
loadingEl?.remove();

camera.position.set(0, 3.4, 14.5);
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  updatePlayer(dt, t);
  updateZone();
  findNearest();
  drawMinimap();
  logo.rotation.y = Math.sin(t * 0.35) * 0.55;
  logo.position.y = 4 + Math.sin(t * 1.1) * 0.15;
  gyro[0].rotation.z += dt * 0.25;
  gyro[1].rotation.z -= dt * 0.18;
  cloud.rotation.y += dt * 0.08;
  dust.rotation.y += dt * 0.004;
  for (const g of globes) g.rotation.y += dt * 0.06;
  for (const m of portalMats) m.uniforms.t.value = t;
  for (let k = 0; k < blocks.length; k++) blocks[k].position.y = 1.25 + Math.sin(t * 1.2 + k * 0.45) * 0.08;
  for (const sc of screens) if (t > sc.next) { sc.next = t + 6; if (t > 1) sc.show(sc.i + 1); }
  for (const s of spinners) { s.rotation.y += dt * 0.8; s.rotation.x += dt * 0.3; }
  for (const p of pulses) {
    p.t = (p.t + dt * p.speed) % 1;
    p.curve.getPointAt(p.t, p.s.position);
  }
  composer.render();
});

// test hook: lets an automated check move the player
window.__world = { player, zones: ZONES, camera, chainR: CHAIN_R, travel, quality: HIGH ? 'high' : 'low' };
