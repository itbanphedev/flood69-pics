const $ = id => document.getElementById(id);
let db, houses = [], photos = [], cur = null, filter = 'all', mode = 'all', toast = '', toastTimer, pos = null, watch = null, stream = null, sending = false, note = '', urls = [];
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { return ''; } };
let code = '';
const device = () => { let d = store('dev'); if (!d) { d = uid() + uid(); store('dev', d); } return d; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const ICONS = {"camera": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" > <path d=\"M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z\" /> <circle cx=\"12\" cy=\"13\" r=\"3\" /> </svg> ", "trash-2": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" > <path d=\"M3 6h18\" /> <path d=\"M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6\" /> <path d=\"M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2\" /> <line x1=\"10\" x2=\"10\" y1=\"11\" y2=\"17\" /> <line x1=\"14\" x2=\"14\" y1=\"11\" y2=\"17\" /> </svg> "};
const icon = (cls, name) => { const b = el('button', cls); b.innerHTML = ICONS[name]; return b; };
const warn = text => Swal.fire({ text, icon: 'warning', confirmButtonText: 'ตกลง', confirmButtonColor: '#3b2fc9', heightAuto: false });
const ask = async title => (await Swal.fire({ title, icon: 'question', showCancelButton: true, confirmButtonText: 'ลบ', cancelButtonText: 'ยกเลิก', confirmButtonColor: '#d12f2f', reverseButtons: true, heightAuto: false })).isConfirmed;
const animate = () => { $('houses').classList.add('anim'); setTimeout(() => $('houses').classList.remove('anim'), 700); };
const spin = text => { const d = el('div', 'wait'); d.append(el('i', 'spin'), el('span', '', text)); return d; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const all = s => req(db.transaction(s).objectStore(s).getAll());
const write = (s, fn) => new Promise((ok, no) => {
  const t = db.transaction(s, 'readwrite'); fn(t.objectStore(s));
  t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
});
function startGps() {
  pos = null;
  if (watch === null && navigator.geolocation)
    watch = navigator.geolocation.watchPosition(p => pos = p, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
}
function stopGps() { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; }

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw new Error('แปลงรูปไม่สำเร็จ');
    return await blob.arrayBuffer();
  } finally { URL.revokeObjectURL(url); }
}

const toBase64 = buf => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(r.error);
  r.readAsDataURL(new Blob([buf]));
});


async function api(body) {
  let out;
  try { out = await (await fetch(API_URL, { method: 'POST', body: JSON.stringify({ ...body, code, dev: device(), me: store('who') }), signal: AbortSignal.timeout ? AbortSignal.timeout(90000) : undefined })).json(); }
  catch (e) { throw new Error('เชื่อมต่อไม่ได้ จะลองใหม่เมื่อมีสัญญาณ'); }
  if (!out.ok && !out.skip) throw new Error(out.message);
  return out;
}

function say(text) {
  toast = text; clearTimeout(toastTimer); render();
  $('bar').animate([{ transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'none' }], 300);
  toastTimer = setTimeout(() => { toast = ''; render(); }, 5000);
}
async function retry() {
  $('retry').disabled = true; say('กำลังตรวจสัญญาณ...'); $('barSpin').hidden = false;
  await new Promise(ok => setTimeout(ok, 800));
  if (!navigator.onLine) say('ยังส่งไม่ได้ เพราะไม่มีสัญญาณ รูปยังอยู่ในเครื่อง ไม่หาย');
  else {
    toast = ''; await send();
    say(note || (photos.length ? 'ยังส่งไม่ครบ กรุณาลองอีกครั้ง' : '✓ ส่งครบแล้ว'));
  }
  $('retry').disabled = false;
}

async function load() { houses = await all('houses'); photos = await all('photos'); render(); }
const pending = id => photos.filter(p => p.houseId === id && !p.cancel);

