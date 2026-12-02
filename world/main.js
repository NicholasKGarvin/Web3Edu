// Web3Edu World — a walkable Three.js world built from world/content.json.
// No build step: loaded as an ES module from world.html, Three.js comes from a CDN via the import map.
// Each zone in content.json becomes an area around the central logo; each item becomes a clickable panel.
import * as THREE from 'three';

const content = await (await fetch('world/content.json')).json();
const ZONES = content.zones.map((z) => ({ ...z, color: new THREE.Color(z.color).getHex() }));

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.prepend(renderer.domElement);

const N = ZONES.length;
const RING = Math.max(30, 14 / Math.sin(Math.PI / Math.max(N, 3))); // distance from hub to each zone
const WORLD_R = RING + 22;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);
scene.fog = new THREE.Fog(0x05060a, 30, WORLD_R * 1.6);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 400);
const EYE = 1.7;

scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x101018, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(20, 40, 15);
scene.add(sun);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const colliders = [];  // oriented boxes the player can't walk into: {cx, cz, cos, sin, hw, hd}
const clickables = []; // meshes that open a panel when clicked
const spinners = [];   // meshes that slowly rotate
const hex = (c) => '#' + c.toString(16).padStart(6, '0');

function textTexture(lines, { w = 512, h = 320, accent = '#ffffff', bg = '#111' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = accent; g.fillRect(0, 0, w, 14);
  g.strokeStyle = accent; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([text, size, color], i) => {
    g.fillStyle = color || '#fff';
    g.font = `700 ${size}px Satoshi, system-ui, sans-serif`;
    wrap(g, text || '', w / 2, h * (lines.length === 1 ? 0.5 : 0.36 + i * 0.3), w - 50, size * 1.15);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function wrap(g, text, x, y, maxW, lh) {
  const rows = [];
  let row = '';
  for (const word of text.split(' ')) {
    const test = row ? row + ' ' + word : word;
    if (g.measureText(test).width > maxW && row) { rows.push(row); row = word; } else row = test;
  }
  rows.push(row);
  rows.forEach((r, i) => g.fillText(r, x, y + (i - (rows.length - 1) / 2) * lh));
}

// Everything in a zone is placed in that zone's local frame: origin at the zone centre,
// +z pointing back toward the hub (the entrance side). `Area` does the bookkeeping.
class Area {
  constructor(x, z, rotY) {
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    this.group.rotation.y = rotY;
    this.rotY = rotY;
    scene.add(this.group);
    this.group.updateMatrixWorld();
  }
  add(obj) { this.group.add(obj); return obj; }
  collider(x, z, w, d, rot = 0) {
    const p = new THREE.Vector3(x, 0, z).applyMatrix4(this.group.matrixWorld);
    const r = this.rotY + rot;
    colliders.push({ cx: p.x, cz: p.z, cos: Math.cos(r), sin: Math.sin(r), hw: w / 2, hd: d / 2 });
  }
  box(w, h, d, x, y, z, color, { collide = true, emissive = false, rot = 0 } = {}) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8, emissive: emissive ? color : 0, emissiveIntensity: emissive ? 0.4 : 0 })
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = rot;
    this.add(mesh);
    if (collide) this.collider(x, z, w, d, rot);
    return mesh;
  }
  floor(geo, color) {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.03;
    return this.add(m);
  }
  sign(text, color, x, y, z, rot = 0, width = 6) {
    // two faces back to back so the text reads correctly from both sides
    const mat = new THREE.MeshBasicMaterial({ map: textTexture([[text, 90]], { w: 1024, h: 205, accent: hex(color), bg: '#000' }) });
    const geo = new THREE.PlaneGeometry(width, 1.2);
    const g = new THREE.Group();
    const back = new THREE.Mesh(geo, mat);
    back.rotation.y = Math.PI;
    g.add(new THREE.Mesh(geo, mat), back);
    g.position.set(x, y, z);
    g.rotation.y = rot;
    return this.add(g);
  }
  light(color, x, y, z, intensity = 40, dist = 22) {
    const l = new THREE.PointLight(color, intensity, dist);
    l.position.set(x, y, z);
    return this.add(l);
  }
  // A clickable framed board showing an item's title, facing local direction `rot`.
  panel(zone, item, x, y, z, rot, w = 3, h = 1.9) {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.08),
      new THREE.MeshStandardMaterial({ color: zone.color, emissive: zone.color, emissiveIntensity: 0.25 })
    );
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: textTexture([[item.title, 54], [item.sub, 30, hex(zone.color)]], { accent: hex(zone.color) }) })
    );
    face.position.z = 0.045;
    g.add(frame, face);
    g.position.set(x, y, z);
    g.rotation.y = rot;
    this.add(g);
    face.userData = frame.userData = { zone, item };
    clickables.push(face, frame);
    return g;
  }
}

