import './styles.css';
import { draw, TILE, type Camera } from './render';
import { H, OBJ_NAME, OBJ_YIELD, W, idx, inb } from './sim/world';
import { animalAt, traits, PRODUCT } from './sim/fauna';
import {
  STRUCT_NAME, canSplit, core, dayOf, deserialize, devices, hour, newGame, recall, serialize, split, step, taskLabel, teach,
  type Agent, type State,
} from './sim/sim';
import { describe as describeItem, deviceText, propText } from './sim/items';
import { PARAMS, parseProgram, printExpr, printProgram, printRule, type Expr, type Program, type Rule } from './sim/dsl';

const SAVE_KEY = 'inti.save.v3';
const PREF_KEY = 'inti.prefs.v1';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const prefs = loadPrefs();
let s: State = load() || newGame();
let speed = prefs.speed;
let paused = false;
let selected: number | null = core(s).id;
let follow = true;
let tab = 'pikiran';
let ilmuView = 'penemuan';
let logView = 'penting';
const cam: Camera = { x: core(s).x, y: core(s).y, z: window.innerWidth < 500 ? 1.5 : 1.8 };

function loadPrefs(): { speed: number; news: 'penting' | 'semua' | 'mati' } {
  try { return { speed: 1, news: 'penting', ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { return { speed: 1, news: 'penting' }; }
}
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs, speed })); } catch { /* ignore */ } }
function load(): State | null {
  try { const t = localStorage.getItem(SAVE_KEY); return t ? deserialize(t) : null; } catch { return null; }
}
function save() { try { localStorage.setItem(SAVE_KEY, serialize(s)); } catch { /* storage full or blocked */ } }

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

function clampCam() {
  cam.z = Math.max(0.6, Math.min(3, cam.z));
  const ts = TILE * cam.z, hw = vw / 2 / ts, hh = vh / 2 / ts;
  cam.x = W > hw * 2 ? Math.max(hw, Math.min(W - hw, cam.x)) : W / 2;
  cam.y = H > hh * 2 ? Math.max(hh - 2, Math.min(H - hh + 4, cam.y)) : H / 2;
}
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
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) moved = true;
    if (moved) { cam.x -= dx / (TILE * cam.z); cam.y -= dy / (TILE * cam.z); setFollow(false); }
  }
  clampCam();
});
canvas.addEventListener('pointerup', (e) => {
  pointers.delete(e.pointerId);
  if (!moved && pointers.size === 0 && performance.now() - downAt.t < 400) tap(e.clientX, e.clientY);
});
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.z *= e.deltaY < 0 ? 1.1 : 0.9; clampCam(); }, { passive: false });

function tap(px: number, py: number) {
  const p = toWorld(px, py);
  let best: Agent | null = null, bd = 1.1;
  for (const a of s.agents) { const d = Math.hypot(a.x - p.x, a.y - p.y); if (d < bd) { bd = d; best = a; } }
  if (best) { selected = best.id; setFollow(true); hideInfo(); return; }
  if (!$('sheet').classList.contains('hidden')) { closeSheet(); return; }
  showInfo(p.x, p.y);
}