function render() {
  const n = photos.length, cancels = photos.filter(p => p.cancel).length;
  $('bar').hidden = !n && !note && !toast;
  $('barText').textContent = sending ? (n > cancels ? 'กำลังส่งรูป เหลือ ' + (n - cancels) : 'กำลังยกเลิกรูปที่ลบ') : n ? (n > cancels ? 'รอส่ง ' + (n - cancels) + ' รูป' : 'กำลังยกเลิกรูปที่ลบ') + (note ? ' · ' + note : '') : note;
  if (!navigator.onLine && n) $('barText').textContent = 'ไม่มีสัญญาณ · เก็บไว้ในเครื่อง ' + n + ' รายการ จะส่งเองเมื่อมีเน็ตและเปิดแอปอยู่';
  if (toast) $('barText').textContent = toast;
  $('barSpin').hidden = !sending; $('retry').hidden = sending || !n;
  const q = $('q').value.trim().toLowerCase(), bare = s => String(s).toLowerCase().replace(/\s/g, '');
  // ลำดับผลบ้านเลขที่: ตรงพอดี, เลขย่อย เช่น 38/1, ขึ้นต้นด้วยคำค้น
  const rank = h => { const no = bare(h.no), k = bare(q); return no === k ? 0 : no.startsWith(k + '/') ? 1 : no.startsWith(k) ? 2 : 3; };
  const match = h => !q || (mode === 'no' ? rank(h) < 3 : mode === 'name' ? bare(h.name).includes(bare(q))
    : [h.ref, h.name, 'บ้านเลขที่ ' + h.no, 'หมู่ ' + h.moo].join(' ').toLowerCase().includes(q));
  const rows = houses.filter(h => {
    const has = h.sent || pending(h.id).length;
    return h.srv && (filter === 'all' || (filter === 'done') === !!has) && match(h);
  });
  if (q && mode !== 'name') rows.sort((a, b) => rank(a) - rank(b));
  const mineAll = houses.filter(h => h.srv), done = mineAll.filter(h => h.sent || pending(h.id).length).length;
  const pct = mineAll.length ? Math.floor(done * 100 / mineAll.length) : 0;
  $('pct').textContent = pct + '%'; $('fill').style.width = pct + '%';
  $('progText').textContent = 'มีรูปแล้ว ' + done + ' จาก ' + mineAll.length + ' หลัง';
  $('hello').textContent = store('who') ? 'ผู้สำรวจ: ' + store('who') : '';
  $('houses').replaceChildren(...rows.slice(0, 150).map(h => {
    const w = pending(h.id).length, card = el('div', 'card'), info = el('button', 'info'), cam = icon('camBtn', 'camera');
    const no = el('span', 'no', h.no), txt = el('span', 'txt');
    no.append(el('small', '', 'หมู่ ' + h.moo));
    txt.append(el('b', '', h.name), el('small', '', h.ref), el('span', 'tag' + (w ? ' wait1' : h.sent ? ' ok' : ''), w ? 'รอส่ง ' + w : h.sent ? '✓ ' + h.sent + ' รูป' : 'ยังไม่มีรูป'));
    info.append(no, txt);
    info.onclick = () => open_(h); cam.onclick = () => { open_(h); $('cam').click(); }; cam.setAttribute('aria-label', 'ถ่ายรูปบ้านเลขที่ ' + h.no);
    card.append(info, cam); return card;
  }));
  if (!rows.length) $('houses').append(el('p', '', houses.length ? 'ไม่พบบ้านตามที่ค้นหา' : 'ยังไม่มีรายชื่อบ้าน'));
  if (rows.length > 150) $('houses').append(el('p', '', 'แสดง 150 จาก ' + rows.length + ' หลัง พิมพ์ค้นหาเพื่อดูหลังอื่น'));
}

