import './styles.css';
import { draw, TILE, type Camera } from './render';
import { H, W } from './sim/world';
import {
  canSplit, core, dayOf, deserialize, hour, newGame, recall, serialize, split, step, taskLabel, teach,
  type Agent, type State,
} from './sim/sim';
import { describe as describeItem } from './sim/items';
import { parseProgram, printRule, type Program } from './sim/dsl';

const SAVE_KEY = 'inti.save.v1';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

let s: State = load() || newGame();
let speed = 1;
let selected: number | null = core(s).id;
let follow = true;
let tab = 'status';
const cam: Camera = { x: core(s).x, y: core(s).y, z: 1.4 };

function load(): State | null {
  try { const t = localStorage.getItem(SAVE_KEY); return t ? deserialize(t) : null; } catch { return null; }
}
function save() {
  try { localStorage.setItem(SAVE_KEY, serialize(s)); } catch { /* storage full or blocked */ }
}

// ───────────── canvas + camera
const canvas = $<HTMLCanvasElement>('view');
const ctx = canvas.getContext('2d')!;
let vw = 0, vh = 0, dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  vw = window.innerWidth; vh = window.innerHeight;
  canvas.width = vw * dpr; canvas.height = vh * dpr;
}
window.addEventListener('resize', resize);
resize();

const clampCam = () => {
  cam.z = Math.max(0.5, Math.min(3, cam.z));
  const ts = TILE * cam.z, hw = vw / 2 / ts, hh = vh / 2 / ts;
  cam.x = W > hw * 2 ? Math.max(hw, Math.min(W - hw, cam.x)) : W / 2;
  cam.y = H > hh * 2 ? Math.max(hh - 2, Math.min(H - hh + 2, cam.y)) : H / 2;
};
const toWorld = (px: number, py: number) => {
  const ts = TILE * cam.z;
  return { x: cam.x + (px - vw / 2) / ts, y: cam.y + (py - vh / 2) / ts };
};

const pointers = new Map<number, { x: number; y: number }>();
let downAt = { x: 0, y: 0, t: 0 }, moved = false, pinch0 = 0, z0 = 1;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = false; }
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); z0 = cam.z; }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    cam.z = z0 * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch0); moved = true;
  } else {
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) moved = true;
    if (moved) { cam.x -= dx / (TILE * cam.z); cam.y -= dy / (TILE * cam.z); setFollow(false); }
  }
  clampCam();
});
const up = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (!moved && pointers.size === 0 && performance.now() - downAt.t < 400) tap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.z *= e.deltaY < 0 ? 1.1 : 0.9; clampCam(); }, { passive: false });

function tap(px: number, py: number) {
  const p = toWorld(px, py);
  let best: Agent | null = null, bd = 0.9;
  for (const a of s.agents) { const d = Math.hypot(a.x - p.x, a.y - p.y); if (d < bd) { bd = d; best = a; } }
  if (best) { selected = best.id; setFollow(true); openSheet('status'); }
}