// ---------------------------------------------------------------------------
// Zone styles. Each lays out any number of items; the area grows to fit.
// Each returns the zone's rough radius (used for the zone label).
// ---------------------------------------------------------------------------
const STYLES = {
  // Open-fronted hall, panels on the back and side walls.
  hall(a, zone) {
    const n = zone.items.length, col = zone.color, T = 0.4, H = 6, S = 3.8;
    const nBack = Math.ceil(n / 3), nLeft = Math.ceil((n - nBack) / 2), nRight = n - nBack - nLeft;
    const W = Math.max(14, nBack * S + 2), D = Math.max(11, Math.max(nLeft, nRight) * S + 3);
    const wall = 0x222a38;
    a.floor(new THREE.PlaneGeometry(W, D), new THREE.Color(col).multiplyScalar(0.18).getHex());
    a.box(W, H, T, 0, H / 2, -D / 2, wall);
    a.box(T, H, D, -W / 2, H / 2, 0, wall);
    a.box(T, H, D, W / 2, H / 2, 0, wall);
    a.box(W + T, 0.4, D + T, 0, H, 0, 0x1a202b, { collide: false });
    a.box(T, H, T, -W / 2, H / 2, D / 2, col, { emissive: true });
    a.box(T, H, T, W / 2, H / 2, D / 2, col, { emissive: true });
    a.sign(zone.name, col, 0, H + 1, D / 2);
    a.light(col, 0, H - 1, 0, 40, Math.max(W, D) + 6);
    const items = [...zone.items];
    const spread = (k, len) => (i) => (i - (k - 1) / 2) * S * Math.min(1, (len - 1) / (k * S || 1));
    const back = spread(nBack, W), side = (k) => spread(k, D);
    items.splice(0, nBack).forEach((it, i) => a.panel(zone, it, back(i), 2.2, -D / 2 + T / 2 + 0.06, 0));
    items.splice(0, nLeft).forEach((it, i) => a.panel(zone, it, -W / 2 + T / 2 + 0.06, 2.2, side(nLeft)(i) - 1, Math.PI / 2));
    items.splice(0, nRight).forEach((it, i) => a.panel(zone, it, W / 2 - T / 2 - 0.06, 2.2, side(nRight)(i) - 1, -Math.PI / 2));
    return Math.max(W, D) / 2 + 3;
  },

  // Circular gallery, boards on stands in an arc with a floating shape above each.
  gallery(a, zone) {
    const n = zone.items.length, col = zone.color;
    const r = Math.max(8, (n * 3.3) / Math.PI);
    a.floor(new THREE.CircleGeometry(r + 3, 48), new THREE.Color(col).multiplyScalar(0.16).getHex());
    a.sign(zone.name, col, 0, 4.2, r + 2.5);
    a.light(col, 0, 6, 0, 40, r * 2 + 6);
    const shapes = [
      () => new THREE.BoxGeometry(0.8, 0.8, 0.8),
      () => new THREE.OctahedronGeometry(0.6),
      () => new THREE.CylinderGeometry(0.5, 0.5, 0.15, 32),
      () => new THREE.IcosahedronGeometry(0.6, 1),
      () => new THREE.TorusGeometry(0.45, 0.15, 12, 32),
      () => new THREE.TorusKnotGeometry(0.35, 0.12, 64, 8),
    ];
    const step = Math.min(Math.PI / 5, (Math.PI * 1.1) / Math.max(n - 1, 1));
    zone.items.forEach((it, i) => {
      const ang = Math.PI + (i - (n - 1) / 2) * step; // back half (local -z)
      const x = Math.sin(ang) * r, z = Math.cos(ang) * r;
      const face = Math.atan2(-x, -z); // face the centre
      a.panel(zone, it, x, 1.9, z, face, 2.6, 1.6);
      a.box(0.15, 1.1, 0.15, x, 0.55, z, 0x2b2540, { collide: false });
      a.collider(x, z, 1.8, 1.8);
      const s = new THREE.Mesh(shapes[i % shapes.length](), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.5, metalness: 0.3, roughness: 0.3 }));
      s.position.set(x, 3.4, z);
      s.userData = { zone, item: it };
      clickables.push(s);
      spinners.push(s);
      a.add(s);
    });
    return r + 3;
  },

  // Open plaza with a fountain, benches and a notice board at the back.
  plaza(a, zone) {
    const n = zone.items.length, col = zone.color;
    const cols = Math.max(2, Math.ceil(n / 2)), bw = cols * 3.3 + 1;
    const r = Math.max(10, bw / 2 + 2);
    a.floor(new THREE.CircleGeometry(r + 1, 48), new THREE.Color(col).multiplyScalar(0.16).getHex());
    a.sign(zone.name, col, 0, 4.2, r + 0.5);
    a.light(col, 0, 6, 0, 40, r * 2 + 6);
    const basin = a.add(new THREE.Mesh(new THREE.CylinderGeometry(2, 2.2, 0.7, 32), new THREE.MeshStandardMaterial({ color: 0x2a3a33 })));
    basin.position.y = 0.35;
    const water = a.add(new THREE.Mesh(new THREE.CircleGeometry(1.8, 32), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, transparent: true, opacity: 0.7 })));
    water.rotation.x = -Math.PI / 2; water.position.y = 0.66;
    a.collider(0, 0, 4.4, 4.4);
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2 + Math.PI / 6;
      a.box(2.4, 0.5, 0.7, Math.cos(t) * 5, 0.25, Math.sin(t) * 5, 0x3d4a43, { collide: false, rot: -t + Math.PI / 2 });
    }
    const bz = -r + 1;
    a.box(bw, 4.2, 0.4, 0, 2.1, bz, 0x24332c);
    zone.items.forEach((it, i) => {
      const c = i % cols, row = Math.floor(i / cols);
      a.panel(zone, it, (c - (cols - 1) / 2) * 3.3, row === 0 ? 3.0 : 1.2, bz + 0.26, 0, 2.9, 1.6);
    });
    return r + 1;
  },
};