function renderPending() {
  if (!cur) return;
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('mine').replaceChildren(...pending(cur.id).map(p => {
    const f = el('figure'), img = el('img'), del = icon('del', 'trash-2');
    img.src = URL.createObjectURL(new Blob([p.data], { type: 'image/jpeg' })); urls.push(img.src);
    f.photo = { id: p.id, src: img.src, full: img.src, cap: 'รอส่ง', mine: true }; img.onclick = () => openViewer(p.id);
    del.onclick = async () => {
      if (!await ask('ลบรูปนี้?')) return;
      const now = (await all('photos')).find(x => x.id === p.id);
      if (now && !now.started) await write('photos', s => s.delete(p.id));
      else await write('photos', s => s.put({ ...(now || p), started: true, cancel: true }));
      await load(); renderPending(); send();
    };
    f.append(img, el('figcaption', '', 'รอส่ง'), del); return f;
  }));
}

const drop = id => document.querySelectorAll('[data-id="' + id + '"]').forEach(x => x.remove());
function sentCard(h, p) {
  const f = el('figure'), img = el('img'); f.dataset.id = p.id; img.src = p.src; img.alt = 'ภาพความเสียหาย';
  f.photo = { id: p.id, src: p.src, full: String(p.src).startsWith('blob:') ? p.src : null, cap: (p.by || 'ไม่ระบุชื่อ') + ' · ' + p.time, mine: p.mine };
  img.onclick = () => openViewer(p.id);
  f.append(img, el('figcaption', '', (p.by || 'ไม่ระบุชื่อ') + ' · ' + p.time));
  if (p.mine) {
    const del = icon('del', 'trash-2');
    del.onclick = async () => {
      if (!await ask('ลบรูปนี้ออกจากระบบ?')) return;
      del.disabled = true; del.replaceChildren(el('i', 'spin'));
      try {
        await api({ action: 'delete', req: h.id, photoId: p.id });
        drop(p.id);
        const now = houses.find(x => x.id === h.id);
        if (now) { now.sent = Math.max(0, (now.sent || 0) - 1); await write('houses', s => s.put(now)); await load(); }
      } catch (e) { del.disabled = false; del.innerHTML = ICONS['trash-2']; warn(e.message); }
    };
    f.append(del);
  }
  return f;
}

