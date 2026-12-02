// Portable Proof of Work data: lets anyone (a student, a teacher) describe their work as a
// simple list and turn it into a universe. Nothing is uploaded: the list travels inside the
// share link itself (compressed into the #u= part of the URL) or in a JSON file.
//
// Portable format: { v: 1, name: "Ada Lovelace", tagline: "…", items: [
//   { t: "title", c: "category", d: "2024-05" or "2024-05-17", u: "https://…", n: "a short note" } ] }

export const PALETTE = ['#4f9dff', '#ff4f7a', '#2fd08c', '#a46bff', '#ff9a3c', '#45e0c8', '#3cc8ff', '#ffd84d', '#8ff06a', '#ff6fd8', '#f0f0f0', '#ff7a5c'];

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
export async function encode(data) {
  const json = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === 'undefined') return 'j' + b64url(json);
  return 'z' + b64url(await pipe(json, new CompressionStream('deflate-raw')));
}
export async function decode(s) {
  const kind = s[0], bytes = unb64url(s.slice(1));
  const json = kind === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
  return JSON.parse(new TextDecoder().decode(json));
}

export const sha256full = async (text) => {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
};
// student universes keep short (16-character) hashes so share links stay small
export const sha256 = async (text) => (await sha256full(text)).slice(0, 16);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other';
export const cleanDate = (d) => {
  d = String(d || '').trim();
  let m = d.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/);
  if (m) return [m[1], m[2].padStart(2, '0'), m[3] && m[3].padStart(2, '0')].filter(Boolean).join('-');
  m = d.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); // dd/mm/yyyy or mm/dd/yyyy: keep month-level only
  if (m) return `${m[3]}-${String(Math.min(+m[2], 12)).padStart(2, '0')}`;
  m = d.match(/^(\d{4})$/); if (m) return m[1];
  const t = Date.parse(d); if (!isNaN(t)) return new Date(t).toISOString().slice(0, 10);
  return '';
};
const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };

// Turn the portable list into the same shape as world/content.json: zones with items,
// each dated item chained by SHA-256 like a block.
export async function toContent(data) {
  const rows = (data.items || [])
    .map((r) => ({ title: String(r.t || '').trim().slice(0, 140), cat: String(r.c || 'Other').trim().slice(0, 40) || 'Other', date: cleanDate(r.d), url: safeUrl(r.u), note: String(r.n || '').trim().slice(0, 400) }))
    .filter((r) => r.title && r.date);
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const cats = [...new Set(rows.map((r) => r.cat))].sort((a, b) => rows.filter((r) => r.cat === b).length - rows.filter((r) => r.cat === a).length);
  const zones = cats.map((c, i) => ({ id: slug(c) + '-' + i, name: c, color: PALETTE[i % PALETTE.length], items: [] }));
  let prev = '';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const hash = await sha256(`${prev}|${r.date}|${r.title}|${r.url}`);
    const z = zones[cats.indexOf(r.cat)];
    z.items.push({ title: r.title, sub: r.cat, date: r.date, url: r.url, body: r.note, block: i + 1, hash, prev: prev || undefined });
    prev = hash;
  }
  return { owner: String(data.name || 'My').trim().slice(0, 60), tagline: String(data.tagline || '').slice(0, 140), zones, custom: true };
}

// Parse CSV or TSV pasted from a spreadsheet. Header names are matched loosely.
export function parseTable(text) {
  text = text.replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const sep = text.split('\n')[0].includes('\t') ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const ti = col('title', 'name', 'what'), ci = col('categ', 'type', 'kind', 'galaxy'), di = col('date', 'when', 'year'), ui = col('link', 'url'), ni = col('note', 'desc', 'reflect');
  const hasHead = ti >= 0 || di >= 0;
  const idx = hasHead ? { t: ti, c: ci, d: di, u: ui, n: ni } : { t: 0, c: 1, d: 2, u: 3, n: 4 };
  return rows.slice(hasHead ? 1 : 0).map((r) => ({ t: r[idx.t] || '', c: idx.c >= 0 ? r[idx.c] || '' : '', d: idx.d >= 0 ? r[idx.d] || '' : '', u: idx.u >= 0 ? r[idx.u] || '' : '', n: idx.n >= 0 ? r[idx.n] || '' : '' }))
    .filter((r) => r.t.trim());
}

export const EXAMPLE = {
  v: 1, name: 'Maya (example student)', tagline: 'Grade 10 · what I made, learned and gave',
  items: [
    { t: 'Science fair: water filters from local materials', c: 'Projects', d: '2023-03', n: 'Tested 4 designs; charcoal + sand won.' },
    { t: 'Built a weather station with a micro:bit', c: 'Projects', d: '2023-11' },
    { t: 'App prototype: lost & found for our school', c: 'Projects', d: '2024-06' },
    { t: 'Robotics club: autonomous line follower', c: 'Projects', d: '2025-02' },
    { t: 'Essay: why sleep matters for teenagers', c: 'Writing', d: '2023-05' },
    { t: 'Short story: The Last Library', c: 'Writing', d: '2023-12' },
    { t: 'School newspaper: interview with our librarian', c: 'Writing', d: '2024-04' },
    { t: 'Blog post: what I learned failing my first coding project', c: 'Writing', d: '2025-01' },
    { t: 'Poem: Monsoon', c: 'Writing', d: '2025-06' },
    { t: 'Assembly talk: climate anxiety and what helps', c: 'Presentations', d: '2024-02' },
    { t: 'TEDx-style talk to Grade 6: learning from mistakes', c: 'Presentations', d: '2025-03' },
    { t: 'Pitched our app to the parent association', c: 'Presentations', d: '2024-09' },
    { t: 'Digital painting series: Night Markets', c: 'Art & Media', d: '2023-08' },
    { t: 'Short film: One Day Without Phones', c: 'Art & Media', d: '2024-05' },
    { t: 'Podcast episode: student voice in school rules', c: 'Art & Media', d: '2025-04' },
    { t: 'Beach clean-up organiser (120 volunteers)', c: 'Service', d: '2023-10' },
    { t: 'Tutored Grade 7 maths every Friday', c: 'Service', d: '2024-01' },
    { t: 'Fundraiser for the animal shelter', c: 'Service', d: '2025-05' },
    { t: 'Reflection: my learning goals for the year', c: 'Reflections', d: '2023-09' },
    { t: 'Reflection: what agency means to me', c: 'Reflections', d: '2024-08' },
    { t: 'Reflection: portfolio review with my advisor', c: 'Reflections', d: '2025-06' },
  ],
};