// ---------------------------------------------------------------------------
// Ground, hub and paths
// ---------------------------------------------------------------------------
const ground = new THREE.Mesh(new THREE.CircleGeometry(WORLD_R + 4, 96), new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const grid = new THREE.GridHelper((WORLD_R + 4) * 2, Math.round(WORLD_R + 4), 0x2a2d38, 0x1c1e26);
grid.position.y = 0.01;
scene.add(grid);

// Centerpiece: the Web3Edu logo floating over a glowing ring
const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.6, 48), new THREE.MeshStandardMaterial({ color: 0x1b1c22, roughness: 0.6 }));
plinth.position.y = 0.3;
scene.add(plinth);
colliders.push({ cx: 0, cz: 0, cos: 1, sin: 0, hw: 3.4, hd: 3.4 });
const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.07, 12, 96), new THREE.MeshBasicMaterial({ color: 0xffffff }));
ring.rotation.x = Math.PI / 2;
ring.position.y = 0.62;
scene.add(ring);
const logo = new THREE.Group();
logo.position.y = 3.6;
scene.add(logo);
const hubLight = new THREE.PointLight(0xffffff, 30, 18);
hubLight.position.set(0, 4, 0);
scene.add(hubLight);

const logoReady = new Promise((resolve) => {
  new THREE.TextureLoader().load('assets/logo-mark.png', (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    const aspect = tex.image.width / tex.image.height;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const geo = new THREE.PlaneGeometry(2.5 * aspect, 2.5);
    const back = new THREE.Mesh(geo, mat);
    back.rotation.y = Math.PI; // second face so the logo reads correctly from behind
    logo.add(new THREE.Mesh(geo, mat), back);
    resolve();
  }, undefined, resolve);
});

// Lay the zones out in a ring, zone 0 straight ahead (north) of the spawn point.
ZONES.forEach((zone, i) => {
  const ang = (i / N) * Math.PI * 2;
  const dx = Math.sin(ang), dz = -Math.cos(ang);
  const rotY = Math.atan2(-dx, -dz); // local +z faces the hub
  zone.center = new THREE.Vector3(dx * RING, 0, dz * RING);
  const a = new Area(zone.center.x, zone.center.z, rotY);
  zone.radius = (STYLES[zone.style] || STYLES.gallery)(a, zone);

  // path from hub to zone
  const len = RING - 5 - zone.radius + 2;
  const path = new THREE.Mesh(new THREE.PlaneGeometry(3, len), new THREE.MeshStandardMaterial({ color: new THREE.Color(zone.color).multiplyScalar(0.2).getHex(), roughness: 0.9 }));
  path.rotation.set(-Math.PI / 2, 0, rotY);
  const mid = 5 + len / 2;
  path.position.set(dx * mid, 0.02, dz * mid);
  scene.add(path);

  // signpost at the hub, readable from the logo
  const hubArea = new Area(dx * 8, dz * 8, rotY);
  hubArea.sign(zone.name, zone.color, 0, 2.4, 0, 0, 4.5);
});