async function gallery(from) {
  const h = cur, box = $('sent'); nextFrom = null;
  if (!from) box.replaceChildren();
  $('more').replaceChildren(spin('กำลังโหลดรูป...'));
  try {
    const r = await api({ action: 'photos', req: h.id, from });
    if (cur !== h) return;
    r.items.forEach(p => { drop(p.id); box.append(sentCard(h, p)); });
    h.sent = r.total; await write('houses', s => s.put(h));
    const next = from + r.items.length; nextFrom = next < r.total ? next : null; const more = el('button', 'wide', 'ดูเพิ่มเติม');
    more.onclick = () => gallery(next);
    $('more').replaceChildren(...(next < r.total ? [more] : r.total ? [] : [el('p', '', 'ยังไม่มีรูปในระบบ')]));
  } catch (e) {
    if (cur !== h) return;
    const again = el('button', 'wide', 'โหลดรูปไม่ได้ แตะเพื่อลองใหม่'); again.onclick = () => gallery(from);
    $('more').replaceChildren(again);
  }
}
// ===== หน้าดูรูป =====
let nextFrom = null, index = 0, angle = 0, zoom = 1, panX = 0, panY = 0, loadingMore = false;
const figures = () => [...document.querySelectorAll('#mine figure, #sent figure')];
const slides = () => [...$('track').children];
function slide(p) {
  const d = el('div', 'slide'), img = el('img'); d.photo = p; img.draggable = false; img.src = p.full || p.src; img.alt = 'ภาพความเสียหาย';
  d.append(img); if (!p.full) d.append(el('i', 'spin'));
  return d;
}
function openViewer(id) {
  const list = figures().map(f => f.photo);
  history.pushState({ viewer: 1 }, '');
  $('viewer').hidden = false; $('track').replaceChildren(...list.map(slide));
  index = Math.max(0, list.findIndex(p => p.id === id));
  thumbs(); place(false); show(); loadRest();
}
function apply() {
  const d = slides()[index]; if (!d) return;
  const img = d.querySelector('img'), turned = angle % 180 !== 0;
  const k = turned ? Math.min(d.clientWidth / img.clientHeight, d.clientHeight / img.clientWidth) : 1;
  // จำกัดการเลื่อนไม่ให้ภาพหลุดขอบจอ
  const w = (turned ? img.clientHeight : img.clientWidth) * k * zoom, h = (turned ? img.clientWidth : img.clientHeight) * k * zoom;
  const mx = Math.max(0, (w - d.clientWidth) / 2), my = Math.max(0, (h - d.clientHeight) / 2);
  panX = Math.max(-mx, Math.min(mx, panX)); panY = Math.max(-my, Math.min(my, panY));
  img.style.transform = 'translate(' + panX + 'px,' + panY + 'px) rotate(' + angle + 'deg) scale(' + (k * zoom) + ')';
}
function rotate() {
  zoom = 1; panX = panY = 0; apply();
  const d = slides()[index]; $('vsave').hidden = !(angle % 360) || !d.photo.mine;
}
// ซูมโดยให้จุดใต้เมาส์หรือนิ้วอยู่ที่เดิม
function zoomTo(z, x, y) {
  const r = $('track').getBoundingClientRect(), px = x - r.left - r.width / 2, py = y - r.top - r.height / 2;
  z = Math.max(1, Math.min(6, z));
  panX = px - (px - panX) * z / zoom; panY = py - (py - panY) * z / zoom; zoom = z;
  if (zoom === 1) panX = panY = 0;
  apply();
}
const place = smooth => $('track').scrollTo({ left: index * $('track').clientWidth, behavior: smooth ? 'smooth' : 'auto' });
function go(i) {
  const n = Math.max(0, Math.min(slides().length - 1, i)), changed = n !== index;
  index = n; place(true); if (changed) show();
}
function thumbs() {
  $('thumbs').replaceChildren(...slides().map((d, i) => {
    const b = el('button'), img = el('img'); img.src = d.photo.src; img.alt = 'รูปที่ ' + (i + 1);
    b.append(img); b.onclick = () => go(i); return b;
  }));
  mark();
}
function mark() {
  const list = [...$('thumbs').children];
  list.forEach((b, i) => b.classList.toggle('on', i === index));
  if (list[index]) list[index].scrollIntoView({ inline: 'center', block: 'nearest' });
  $('thumbs').hidden = list.length < 2;
  $('vnum').textContent = (index + 1) + ' / ' + slides().length;
  $('prev').disabled = index === 0; $('next').disabled = index === slides().length - 1;
}
// โหลดรูปย่อชุดที่เหลือ เพื่อให้กระโดดไปรูปท้ายๆ ได้
async function loadRest() {
  if (loadingMore) return;
  loadingMore = true;
  while (!$('viewer').hidden && nextFrom !== null) {
    const from = nextFrom; await gallery(from);
    if (nextFrom === from) break;
    const have = new Set(slides().map(x => x.photo.id));
    if (!$('viewer').hidden) { $('track').append(...figures().map(f => f.photo).filter(p => !have.has(p.id)).map(slide)); thumbs(); }
  }
  loadingMore = false;
}
function show() {
  const all_ = slides(), d = all_[index]; if (!d) return;
  $('vcap').textContent = d.photo.cap + (d.photo.mine ? '' : ' · บันทึกการแก้ไขได้เฉพาะผู้ส่ง');
  angle = 0; zoom = 1; panX = panY = 0; all_.forEach(x => x.querySelector('img').style.transform = ''); $('vsave').hidden = true;
  [d, all_[index + 1], all_[index - 1]].forEach(loadFull);
  mark();
}
async function loadFull(d) {
  const p = d && d.photo; if (!p || p.full || d.busy) return;
  d.busy = true;
  try {
    p.full = (await api({ action: 'photo', req: cur.id, photoId: p.id })).src;
    const img = d.querySelector('img'); img.src = p.full; await img.decode();
    d.querySelector('.spin').remove();
  } catch (e) { d.busy = false; if (slides()[index] === d) $('vcap').textContent = 'โหลดรูปเต็มไม่ได้ ปัดกลับมาเพื่อลองใหม่'; }
}
async function saveRotation() {
  const d = slides()[index], p = d.photo, img = d.querySelector('img'), deg = angle % 360, house = cur;
  if (!p.full) return warn('รอให้รูปโหลดเสร็จก่อน');
  $('vsave').disabled = true; $('vsave').replaceChildren(el('i', 'spin'));
  try {
    await img.decode();
    const c = document.createElement('canvas'), w = img.naturalWidth, h = img.naturalHeight;
    c.width = deg % 180 ? h : w; c.height = deg % 180 ? w : h;
    const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(img, -w / 2, -h / 2);
    const data = await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer();
    const rec = (await all('photos')).find(r => r.id === p.id);
    let id = p.id;
    if (rec && !rec.started) await write('photos', s => s.put({ ...rec, data }));
    else if (rec) {   // เริ่มส่งไปแล้ว: ยกเลิกรูปเดิม แล้วส่งรูปใหม่แทน
      id = uid();
      await write('photos', s => { s.put({ ...rec, cancel: true }); s.put({ ...rec, id, data, started: false }); });
    } else await api({ action: 'replace', req: house.id, photoId: p.id, data: await toBase64(data) });
    const url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    figures().filter(f => f.photo.id === p.id).forEach(f => { f.photo.src = f.photo.full = url; f.querySelector('img').src = url; });
    Object.assign(p, { id, src: url, full: url }); img.src = url; await img.decode(); thumbs();
    angle = 0; rotate();
    await load(); renderPending(); send();
    $('vcap').textContent = '✓ บันทึกแล้ว';
  } catch (e) { warn(e.message); }
  $('vsave').disabled = false; $('vsave').textContent = 'บันทึกภาพ';
}
$('vrot').onclick = () => { angle += 90; rotate(); };
$('vsave').onclick = saveRotation;
$('vclose').onclick = () => history.back();
$('prev').onclick = () => go(index - 1); $('next').onclick = () => go(index + 1);
addEventListener('keydown', e => {
  if ($('viewer').hidden) return;
  if (e.key === 'ArrowLeft') go(index - 1); else if (e.key === 'ArrowRight') go(index + 1); else if (e.key === 'Escape') history.back();
});
addEventListener('resize', () => { if (!$('viewer').hidden) { place(false); apply(); } });
$('track').addEventListener('wheel', e => { e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY); }, { passive: false });