// ───────────── tap anything: what is it, and what does Inti know about it?
function showInfo(x: number, y: number) {
  const c = core(s);
  const F = c.mind.facts;
  const cx = Math.floor(x), cy = Math.floor(y);
  if (!inb(cx, cy)) return hideInfo();
  const i = idx(cx, cy);
  let title = '', lines: string[] = [];
  const an = animalAt(s.fauna, x, y, 0.8);
  if (!s.world.seen[i]) { title = 'Belum dijelajahi'; lines = ['Inti belum pernah melihat tempat ini.']; }
  else if (an) {
    const sp = s.fauna.species[an.sp];
    title = `${sp?.name ?? 'Hewan'}${an.tame ? ' (jinak)' : ''}`;
    lines.push(cap(traits(an.g).join(', ')) + '.');
    if (sp?.parent) lines.push(`${sp.bred ? 'Ras ciptaan' : 'Spesies hasil evolusi'}, keturunan ${s.fauna.species[sp.parent]?.name ?? '?'}.`);
    lines.push(`Sedang ${({ jalan: 'berkeliaran', lari: 'melarikan diri', serang: 'menyerang', ikut: 'mengikuti pemiliknya', terjerat: 'terjerat' } as const)[an.mood]}. Umur ${Math.floor(an.age / 2400)} hari.`);
    const st = c.mind.hunt[an.sp];
    if (st) lines.push('Catatan berburu Inti: ' + Object.entries(st).map(([m, r]) => `${m.startsWith('senjata:') ? s.items[m.slice(8)]?.name : m} ${r.w}/${r.n}`).join(', ') + '.');
    else if (!an.tame) lines.push('Inti belum pernah memburu hewan ini.');
    if (an.g.product > 0.45) lines.push(F[`produk:${an.sp}`] ? `Menghasilkan ${PRODUCT[an.g.ptype]} di kandang.` : 'Mungkin berguna kalau diternak.');
  } else {
    const st = s.world.st[i], o = s.world.obj[i], g = s.world.ground[i];
    if (st) {
      if (st.t === 'device') { const d = s.items[st.mat]; title = d?.name ?? 'Ciptaan'; lines.push(`Ciptaan Inti yang dipasang: ${d ? deviceText(d) : ''}.`); if (d) lines.push(cap(propText(d)) + '.'); }
      else { title = cap(STRUCT_NAME[st.t]); lines.push(st.t === 'wall' ? `Dibangun dari ${s.items[st.mat]?.name ?? st.mat}.` : st.t === 'farm' ? (st.crop < 0 ? 'Kosong, menunggu ditanami.' : st.crop >= 1 ? 'Siap panen.' : `Tumbuh ${Math.round(st.crop * 100)}%.`) : 'Bagian dari rumah yang dirancang Inti.'); }
    } else if (o) {
      title = cap(OBJ_NAME[o.t] === 'buah' ? 'semak buah' : OBJ_NAME[o.t] === 'serat' ? 'rumput serat' : OBJ_NAME[o.t]);
      lines.push(`Sisa ${o.amt}.`);
      lines.push(F[`hasil:${o.t}`] ? `Inti tahu ini menghasilkan ${s.items[OBJ_YIELD[o.t]].name}.` : 'Inti belum tahu kegunaannya.');
    } else { title = g === 2 ? 'Air' : g === 1 ? 'Pasir' : 'Rumput'; lines.push(g === 2 ? 'Tidak bisa diseberangi.' : 'Tanah kosong.'); }
  }
  const el = $('info');
  el.innerHTML = `<div class="info-head"><b>${esc(title)}</b><button id="info-x" aria-label="Tutup">✕</button></div>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}`;
  el.classList.remove('hidden');
  $('info-x').onclick = hideInfo;
  clearTimeout(infoTimer);
  infoTimer = window.setTimeout(hideInfo, 9000);
}
let infoTimer = 0;
function hideInfo() { $('info').classList.add('hidden'); }

// ───────────── top bar, fabs
const SPEEDS = [1, 3, 10, 30];
function renderPlay() {
  $('b-pause').textContent = paused ? '▶' : '⏸';
  $('b-speed').textContent = `${speed}×`;
}
$('b-pause').onclick = () => { paused = !paused; renderPlay(); };
$('b-speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] || 1; paused = false; savePrefs(); renderPlay(); };
if (!SPEEDS.includes(speed)) speed = 1;
renderPlay();
function setFollow(v: boolean) { follow = v; $('b-follow').classList.toggle('on', v); }
$('b-follow').onclick = () => { if (!s.agents.some((a) => a.id === selected)) selected = core(s).id; setFollow(true); };
$('b-zin').onclick = () => { cam.z *= 1.25; clampCam(); };
$('b-zout').onclick = () => { cam.z /= 1.25; clampCam(); };

// ───────────── bottom dock
$('card').onclick = () => openSheet('pikiran');
$('nav').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  const t = b.dataset.t!;
  if (!$('sheet').classList.contains('hidden') && tab === t) closeSheet(); else openSheet(t);
});
const TITLES: Record<string, string> = { pikiran: 'Pikiran', kode: 'Kode buatan Inti', ilmu: 'Ilmu', jurnal: 'Jurnal', dunia: 'Dunia & pengaturan' };
function openSheet(t: string) {
  tab = t;
  $('sheet').classList.remove('hidden');
  document.body.classList.add('sheet-open');
  $('sheet-title').textContent = TITLES[t];
  $('nav').querySelectorAll('button').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.t === t));
  refresh(true);
}
function closeSheet() {
  $('sheet').classList.add('hidden');
  $('sheet').classList.remove('full');
  document.body.classList.remove('sheet-open');
  $('nav').querySelectorAll('button').forEach((x) => x.classList.remove('on'));
  editing = false;
}
$('b-close').onclick = closeSheet;