// ---------------------------------------------------------------------------
// Player movement and looking
// ---------------------------------------------------------------------------
const player = { pos: new THREE.Vector3(0, 0, 6), yaw: 0, pitch: 0.12, r: 0.4 };
const keys = new Set();
const SPEED = 6;
const modal = document.getElementById('modal');

addEventListener('keydown', (e) => {
  if (modal.classList.contains('open')) { if (e.key === 'Escape') closeModal(); return; }
  keys.add(e.key.toLowerCase());
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

// on-screen pad for touch devices
document.querySelectorAll('#pad button').forEach((b) => {
  const k = 'pad-' + b.dataset.k;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); keys.add(k); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => keys.delete(k));
});

// drag to look, click (without dragging) to open a panel
const canvas = renderer.domElement;
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (drag && drag.id === e.pointerId) {
    const k = e.pointerType === 'touch' ? 0.006 : 0.004;
    player.yaw -= (e.clientX - drag.x) * k;
    player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch - (e.clientY - drag.y) * k));
    drag.x = e.clientX; drag.y = e.clientY;
  } else if (e.pointerType === 'mouse') {
    canvas.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : 'grab';
  }
});
canvas.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const moved = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
  drag = null;
  if (moved < 6) {
    const hit = pick(e.clientX, e.clientY);
    if (hit) openModal(hit.userData);
  }
});

const ray = new THREE.Raycaster();
ray.far = 14; // only things reasonably close can be opened
const ndc = new THREE.Vector2();
function pick(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(clickables, false)[0];
  return hit ? hit.object : null;
}

function collides(x, z) {
  for (const b of colliders) {
    const dx = x - b.cx, dz = z - b.cz;
    const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
    if (Math.abs(lx) < b.hw + player.r && Math.abs(lz) < b.hd + player.r) return true;
  }
  return Math.hypot(x, z) > WORLD_R;
}

const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
function updatePlayer(dt) {
  let f = 0, s = 0;
  if (keys.has('w') || keys.has('arrowup') || keys.has('pad-f')) f += 1;
  if (keys.has('s') || keys.has('arrowdown') || keys.has('pad-b')) f -= 1;
  if (keys.has('d')) s += 1;
  if (keys.has('a')) s -= 1;
  // left/right arrows (and the touch pad's side buttons) turn
  if (keys.has('arrowleft') || keys.has('pad-l')) player.yaw += 2 * dt;
  if (keys.has('arrowright') || keys.has('pad-r')) player.yaw -= 2 * dt;
  if (f || s) {
    fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    move.copy(fwd).multiplyScalar(f).addScaledVector(right, s).normalize().multiplyScalar(SPEED * dt * (keys.has('shift') ? 1.8 : 1));
    // move each axis separately so you slide along walls
    if (!collides(player.pos.x + move.x, player.pos.z)) player.pos.x += move.x;
    if (!collides(player.pos.x, player.pos.z + move.z)) player.pos.z += move.z;
  }
  camera.position.set(player.pos.x, EYE, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
}

// zone name at the top of the screen
const zoneEl = document.getElementById('zone');
let currentZone = null;
function updateZone() {
  let name = player.pos.length() < 10 ? 'Web3Edu' : '';
  for (const z of ZONES) if (player.pos.distanceTo(z.center) < z.radius) name = z.name;
  if (name !== currentZone) {
    currentZone = name;
    zoneEl.textContent = name;
    zoneEl.style.opacity = name ? 1 : 0;
  }
}

// ---------------------------------------------------------------------------
// Panel modal
// ---------------------------------------------------------------------------
function openModal({ zone, item }) {
  const tag = document.getElementById('m-tag');
  tag.textContent = zone.name;
  tag.style.background = hex(zone.color);
  document.getElementById('m-title').textContent = item.title;
  document.getElementById('m-body').textContent = item.body || '';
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
});

await logoReady;
document.getElementById('loading').remove();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  updatePlayer(dt);
  updateZone();
  logo.rotation.y = Math.sin(t * 0.4) * 0.6;
  logo.position.y = 3.6 + Math.sin(t * 1.2) * 0.15;
  ring.material.color.setHSL((t * 0.05) % 1, 0.6, 0.7);
  for (const s of spinners) { s.rotation.y += dt * 0.8; s.rotation.x += dt * 0.3; }
  renderer.render(scene, camera);
});

// test hook: lets an automated check move the player
window.__world = { player, zones: ZONES, camera };