// ลาก ปัด บีบสองนิ้ว และแตะสองครั้ง ใช้ได้ทั้งเมาส์และนิ้ว
const touches = new Map();
let start_ = null, pinch = null, lastTap = 0, pinched = false;
const spread = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
const smooth = on => { const d = slides()[index]; if (d) d.querySelector('img').style.transition = on ? '' : 'none'; };
$('track').onpointerdown = e => {
  if (e.button > 0) return;
  $('track').setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); smooth(false);
  if (touches.size === 1) { start_ = { x: e.clientX, y: e.clientY }; pinched = false; }
  else if (touches.size === 2) { pinch = spread(); pinched = true; place(false); }
};
$('track').onpointermove = e => {
  const old = touches.get(e.pointerId); if (!old) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2) {
    const now = spread();
    panX += now.x - pinch.x; panY += now.y - pinch.y;
    zoomTo(zoom * now.d / (pinch.d || 1), now.x, now.y); pinch = now;
  } else if (zoom > 1) { panX += e.clientX - old.x; panY += e.clientY - old.y; apply(); }
  else if (!pinched) $('track').scrollLeft = index * $('track').clientWidth - (e.clientX - start_.x);
};
$('track').onpointerup = $('track').onpointercancel = e => {
  if (!touches.delete(e.pointerId) || touches.size) return;
  smooth(true);
  const dx = e.clientX - start_.x, moved = Math.hypot(dx, e.clientY - start_.y) > 8;
  if (!moved && !pinched && e.type === 'pointerup') {
    if (Date.now() - lastTap < 300) { zoomTo(zoom > 1 ? 1 : 2.5, e.clientX, e.clientY); lastTap = 0; } else lastTap = Date.now();
  }
  if (zoom === 1) go(!pinched && Math.abs(dx) > 50 ? index + (dx < 0 ? 1 : -1) : index);
};