// drag the handle: up = full height, down = close
let dragY: number | null = null;
$('handle').addEventListener('pointerdown', (e) => { dragY = e.clientY; $('handle').setPointerCapture(e.pointerId); });
$('handle').addEventListener('pointerup', (e) => {
  if (dragY === null) return;
  const dy = e.clientY - dragY; dragY = null;
  const sh = $('sheet');
  if (dy < -30) sh.classList.add('full');
  else if (dy > 30) { if (sh.classList.contains('full')) sh.classList.remove('full'); else closeSheet(); }
  else sh.classList.toggle('full');
});

// ───────────── news line (one at a time, calm)
const IMPORTANT = new Set(['split', 'merge', 'code', 'house', 'create', 'big']);
let lastEntry = s.log[s.log.length - 1];
let newsUntil = 0;
const newsQueue: { who: string; text: string; kind: string }[] = [];
function news(now: number) {
  const at = lastEntry ? s.log.lastIndexOf(lastEntry) : -1;
  const fresh = at >= 0 ? s.log.slice(at + 1) : [];
  lastEntry = s.log[s.log.length - 1];
  if (prefs.news !== 'mati') for (const l of fresh) if (prefs.news === 'semua' || IMPORTANT.has(l.kind)) newsQueue.push(l);
  if (newsQueue.length > 3) newsQueue.splice(0, newsQueue.length - 3);
  const el = $('news');
  if (now > newsUntil) {
    const n = newsQueue.shift();
    if (n) {
      el.className = n.kind;
      el.innerHTML = `<b>${esc(n.who)}</b> · ${esc(n.text)}`;
      newsUntil = now + 4500;
    } else el.classList.add('hidden');
  }
}
$('news').onclick = () => { newsUntil = 0; $('news').classList.add('hidden'); openSheet('jurnal'); };

const clock = (t: number) => { const h = hour({ tick: t } as State); return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; };

function selAgent(): Agent { return s.agents.find((a) => a.id === selected) || core(s); }
const color = (a: Agent) => `hsl(${a.hue} 72% 52%)`;

function dock() {
  $('day').textContent = `Hari ${dayOf(s)}`;
  $('time').textContent = clock(s.tick);
  const a = selAgent();
  $('cd-dot').style.background = `radial-gradient(circle at 50% 50%, #fff 0 22%, ${color(a)} 24%)`;
  $('cd-name').textContent = a.name;
  const c = core(s);
  $('cd-meta').textContent = `${a.clone ? a.role : `${Object.keys(c.mind.facts).length} ilmu · kode v${c.mind.champion.version}`}${s.agents.length > 1 ? ` · ${s.agents.length} diri` : ''}`;
  $('cd-doing').textContent = `${cap(taskLabel(a))}${a.task?.why ? ` · ${a.task.why}` : ''}`;
  $('cd-k').style.cssText = `--v:${a.kenyang}%;--c:#f97366`;
  $('cd-t').style.cssText = `--v:${a.tenaga}%;--c:#60a5fa`;
}
const cap = (x: string) => x ? x[0].toUpperCase() + x.slice(1) : x;

// ───────────── sheet content
let lastRender = 0;
let editing = false;
function refresh(force = false) {
  if ($('sheet').classList.contains('hidden')) return;
  const now = performance.now();
  if (!force && now - lastRender < 700) return;
  if (editing && !force) return;
  if (!force && (tab === 'dunia')) return;
  lastRender = now;
  const body = $('body');
  const keep = body.scrollTop;
  body.innerHTML = tab === 'pikiran' ? viewPikiran() : tab === 'ilmu' ? viewIlmu() : tab === 'kode' ? viewKode() : tab === 'jurnal' ? viewJurnal() : viewDunia();
  body.scrollTop = force ? 0 : keep;
  bindSheet();
}

