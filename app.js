const $ = id => document.getElementById(id);
let db, houses = [], photos = [], cur = null, filter = 'all', pos = null, watch = null, stream = null, sending = false, note = '', urls = [];
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { return ''; } };
let code = '';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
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
  try { out = await (await fetch(API_URL, { method: 'POST', body: JSON.stringify({ ...body, code }), signal: AbortSignal.timeout ? AbortSignal.timeout(90000) : undefined })).json(); }
  catch (e) { throw new Error('เชื่อมต่อไม่ได้ จะลองใหม่เมื่อมีสัญญาณ'); }
  if (!out.ok && !out.skip) throw new Error(out.message);
  return out;
}

async function load() { houses = await all('houses'); photos = await all('photos'); render(); }
const pending = id => photos.filter(p => p.houseId === id);

function render() {
  const n = photos.length;
  $('bar').hidden = !n && !note;
  $('barText').textContent = sending ? 'กำลังส่งรูป เหลือ ' + n : n ? 'รอส่ง ' + n + ' รูป' + (note ? ' · ' + note : '') : note;
  $('barSpin').hidden = !sending; $('retry').hidden = sending || !n;
  const q = $('q').value.trim().toLowerCase();
  const rows = houses.filter(h => {
    const has = h.sent || pending(h.id).length;
    return h.srv && (filter === 'all' || (filter === 'done') === !!has) && [h.ref, h.name, 'บ้านเลขที่ ' + h.no, 'หมู่ ' + h.moo].join(' ').toLowerCase().includes(q);
  });
  $('houses').replaceChildren(...rows.slice(0, 150).map(h => {
    const w = pending(h.id).length, card = el('div', 'card'), info = el('button', 'info'), cam = el('button', 'camBtn', '📷');
    info.append(el('b', '', h.no + ' หมู่ ' + h.moo), el('span', '', h.name),
      el('span', 'tag' + (w ? ' wait1' : h.sent ? ' ok' : ''), w ? 'รอส่ง ' + w : h.sent ? '✓ ' + h.sent + ' รูป' : 'ยังไม่มีรูป'));
    info.onclick = () => open_(h); cam.onclick = () => { open_(h); shoot(); }; cam.setAttribute('aria-label', 'ถ่ายรูปบ้านเลขที่ ' + h.no);
    card.append(info, cam); return card;
  }));
  if (!rows.length) $('houses').append(el('p', '', houses.length ? 'ไม่พบบ้านตามที่ค้นหา' : 'ยังไม่มีรายชื่อบ้าน'));
  if (rows.length > 150) $('houses').append(el('p', '', 'แสดง 150 จาก ' + rows.length + ' หลัง พิมพ์ค้นหาเพื่อดูหลังอื่น'));
}

function renderPending() {
  if (!cur) return;
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('mine').replaceChildren(...pending(cur.id).map(p => {
    const f = el('figure'), img = el('img'), del = el('button', 'del', 'ลบ');
    img.src = URL.createObjectURL(new Blob([p.data], { type: 'image/jpeg' })); urls.push(img.src);
    img.onclick = () => view(img.src);
    del.onclick = async () => { if (confirm('ลบรูปนี้?')) { await write('photos', s => s.delete(p.id)); await load(); renderPending(); } };
    f.append(img, el('figcaption', '', 'รอส่ง'), del); return f;
  }));
}

async function gallery(from) {
  const h = cur, box = $('sent');
  if (!from) box.replaceChildren();
  $('more').replaceChildren(spin('กำลังโหลดรูป...'));
  try {
    const r = await api({ action: 'photos', req: h.id, from });
    if (cur !== h) return;
    box.append(...r.items.map(p => {
      const f = el('figure'), img = el('img'); img.src = p.src; img.alt = 'ภาพความเสียหาย';
      img.onclick = async () => {
        view('');
        try { const full = (await api({ action: 'photo', req: h.id, photoId: p.id })).src; if (!$('viewer').hidden) view(full); }
        catch (e) { $('viewer').hidden = true; alert(e.message); }
      };
      f.append(img, el('figcaption', '', (p.by || 'ไม่ระบุชื่อ') + ' · ' + p.time)); return f;
    }));
    h.sent = r.total; await write('houses', s => s.put(h));
    const next = from + r.items.length, more = el('button', 'wide', 'ดูเพิ่มเติม');
    more.onclick = () => gallery(next);
    $('more').replaceChildren(...(next < r.total ? [more] : r.total ? [] : [el('p', '', 'ยังไม่มีรูปในระบบ')]));
  } catch (e) {
    if (cur !== h) return;
    const again = el('button', 'wide', 'โหลดรูปไม่ได้ แตะเพื่อลองใหม่'); again.onclick = () => gallery(from);
    $('more').replaceChildren(again);
  }
}
function view(src) { $('viewer').hidden = false; $('full').hidden = !src; $('full').src = src; $('viewSpin').hidden = !!src; }