function open_(h) {
  if (!cur) history.pushState({ house: 1 }, '');
  cur = h; startGps(); $('house').hidden = false; $('house').scrollTop = 0;
  $('title').textContent = 'บ้านเลขที่ ' + h.no + ' หมู่ ' + h.moo;
  $('sub').textContent = [h.name, h.ref].join(' · ');
  $('tel').hidden = !h.phone; $('tel').href = 'tel:' + h.phone;
  renderPending(); gallery(0);
}

async function save(blob, house, when, live) {
  const data = await shrink(blob);
  const g = live && pos && Date.now() - pos.timestamp < 180000 ? pos.coords : null;
  await write('photos', s => s.put({ id: uid(), houseId: house.id, data, by: store('who'), takenAt: when, fromCamera: live,
    lat: g && g.latitude, lng: g && g.longitude, acc: g && g.accuracy }));
  if (navigator.vibrate) navigator.vibrate(40);
  await load(); renderPending();
}

const pick = live => async e => {
  const files = [...e.target.files], house = cur; e.target.value = '';
  $('saving').hidden = false;
  let bad = 0;
  for (const f of files) try { await save(f, house, live ? Date.now() : f.lastModified, live); } catch (x) { bad++; }
  $('saving').hidden = true;
  if (bad) warn('บันทึกไม่สำเร็จ ' + bad + ' รูป');
  send();
};

$('cam').onchange = pick(true); $('native').onchange = pick(false);

let running = Promise.resolve();
function send() {
  if (!sending) running = sendAll();
  return running;
}
async function sendAll() {
  if (sending || !code || !navigator.onLine) return render();
  sending = true; note = '';
  try {
    const tried = new Set();
    for (let p; (p = (await all('photos')).find(x => !tried.has(x.id + !!x.cancel) && houses.some(h => h.id === x.houseId && h.srv)));) {
      tried.add(p.id + !!p.cancel); render();
      const { data, houseId, id, started, cancel, ...info } = p;
      const find = async () => (await all('photos')).find(x => x.id === id);
      if (cancel) {
        await api({ action: 'delete', req: houseId, photoId: id });
        await write('photos', s => s.delete(id));
        const h = houses.find(x => x.id === houseId);
        if (document.querySelector('[data-id="' + id + '"]')) { drop(id); h.sent = Math.max(0, (h.sent || 0) - 1); await write('houses', s => s.put(h)); }
        await load(); continue;
      }
      if (!await find()) continue;
      await write('photos', s => s.put({ ...p, started: true }));
      const out = await api({ action: 'upload', req: houseId, photoId: id, data: await toBase64(data), ...info });
      if (out.skip) { note = out.message; continue; }
      if ((await find() || {}).cancel) { await load(); continue; }   // ถูกลบระหว่างส่ง รอบถัดไปจะสั่งลบในระบบ
      const h = houses.find(x => x.id === houseId); h.sent = (h.sent || 0) + 1;
      await write('houses', s => s.put(h)); await write('photos', s => s.delete(id));
      await load();
      if (cur && cur.id === houseId) {
        renderPending(); drop(id);
        $('sent').prepend(sentCard(h, { id, by: info.by, time: new Date(info.takenAt).toLocaleString('th-TH'), mine: true, src: URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })) }));
        if ($('more').textContent === 'ยังไม่มีรูปในระบบ') $('more').replaceChildren();
      }
    }
  } catch (e) { note = e.message; }
  sending = false; await load(); renderPending();
}