function who(): string {
  if (s.agents.length < 2) return '';
  return `<div class="who">${s.agents.map((a) => `<button data-who="${a.id}" class="${a.id === selAgent().id ? 'on' : ''}"><span class="dot" style="background:${color(a)}"></span>${esc(a.name)}</button>`).join('')}</div>`;
}
const meter = (label: string, v: number, c: string) => `<div class="meter"><div class="row"><span>${label}</span><b>${Math.round(v)}</b></div><div class="bar"><i style="width:${v}%;background:${c}"></i></div></div>`;
function itemChip(id: string, n: number) {
  const d = s.items[id];
  if (!d) return '';
  return `<span class="item" title="${esc(propText(d))}"><span class="dot" style="background:hsl(${d.hue} 55% 55%)"></span>${esc(d.name)} ×${n}</span>`;
}

function viewPikiran(): string {
  const a = selAgent();
  const m = a.mind;
  const inv = Object.entries(a.inv).map(([k, n]) => itemChip(k, n)).join('') || '<span class="muted">Tidak membawa apa-apa.</span>';
  const chest = Object.entries(s.chest).map(([k, n]) => itemChip(k, n)).join('') || '<span class="muted">Kosong.</span>';
  return `${who()}
  <div class="box"><div class="muted">${a.clone ? `Klon ${esc(a.role || '')}, akan menyatu kembali sore nanti` : 'Inti utama'}</div>
  <p style="font-size:16px;margin:4px 0 2px"><b>${esc(cap(taskLabel(a)))}</b></p>
  <div class="muted">${a.task?.why ? `Alasan: ${esc(a.task.why)}` : ''}</div></div>
  ${meter('Kenyang', a.kenyang, '#f97366')}${meter('Tenaga', a.tenaga, '#60a5fa')}
  <div class="grid2">
    <div class="stat"><span>Ilmu</span><b>${Object.keys(m.facts).length}</b></div>
    <div class="stat"><span>Kode</span><b>v${m.champion.version}${m.epoch.trial ? ' <span class="muted">+ uji</span>' : ''}</b></div>
    <div class="stat"><span>Keputusan diambil</span><b>${m.decisions}</b></div>
    <div class="stat"><span>Hadiah terakhir</span><b>${a.lastR >= 0 ? '+' : ''}${a.lastR.toFixed(2)}</b></div>
  </div>
  <div class="actions">
    <button class="btn" id="b-split" ${canSplit(s) ? '' : 'disabled'}>✂️ Belah diri</button>
    <button class="btn ghost" id="b-merge" ${s.agents.length > 1 ? '' : 'disabled'}>🫂 Satukan semua</button>
  </div>
  <p class="muted">Inti juga membelah dan menyatu sendiri kalau ia merasa perlu.</p>
  <h3>Dibawa</h3><div class="items">${inv}</div>
  <h3>Simpanan rumah</h3><div class="items">${chest}</div>`;
}