function open_(h) {
  cur = h; startGps(); $('house').hidden = false; $('house').scrollTop = 0;
  $('title').textContent = 'บ้านเลขที่ ' + h.no + ' หมู่ ' + h.moo;
  $('sub').textContent = [h.name, h.ref].join(' · ');
  $('tel').hidden = !h.phone; $('tel').href = 'tel:' + h.phone; $('tel').textContent = 'โทร ' + h.phone;
  renderPending(); gallery(0);
}

async function shoot() {
  if (!navigator.mediaDevices) return $('native').click();
  $('camera').hidden = false; $('count').textContent = ''; $('camWait').hidden = false; $('snap').disabled = true;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if ($('camera').hidden) return s.getTracks().forEach(t => t.stop());
    stream = s; $('video').srcObject = s; await $('video').play();
    $('camWait').hidden = true; $('snap').disabled = false;
  } catch (e) { closeCam(); alert('เปิดกล้องในแอปไม่ได้ ใช้ปุ่ม "กล้องของเครื่อง / อัลบั้ม" แทนได้'); }
}
function closeCam() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('camera').hidden = true; send(); }

async function save(blob, house, when, live) {
  const data = await shrink(blob);
  const g = live && pos && Date.now() - pos.timestamp < 120000 ? pos.coords : null;
  await write('photos', s => s.put({ id: uid(), houseId: house.id, data, by: store('who'), takenAt: when, fromCamera: live,
    lat: g && g.latitude, lng: g && g.longitude, acc: g && g.accuracy }));
  await load(); renderPending();
}

let shots = 0;
$('snap').onclick = () => {
  const v = $('video'), c = document.createElement('canvas'), house = cur;
  c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
  $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
  $('count').replaceChildren(spin('กำลังบันทึก...'));
  c.toBlob(async b => {
    try { await save(b, house, Date.now(), true); $('count').textContent = 'ถ่ายแล้ว ' + (++shots) + ' รูป'; }
    catch (e) { $('count').textContent = 'บันทึกไม่สำเร็จ ถ่ายใหม่'; }
  }, 'image/jpeg', 0.9);
};

$('native').onchange = async e => {
  const files = [...e.target.files], house = cur; e.target.value = '';
  $('saving').hidden = false;
  let bad = 0;
  for (const f of files) try { await save(f, house, f.lastModified, false); } catch (x) { bad++; }
  $('saving').hidden = true;
  if (bad) alert('บันทึกไม่สำเร็จ ' + bad + ' รูป');
  send();
};

async function send() {
  if (sending || !code || !navigator.onLine) return render();
  sending = true; note = '';
  try {
    const tried = new Set();
    for (let p; (p = (await all('photos')).find(x => !tried.has(x.id) && houses.some(h => h.id === x.houseId && h.srv)));) {
      tried.add(p.id); render();
      const { data, houseId, id, ...info } = p;
      const out = await api({ action: 'upload', req: houseId, photoId: id, data: await toBase64(data), ...info });
      if (out.skip) { note = out.message; continue; }
      const h = houses.find(x => x.id === houseId); h.sent = (h.sent || 0) + 1;
      await write('houses', s => s.put(h)); await write('photos', s => s.delete(id));
      await load();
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
    $('loading').replaceChildren(); await load();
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
  $('boot').hidden = true;
  await load();
  if (!code || !store('who')) {
    $('welcome').hidden = false; $('who').value = store('who'); $('link').hidden = !!code;
  } else { await pull(); send(); }
}

$('go').onclick = async () => {
  readCode($('link').value);
  if (!$('who').value.trim() || !code) return alert(code ? 'กรอกชื่อของคุณ' : 'กรอกชื่อ และวางลิงก์ที่ได้รับ');
  store('who', $('who').value.trim()); $('welcome').hidden = true; await pull(); send();
};
document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
  filter = b.dataset.f;
  document.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b));
  render();
});
$('q').oninput = render; $('retry').onclick = send; $('refresh').onclick = async () => { await pull(); send(); };
$('back').onclick = () => { cur = null; $('house').hidden = true; if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; render(); };
$('shoot').onclick = () => { shots = 0; shoot(); }; $('done').onclick = closeCam; $('viewer').onclick = () => $('viewer').hidden = true;
addEventListener('online', () => { send(); pull(); }); addEventListener('offline', render);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
start().catch(e => alert('เปิดแอปไม่สำเร็จ: ' + e.message));