async function pull() {
  if (!code || !navigator.onLine) return;
  $('loading').replaceChildren(spin('กำลังอัปเดตรายชื่อ...'));
  try {
    const list = (await api({ action: 'list' })).houses, keep = new Set((await all('photos')).map(p => p.houseId));
    await write('houses', s => {
      houses.filter(h => !keep.has(h.id)).forEach(h => s.delete(h.id));
      list.forEach(h => s.put({ ...h, srv: true }));
    });
    $('loading').replaceChildren(); await load(); animate();
  } catch (e) { $('loading').replaceChildren(el('p', '', e.message)); }
}

function readCode(text) {
  const m = String(text).match(/#k=([^&\s]+)/);
  if (m) store('code', decodeURIComponent(m[1]));
  code = store('code');
}
async function start() {
  const o = indexedDB.open('fl69survey', 1);
  o.onupgradeneeded = () => { o.result.createObjectStore('houses', { keyPath: 'id' }); o.result.createObjectStore('photos', { keyPath: 'id' }); };
  db = await req(o);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  readCode(location.hash);
  $('boot').hidden = true; animate();
  await load();
  if (!code || !store('who')) {
    $('welcome').hidden = false; $('who').value = store('who'); $('link').hidden = !!code;
  } else { await pull(); send(); }
}

$('go').onclick = async () => {
  readCode($('link').value);
  if (!$('who').value.trim() || !code) return warn(code ? 'กรอกชื่อของคุณ' : 'กรอกชื่อ และวางลิงก์ที่ได้รับ');
  store('who', $('who').value.trim()); $('welcome').hidden = true; await pull(); send();
};
document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
  filter = b.dataset.f; animate();
  document.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b));
  render();
});
$('q').oninput = render;
$('mode').onchange = () => {
  mode = $('mode').value;
  $('q').placeholder = mode === 'no' ? 'เช่น 38 หรือ 38/1' : mode === 'name' ? 'ชื่อหรือนามสกุล' : 'ค้นหา...';
  render();
}; $('retry').onclick = retry;
document.addEventListener('visibilitychange', () => { if (!document.hidden && db) send(); }); $('refresh').onclick = async () => {
  if (!navigator.onLine) return say('ไม่มีสัญญาณ กำลังแสดงรายชื่อที่บันทึกไว้ล่าสุด');
  await pull(); send();
};
$('back').onclick = () => history.back();
onpopstate = () => { if (!$('viewer').hidden) { $('viewer').hidden = true; return; } if (!cur) return; cur = null; $('house').hidden = true; setTimeout(applyUpdate); if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; render(); };

addEventListener('online', () => { send(); pull(); }); addEventListener('offline', render);
// ===== อัปเดตเวอร์ชันอัตโนมัติ =====
$('ver').textContent = 'เวอร์ชัน ' + VERSION + ' · แตะเพื่อตรวจหาอัปเดต';
let needReload = false, reg = null;
// โหลดใหม่เฉพาะตอนอยู่หน้ารายชื่อ เพื่อไม่ขัดงานที่กำลังทำ
const applyUpdate = () => { if (needReload && !cur && $('saving').hidden && $('welcome').hidden) location.reload(); };
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { needReload = true; applyUpdate(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => reg = r).catch(() => {});
}
const checkUpdate = () => reg && navigator.onLine ? reg.update().catch(() => {}) : Promise.resolve();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { applyUpdate(); checkUpdate(); } });
setInterval(checkUpdate, 10 * 60000);
$('ver').onclick = async () => {
  if (!navigator.onLine) return say('ไม่มีสัญญาณ ยังตรวจหาอัปเดตไม่ได้');
  say('กำลังตรวจหาเวอร์ชันใหม่...');
  await checkUpdate();
  if (reg && (reg.installing || reg.waiting)) say('พบเวอร์ชันใหม่ กำลังอัปเดต...');
  else if (needReload) applyUpdate();
  else say('เป็นเวอร์ชันล่าสุดแล้ว (' + VERSION + ')');
};
start().catch(e => warn('เปิดแอปไม่สำเร็จ: ' + e.message));