const KIND_LABEL: Record<string, string> = { buru: 'Berburu', ternak: 'Ternak', hewan: 'Hewan', resep: 'Resep', cipta: 'Ciptaan', alam: 'Alam', alat: 'Alat', rumah: 'Rumah', kode: 'Kode', diri: 'Diri', peta: 'Peta', gagal: 'Gagal' };
function viewIlmu(): string {
  const c = core(s);
  const facts = Object.values(c.mind.facts).filter((f) => !f.id.startsWith('punya:'));
  const inventions = Object.values(s.items).filter((d) => !d.base && Object.values(c.mind.tried).includes(d.id));
  const seg = `<div class="seg">${['penemuan', 'hewan', 'fakta', 'gagal'].map((v) => `<button data-iv="${v}" class="${ilmuView === v ? 'on' : ''}">${{ penemuan: `Penemuan (${inventions.length})`, hewan: 'Hewan', fakta: 'Fakta', gagal: 'Gagal' }[v as 'penemuan']}</button>`).join('')}</div>`;
  if (ilmuView === 'hewan') {
    const sps = Object.values(s.fauna.species);
    const known = sps.filter((sp) => c.mind.facts[`lihat-hewan:${sp.id}`] || sp.bred);
    if (!known.length) return seg + '<p class="muted">Inti belum melihat hewan apa pun.</p>';
    return seg + `<p class="muted" style="margin-top:0">Spesies muncul dan berubah sendiri: setiap kelahiran mewarisi gen induknya dengan sedikit mutasi.</p><ul class="list">${known.map((sp) => {
      const pop = s.fauna.animals.filter((a) => a.sp === sp.id);
      const st = c.mind.hunt[sp.id];
      const hunt = st ? Object.entries(st).map(([m, r]) => `${m.startsWith('senjata:') ? s.items[m.slice(8)]?.name : m} ${r.w}/${r.n}`).join(', ') : '';
      return `<li><span class="dot" style="background:hsl(${sp.g.hue} 45% 55%);margin-top:5px"></span><span><b>${esc(sp.name)}</b> <span class="muted">· ${pop.length} ekor${pop.some((a) => a.tame) ? `, ${pop.filter((a) => a.tame).length} jinak` : ''}</span><br>${esc(traits(sp.g).join(', '))}<br><span class="muted">${sp.parent ? `${sp.bred ? 'Ras ciptaan ' + esc(sp.by) : 'Berevolusi di alam'} dari ${esc(s.fauna.species[sp.parent]?.name ?? '?')}, hari ${sp.born}. ` : 'Spesies asli. '}${hunt ? 'Berburu (berhasil/coba): ' + esc(hunt) : ''}</span></span></li>`;
    }).join('')}</ul>`;
  }
  if (ilmuView === 'penemuan') {
    if (!inventions.length) return seg + '<p class="muted">Belum ada. Inti perlu bereksperimen dulu dengan menggabungkan benda.</p>';
    const placed = new Set(devices(s).map((x) => x.d.id));
    return seg + `<ul class="list">${[...inventions].reverse().map((d) => `<li><span class="dot" style="background:hsl(${d.hue} 55% 55%);margin-top:5px"></span><span><b>${esc(d.name)}</b> <span class="muted">· tingkat ${d.tier}${placed.has(d.id) ? ' · terpasang' : ''}</span><br>${esc(describeItem(d))}<br><span class="muted">${esc(propText(d))}${d.from ? ` · dari ${esc(s.items[d.from[0]]?.name ?? '?')} + ${esc(s.items[d.from[1]]?.name ?? '?')}` : ''}</span></span></li>`).join('')}</ul>`;
  }
  const want = ilmuView === 'gagal' ? ['gagal'] : ['cipta', 'buru', 'ternak', 'hewan', 'resep', 'alam', 'alat', 'rumah', 'kode', 'diri', 'peta'];
  let html = seg;
  for (const g of want) {
    const fs = facts.filter((f) => f.kind === g).reverse();
    if (!fs.length) continue;
    if (ilmuView !== 'gagal') html += `<h3>${KIND_LABEL[g]} (${fs.length})</h3>`;
    html += `<ul class="list">${fs.slice(0, 80).map((f) => `<li><span class="tag">H${f.day}</span><span>${esc(f.text)} <span class="muted">· ${esc(f.by)}</span></span></li>`).join('')}</ul>`;
  }
  return html;
}