// ───────────── HUD + controls
$('speed').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  speed = Number(b.dataset.s);
  $('speed').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
});
function setFollow(v: boolean) { follow = v; $('b-follow').classList.toggle('on', v); }
$('b-follow').onclick = () => { if (!selected || !s.agents.some((a) => a.id === selected)) selected = core(s).id; setFollow(!follow); };
$('b-split').onclick = () => { const c = split(s, true); if (c) { selected = c.id; refresh(true); } };
$('b-merge').onclick = () => { recall(s); refresh(true); };
$('b-mind').onclick = () => ($('sheet').classList.contains('hidden') ? openSheet(tab) : closeSheet());
$('grip').onclick = closeSheet;
$('tabs').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b) openSheet(b.dataset.t!);
});
function openSheet(t: string) {
  tab = t;
  $('sheet').classList.remove('hidden');
  $('tabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.t === t));
  refresh(true);
}
function closeSheet() { $('sheet').classList.add('hidden'); }

// ───────────── toasts from the journal
let lastEntry = s.log[s.log.length - 1];
function toasts() {
  const box = $('toasts');
  const at = lastEntry ? s.log.lastIndexOf(lastEntry) : -1;
  const fresh = at >= 0 ? s.log.slice(at + 1) : [];
  lastEntry = s.log[s.log.length - 1];
  for (const l of fresh.slice(-3)) {
    if (!['split', 'merge', 'code', 'house', 'learn', 'big'].includes(l.kind)) continue;
    const el = document.createElement('div');
    el.className = `toast ${l.kind}`;
    el.innerHTML = `<b>${esc(l.who)}</b> ${esc(l.text)}`;
    box.prepend(el);
    while (box.children.length > 3) box.lastChild!.remove();
    setTimeout(() => el.classList.add('out'), 4200);
    setTimeout(() => el.remove(), 4800);
  }
}

const clock = (t: number) => { const h = hour({ tick: t } as State); return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; };

function hud() {
  const c = core(s);
  $('toasts').style.top = `${$('hud').getBoundingClientRect().bottom + 8}px`;
  $('day').textContent = `Hari ${dayOf(s)}`;
  $('time').textContent = clock(s.tick);
  $('c-ilmu').textContent = String(Object.keys(c.mind.facts).length);
  $('c-kode').textContent = String(c.mind.champion.version);
  $('c-diri').textContent = String(s.agents.length);
  ($('b-split') as HTMLButtonElement).disabled = !canSplit(s);
  ($('b-merge') as HTMLButtonElement).disabled = s.agents.length < 2;
}

// ───────────── sheet content
let lastRender = 0;
let editing = false;
function refresh(force = false) {
  if ($('sheet').classList.contains('hidden')) return;
  const now = performance.now();
  if (!force && now - lastRender < 500) return;
  if (tab === 'kode' && editing && !force) return;
  lastRender = now;
  const body = $('body');
  const keepScroll = body.scrollTop;
  body.innerHTML = tab === 'status' ? viewStatus() : tab === 'ilmu' ? viewIlmu() : tab === 'kode' ? viewKode() : tab === 'jurnal' ? viewJurnal() : viewDunia();
  body.scrollTop = force ? 0 : keepScroll;
  bindSheet();
}

function selAgent(): Agent {
  return s.agents.find((a) => a.id === selected) || core(s);
}

function who(): string {
  return `<div class="who">${s.agents.map((a) => `<button data-who="${a.id}" class="${a.id === selAgent().id ? 'on' : ''}"><span class="dot" style="background:hsl(${a.hue} 72% 52%)"></span>${esc(a.name)}</button>`).join('')}</div>`;
}

function bar(label: string, v: number, color: string) {
  return `<div class="row"><span>${label}</span><span>${Math.round(v)}</span></div><div class="bar"><i style="width:${v}%;background:${color}"></i></div>`;
}

function itemChip(id: string, n: number) {
  const d = s.items[id];
  if (!d) return '';
  return `<span class="item" title="${esc(describeItem(d))}"><span class="dot" style="background:hsl(${d.hue} 55% 55%)"></span>${esc(d.name)} ×${n}</span>`;
}

function viewStatus(): string {
  const a = selAgent();
  const m = a.mind;
  const inv = Object.entries(a.inv).map(([k, n]) => itemChip(k, n)).join('') || '<span class="muted">kosong</span>';
  const chest = Object.entries(s.chest).map(([k, n]) => itemChip(k, n)).join('') || '<span class="muted">kosong</span>';
  const role = a.clone ? `Klon · ${a.role}` : 'Inti utama';
  return `${who()}
  <div class="row"><b>${esc(a.name)}</b><span class="muted">${role}</span></div>
  <p style="margin:6px 0 10px">Sedang <b>${esc(taskLabel(a))}</b>${a.task?.why ? ` <span class="muted">· ${esc(a.task.why)}</span>` : ''}</p>
  ${bar('Kenyang', a.kenyang, '#f97366')}${bar('Tenaga', a.tenaga, '#60a5fa')}
  <div class="grid2">
    <div class="stat"><span class="muted">Ilmu</span><b>${Object.keys(m.facts).length}</b></div>
    <div class="stat"><span class="muted">Keputusan</span><b>${m.decisions}</b></div>
    <div class="stat"><span class="muted">Kode yang dijalankan</span><b>v${m.champion.version}${m.epoch.trial ? '<span class="muted"> + uji coba</span>' : ''}</b></div>
    <div class="stat"><span class="muted">Hadiah terakhir</span><b>${a.lastR.toFixed(2)}</b></div>
  </div>
  <h3>Dibawa</h3><div class="items">${inv}</div>
  <h3>Simpanan rumah</h3><div class="items">${chest}</div>`;
}

const KIND_LABEL: Record<string, string> = { alam: 'alam', resep: 'resep', gagal: 'gagal', alat: 'alat', rumah: 'rumah', kode: 'kode', peta: 'peta', diri: 'diri' };
function viewIlmu(): string {
  const c = core(s);
  const facts = Object.values(c.mind.facts).filter((f) => !f.id.startsWith('punya:'));
  const inventions = Object.values(s.items).filter((d) => !d.base && Object.values(c.mind.tried).includes(d.id));
  const groups = ['resep', 'alam', 'alat', 'rumah', 'kode', 'diri', 'peta', 'gagal'];
  let html = `<p class="muted" style="margin-top:0">Semua yang diketahui Inti, termasuk yang dibawa pulang oleh klon. Setiap ilmu baru memberi hadiah ke otaknya, jadi ia terus mencari.</p>`;
  html += `<h3>Penemuan (${inventions.length})</h3><div class="items">${inventions.map((d) => `<span class="item"><span class="dot" style="background:hsl(${d.hue} 55% 55%)"></span>${esc(d.name)} <span class="muted">${esc(describeItem(d))} · t${d.tier}</span></span>`).join('') || '<span class="muted">belum ada; Inti perlu bereksperimen</span>'}</div>`;
  for (const g of groups) {
    const fs = facts.filter((f) => f.kind === g).reverse();
    if (!fs.length) continue;
    html += `<h3>${KIND_LABEL[g]} (${fs.length})</h3><ul class="facts">${fs.slice(0, g === 'gagal' ? 12 : 60).map((f) => `<li><span class="k">H${f.day}</span><span>${esc(f.text)} <span class="muted">· ${esc(f.by)}</span></span></li>`).join('')}</ul>`;
  }
  return html;
}

function hl(line: string): string {
  return esc(line)
    .replace(/\b(JIKA|MAKA|DAN|selalu)\b/g, '<span class="kw">$1</span>')
    .replace(/(MAKA<\/span> )(.+)$/, '$1<span class="act">$2</span>')
    .replace(/(&lt;|&gt;) (\d+)/g, '$1 <span class="num">$2</span>');
}
function codeBlock(p: Program, base?: Program): string {
  const baseSet = new Set(base ? base.rules.map(printRule) : []);
  if (!p.rules.length) return '<div class="code"><span class="muted"># kosong: semua keputusan dari pengalaman</span></div>';
  return `<div class="code">${p.rules.map((r, i) => {
    const t = printRule(r);
    const added = base && !baseSet.has(t);
    return `<span class="${added ? 'add' : ''}"><span class="ln">${String(i + 1).padStart(2, ' ')}  </span>${hl(t)}</span>`;
  }).join('\n')}</div>`;
}

function viewKode(): string {
  const a = selAgent();
  const m = a.mind;
  const c = core(s);
  let html = who();
  html += `<h3>Kode terbaik · v${m.champion.version} <span class="muted">(nilai ${m.champion.fitness.toFixed(2)}, oleh ${esc(m.champion.author)})</span></h3>${codeBlock(m.champion)}`;
  if (m.epoch.trial) html += `<h3>Sedang diuji</h3><p class="muted" style="margin:0 0 6px">${esc(m.epoch.why)}. Baris hijau adalah yang baru.</p>${codeBlock(m.program, m.champion)}`;
  html += `<p class="muted">Aturan dibaca dari atas. Aturan pertama yang cocok dijalankan; kalau tidak ada yang cocok, Inti memakai nilai dari pengalaman (Q-learning) dan rasa ingin tahu. Tiap setengah hari ia menguji versi baru dan hanya menyimpannya kalau hasilnya lebih baik.</p>`;
  html += `<h3>Sejarah versi</h3><ul class="log">${[...c.mind.history].reverse().slice(0, 12).map((h) => `<li><time>H${h.day}</time><b>v${h.v}</b> · ${esc(h.why)} <span class="muted">(${esc(h.by)})</span></li>`).join('')}</ul>`;
  html += `<h3>Ajari Inti</h3><p class="muted" style="margin:0 0 6px">Tulis aturan dengan format <code>JIKA kenyang &lt; 40 DAN malam &gt; 0 MAKA makan</code>. Sensor: kenyang tenaga kayu batu serat buah jam malam ilmu. Aksi: makan, tidur, jelajah, kumpul pohon/batu/serat/buah/liat/kristal, eksperimen, buat, bangun, simpan, tanam, baca.</p>
  <textarea id="teach" spellcheck="false">${esc(c.mind.champion.rules.map(printRule).join('\n'))}</textarea>
  <div id="teach-err" class="err"></div>
  <div style="display:flex;gap:8px;margin-top:8px"><button class="btn" id="teach-go">Ajarkan</button><button class="btn ghost" id="teach-reset">Kembalikan</button></div>`;
  return html;
}

function viewJurnal(): string {
  return `<ul class="log">${[...s.log].reverse().slice(0, 150).map((l) => `<li><time>H${Math.floor(l.t / 2400) + 1} ${clock(l.t)}</time><b>${esc(l.who)}</b> ${esc(l.text)}</li>`).join('')}</ul>`;
}

function viewDunia(): string {
  const seen = s.world.seen.filter(Boolean).length;
  const built = s.world.st.filter(Boolean).length;
  return `<div class="grid2">
    <div class="stat"><span class="muted">Peta dijelajahi</span><b>${Math.round((seen / (W * H)) * 100)}%</b></div>
    <div class="stat"><span class="muted">Bangunan</span><b>${built}</b></div>
    <div class="stat"><span class="muted">Eksperimen</span><b>${s.stats.experiments}</b></div>
    <div class="stat"><span class="muted">Benda ditemukan</span><b>${Object.keys(s.items).length - 6}</b></div>
    <div class="stat"><span class="muted">Membelah / menyatu</span><b>${s.stats.splits} / ${s.stats.merges}</b></div>
    <div class="stat"><span class="muted">Rancangan rumah</span><b>rev ${s.bp.rev}</b></div>
  </div>
  <h3>Tentang</h3>
  <div class="note">Inti tidak diberi tahu apa pun. Ia belajar dari hadiah (kenyang, tenaga, ilmu baru, bangunan), mencari ilmu karena penasaran, dan menemukan benda lewat alkimia yang dibuat acak dari seed dunia, jadi tiap dunia berbeda dan pohon penemuannya tidak punya ujung. Kodenya ditulis dalam IntiScript dan dijalankan dengan aman di dalam game.</div>
  <h3>Dunia</h3>
  <p class="muted">Seed ${s.seed} · tersimpan otomatis di perangkat ini.</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="w-new">Dunia baru</button><button class="btn ghost" id="w-save">Simpan sekarang</button></div>`;
}

function bindSheet() {
  document.querySelectorAll<HTMLElement>('[data-who]').forEach((b) => (b.onclick = () => { selected = Number(b.dataset.who); setFollow(true); refresh(true); }));
  const ta = document.getElementById('teach') as HTMLTextAreaElement | null;
  if (ta) {
    ta.onfocus = () => (editing = true);
    ta.onblur = () => (editing = false);
    $('teach-go').onclick = () => {
      const { rules, errors } = parseProgram(ta.value);
      if (errors.length) { $('teach-err').textContent = errors.join(' · '); return; }
      teach(s, { version: 0, rules, fitness: 0, runs: 0, author: 'kamu' });
      editing = false; refresh(true);
    };
    $('teach-reset').onclick = () => { ta.value = core(s).mind.champion.rules.map(printRule).join('\n'); };
  }
  const nw = document.getElementById('w-new');
  if (nw) nw.onclick = () => { if (confirm('Mulai dunia baru? Inti yang sekarang akan hilang.')) { s = newGame(); selected = core(s).id; lastEntry = s.log[s.log.length - 1]; save(); setFollow(true); refresh(true); } };
  const sv = document.getElementById('w-save');
  if (sv) sv.onclick = () => { save(); sv.textContent = 'Tersimpan ✓'; };
}

// ───────────── loop
let acc = 0, last = performance.now(), lastSave = performance.now();
function frame(now: number) {
  const dt = Math.min(100, now - last); last = now;
  acc += (dt / 1000) * 20 * speed;
  let n = 0;
  while (acc >= 1 && n < 2000) { step(s); acc -= 1; n++; }
  if (n >= 2000) acc = 0;
  if (!s.agents.some((a) => a.id === selected)) selected = core(s).id;
  if (follow) {
    const a = selAgent();
    cam.x += (a.x - cam.x) * 0.12; cam.y += (a.y - cam.y) * 0.12;
    clampCam();
  }
  draw(dctx, s, cam, vw, vh, selected, now);
  hud(); toasts(); refresh();
  if (now - lastSave > 15000) { save(); lastSave = now; }
  requestAnimationFrame(frame);
}

// render.ts sets its own transforms; scale them by devicePixelRatio
function withDpr(c: CanvasRenderingContext2D): CanvasRenderingContext2D {
  const orig = c.setTransform.bind(c) as (a: number, b: number, cc: number, d: number, e: number, f: number) => void;
  (c as any).setTransform = (a: number, b: number, cc: number, d: number, e: number, f: number) => orig(a * dpr, b * dpr, cc * dpr, d * dpr, e * dpr, f * dpr);
  return c;
}

const dctx = withDpr(ctx);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
window.addEventListener('pagehide', save);
setFollow(true);
requestAnimationFrame(frame);