// plain-language reading of Inti's code
const VAR_SAY: Record<string, string> = { malam: 'sedang malam', terang: 'tempatnya terang', klon: 'jumlah klon', barang: 'barang bawaan', penemuan: 'jumlah penemuan', hari: 'hari ke' };
function say(e: Expr): string {
  switch (e.k) {
    case 'num': return String(Math.round(e.v * 100) / 100);
    case 'true': return 'selalu';
    case 'var': return VAR_SAY[e.name] ?? e.name.replace(/_/g, ' ');
    case 'not': return `tidak ${say(e.a)}`;
    case 'and': return `${say(e.a)} dan ${say(e.b)}`;
    case 'or': return `${say(e.a)} atau ${say(e.b)}`;
    case 'cmp': return `${say(e.a)} ${e.op === '<' ? 'kurang dari' : 'lebih dari'} ${say(e.b)}`;
    case 'bin': return `(${say(e.a)} ${e.op === '+' ? 'ditambah' : e.op === '-' ? 'dikurangi' : 'dikali'} ${say(e.b)})`;
  }
}
const kw = (code: string) => esc(code).replace(/\b(JIKA|MAKA|DAN|ATAU|BUKAN|KONSEP|RUTIN|ATUR|selalu)\b/g, '<span class="kw">$1</span>');
function ruleCard(r: Rule, p: Program, isNew: boolean): string {
  const rt = p.routines.find((x) => x.name === r.act);
  const act = rt ? `kebiasaan “${rt.name}” (${rt.steps.join(' → ')})` : r.act;
  const when = r.when.k === 'true' ? 'Selalu' : `Kalau ${say(r.when)}`;
  return `<div class="rule${isNew ? ' new' : ''}"><div class="say">${esc(when)} → <b>${esc(act)}</b></div><code>${kw(printRule(r))}</code></div>`;
}
function programView(p: Program, base?: Program): string {
  const baseLines = new Set(base ? printProgram(base).split('\n') : []);
  const isNew = (line: string) => !!base && !baseLines.has(line);
  const params = Object.entries(p.params).filter(([k, v]) => Math.abs(v - (PARAMS[k]?.def ?? v)) > 1e-6);
  let html = '';
  if (params.length) html += `<div class="chipline" style="margin-bottom:8px">${params.map(([k, v]) => `<span class="param" title="ATUR ${k} = ${v}">${esc(PARAMS[k].label)}: <b>${v.toFixed(2)}</b></span>`).join('')}</div>`;
  for (const c of p.concepts) { const line = `KONSEP ${c.name} = ${printExpr(c.expr)}`; html += `<div class="rule${isNew(line) ? ' new' : ''}"><div class="say">Ide “${esc(c.name.replace(/_/g, ' '))}” artinya ${esc(say(c.expr))}</div><code>${kw(line)}</code></div>`; }
  html += p.rules.map((r) => ruleCard(r, p, isNew(printRule(r)))).join('');
  if (!p.rules.length) html += '<p class="muted">Kosong: semua keputusan dari pengalaman.</p>';
  return `<div class="stack">${html}</div>`;
}

function viewKode(): string {
  const a = selAgent();
  const m = a.mind;
  const c = core(s);
  let html = who();
  html += `<p class="muted" style="margin-top:0">Ini kode yang ditulis Inti sendiri. Aturan dibaca dari atas; kalau tidak ada yang cocok, ia memakai pengalaman dan rasa ingin tahu. Secara berkala ia mencoba versi baru dan hanya menyimpannya kalau hasilnya terbukti lebih baik.</p>`;
  html += `<h3>Yang dipakai sekarang · v${m.champion.version}</h3>${programView(m.champion)}`;
  if (m.epoch.trial) html += `<h3>Sedang diuji</h3><p class="muted" style="margin:0 0 8px">${esc(cap(m.epoch.why))}. Yang hijau adalah bagian baru.</p>${programView(m.program, m.champion)}`;
  html += `<h3>Sejarah perubahan</h3><ul class="list">${[...c.mind.history].reverse().slice(0, 15).map((h) => `<li><span class="tag">v${h.v}</span><span>${esc(cap(h.why))} <span class="muted">· hari ${h.day}, ${esc(h.by)}</span></span></li>`).join('')}</ul>`;
  html += `<details id="teach-box"${editing ? ' open' : ''}><summary>Ajari Inti</summary>
  <p class="muted">Tulis aturanmu. Inti akan mengujinya dan hanya memakainya kalau terbukti lebih baik.</p>
  <textarea id="teach" spellcheck="false" autocapitalize="off">${esc(printProgram(c.mind.champion))}</textarea>
  <div id="teach-msg"></div>
  <div class="actions"><button class="btn" id="teach-go">Ajarkan</button><button class="btn ghost" id="teach-reset">Kembalikan</button></div>
  <p class="muted">Contoh:<br><code>KONSEP lapar = kenyang &lt; 30 DAN buah &lt; 2</code><br><code>RUTIN panen = kumpul buah, simpan</code><br><code>JIKA lapar ATAU BUKAN malam MAKA panen</code><br><code>ATUR penasaran = 1.5</code></p>
  <p class="muted">Yang bisa dibaca: kenyang, tenaga, kayu, batu, serat, buah, liat, kristal, daging, jam, malam, ilmu, klon, warga, hewan, ternak, senjata, barang, penemuan, hari, terang, dan nama benda apa pun yang sudah ditemukan. Aksi baru: buru, jinakkan, ternak.</p></details>`;
  return html;
}

function viewJurnal(): string {
  const seg = `<div class="seg"><button data-lv="penting" class="${logView === 'penting' ? 'on' : ''}">Penting</button><button data-lv="semua" class="${logView === 'semua' ? 'on' : ''}">Semua</button></div>`;
  const rows = [...s.log].reverse().filter((l) => logView === 'semua' || IMPORTANT.has(l.kind) || l.kind === 'learn').slice(0, 150);
  return seg + `<ul class="list">${rows.map((l) => `<li><time>H${Math.floor(l.t / 2400) + 1} ${clock(l.t)}</time><span><b>${esc(l.who)}</b> ${esc(l.text)}</span></li>`).join('')}</ul>`;
}

function viewDunia(): string {
  const seen = s.world.seen.filter(Boolean).length;
  const c = core(s);
  return `<div class="grid2">
    <div class="stat"><span>Peta dijelajahi</span><b>${Math.round((seen / (W * H)) * 100)}%</b></div>
    <div class="stat"><span>Benda ditemukan</span><b>${Object.values(s.items).filter((d) => !d.base).length}</b></div>
    <div class="stat"><span>Ciptaan terpasang</span><b>${devices(s).length}</b></div>
    <div class="stat"><span>Versi kode</span><b>${c.mind.champion.version}</b></div>
    <div class="stat"><span>Konsep & kebiasaan ciptaan</span><b>${c.mind.champion.concepts.length + c.mind.champion.routines.length}</b></div>
    <div class="stat"><span>Membelah / menyatu</span><b>${s.stats.splits} / ${s.stats.merges}</b></div>
    <div class="stat"><span>Berburu / dijinakkan</span><b>${s.stats.hunts} / ${s.stats.tamed}</b></div>
    <div class="stat"><span>Spesies / ras ciptaan</span><b>${Object.keys(s.fauna.species).length} / ${Object.values(s.fauna.species).filter((x) => x.bred).length}</b></div>
    <div class="stat"><span>Warga</span><b>${s.agents.filter((a) => a.resident).length}</b></div>
    <div class="stat"><span>Hewan hidup</span><b>${s.fauna.animals.length}</b></div>
  </div>
  <h3>Notifikasi</h3>
  <div class="seg">${(['penting', 'semua', 'mati'] as const).map((v) => `<button data-nv="${v}" class="${prefs.news === v ? 'on' : ''}">${{ penting: 'Penting saja', semua: 'Semua', mati: 'Mati' }[v]}</button>`).join('')}</div>
  <h3>Cara Inti berkembang</h3>
  <div class="note">Inti tidak diberi tahu apa pun. Ia belajar dari hadiah (kenyang, tenaga, ilmu baru, bangunan), menemukan benda baru yang sifatnya muncul dari campuran bahan, memasang ciptaannya di dunia, menciptakan konsep dan kebiasaan baru, dan mengubah parameter otaknya sendiri. Semua perubahan diuji dulu, dan hanya yang terbukti lebih baik yang disimpan. Semuanya berjalan offline di HP.</div>
  <h3>Dunia</h3>
  <p class="muted">Seed ${s.seed}. Tersimpan otomatis di perangkat ini.</p>
  <div class="actions"><button class="btn ghost" id="w-save">Simpan sekarang</button><button class="btn" id="w-new">Dunia baru</button></div>`;
}

function bindSheet() {
  document.querySelectorAll<HTMLElement>('[data-who]').forEach((b) => (b.onclick = () => { selected = Number(b.dataset.who); setFollow(true); refresh(true); }));
  document.querySelectorAll<HTMLElement>('[data-iv]').forEach((b) => (b.onclick = () => { ilmuView = b.dataset.iv!; refresh(true); }));
  document.querySelectorAll<HTMLElement>('[data-lv]').forEach((b) => (b.onclick = () => { logView = b.dataset.lv!; refresh(true); }));
  document.querySelectorAll<HTMLElement>('[data-nv]').forEach((b) => (b.onclick = () => { prefs.news = b.dataset.nv as typeof prefs.news; savePrefs(); refresh(true); }));
  const bs = document.getElementById('b-split');
  if (bs) bs.onclick = () => { const c = split(s, true); if (c) { selected = c.id; setFollow(true); } refresh(true); };
  const bm = document.getElementById('b-merge');
  if (bm) bm.onclick = () => { recall(s); refresh(true); };
  const box = document.getElementById('teach-box') as HTMLDetailsElement | null;
  if (box) box.ontoggle = () => { editing = box.open; };
  const ta = document.getElementById('teach') as HTMLTextAreaElement | null;
  if (ta) {
    $('teach-go').onclick = () => {
      const { prog, errors } = parseProgram(ta.value);
      const msg = $('teach-msg');
      if (errors.length) { msg.className = 'err'; msg.textContent = errors.join(' · '); return; }
      teach(s, prog);
      msg.className = 'ok'; msg.textContent = 'Diterima. Inti akan mengujinya sekarang.';
    };
    $('teach-reset').onclick = () => { ta.value = printProgram(core(s).mind.champion); };
  }
  const nw = document.getElementById('w-new');
  if (nw) nw.onclick = () => {
    if (nw.dataset.sure !== '1') { nw.dataset.sure = '1'; nw.textContent = 'Yakin? Tekan lagi'; return; }
    s = newGame(); selected = core(s).id; lastEntry = s.log[s.log.length - 1]; save(); setFollow(true); closeSheet();
  };
  const sv = document.getElementById('w-save');
  if (sv) sv.onclick = () => { save(); sv.textContent = 'Tersimpan ✓'; };
}

// ───────────── loop
// render.ts sets its own transforms; scale them by devicePixelRatio
const dctx = ((c: CanvasRenderingContext2D) => {
  const orig = c.setTransform.bind(c) as (a: number, b: number, cc: number, d: number, e: number, f: number) => void;
  (c as any).setTransform = (a: number, b: number, cc: number, d: number, e: number, f: number) => orig(a * dpr, b * dpr, cc * dpr, d * dpr, e * dpr, f * dpr);
  return c;
})(ctx);

let acc = 0, last = performance.now(), lastSave = performance.now(), lastDock = 0;
let lastErr = 0;
function frame(now: number) {
  // never let one error stop the game: report it and keep running
  try { tick(now); } catch (e) {
    console.error(e);
    if (now - lastErr > 10000) { lastErr = now; showError(e); }
  }
  requestAnimationFrame(frame);
}
function showError(e: unknown) {
  const el = document.getElementById('news');
  if (!el) return;
  el.textContent = `⚠️ Ada error, game tetap jalan: ${String((e as Error)?.message ?? e).slice(0, 90)}`;
  el.className = ''; el.classList.remove('hidden');
}
function tick(now: number) {
  const dt = Math.min(100, now - last); last = now;
  if (!paused) acc += (dt / 1000) * 20 * speed;
  let n = 0;
  while (acc >= 1 && n < 1500) { step(s); acc -= 1; n++; }
  if (n >= 1500) acc = 0;
  if (!s.agents.some((a) => a.id === selected)) selected = core(s).id;
  if (follow) {
    const a = selAgent();
    const off = document.body.classList.contains('sheet-open') && vw < 760 ? (0.3 * vh) / (TILE * cam.z) : 1.5;
    cam.x += (a.x - cam.x) * 0.08; cam.y += (a.y + off - cam.y) * 0.08;
    clampCam();
  }
  draw(dctx, s, cam, vw, vh, selected, now);
  if (now - lastDock > 200) { dock(); lastDock = now; }
  news(now); refresh();
  if (now - lastSave > 15000) { save(); lastSave = now; }
}

document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
window.addEventListener('pagehide', save);
clampCam();
requestAnimationFrame(frame);
