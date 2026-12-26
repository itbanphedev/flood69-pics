const $ = id => document.getElementById(id);
let db, houses = [], photos = [], cur = null, urls = [], pos = null, watch = null;

const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const all = s => req(db.transaction(s).objectStore(s).getAll());
const write = (s, fn) => new Promise((ok, no) => {
  const t = db.transaction(s, 'readwrite'); fn(t.objectStore(s));
  t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
});
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function start() {
  const o = indexedDB.open('fl69survey', 1);
  o.onupgradeneeded = () => { o.result.createObjectStore('houses', { keyPath: 'id' }); o.result.createObjectStore('photos', { keyPath: 'id' }); };
  db = await req(o);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  try { $('who').value = localStorage.getItem('who') || ''; } catch (e) {}
  await load();
}

async function load() {
  houses = await all('houses'); photos = await all('photos');
  const sel = $('moo').value;
  $('moo').replaceChildren(new Option('ทุกหมู่', ''), ...[...new Set(houses.map(h => h.moo).filter(Boolean))].sort((a, b) => a - b).map(m => new Option('หมู่ ' + m, m)));
  $('moo').value = sel;
  $('status').textContent = (navigator.onLine ? 'มีสัญญาณ' : 'ไม่มีสัญญาณ') + ' | รูปในเครื่องที่ยังไม่ส่ง ' + photos.length + ' รูป';
  cur ? showHouse() : showList();
}

function showList() {
  $('list').hidden = false; $('house').hidden = true;
  const q = $('q').value.trim().toLowerCase(), moo = $('moo').value;
  const rows = houses.filter(h => (!moo || h.moo === moo) && [h.ref, h.name, h.no].join(' ').toLowerCase().includes(q));
  $('houses').replaceChildren(...rows.map(h => {
    const n = photos.filter(p => p.houseId === h.id).length;
    const b = el('button', 'บ้านเลขที่ ' + h.no + ' หมู่ ' + h.moo, 'house' + (n ? ' has' : ''));
    b.append(el('small', [h.name, h.ref, h.phone].filter(Boolean).join(', ')), el('small', [n ? 'รอส่ง ' + n + ' รูป' : '', h.sent ? 'ส่งแล้ว ' + h.sent + ' รูป' : '', !h.srv ? 'บ้านทดลอง ส่งไม่ได้' : ''].filter(Boolean).join(', ') || 'ยังไม่ถ่าย'));
    b.onclick = () => { cur = h; $('msg').textContent = ''; startGps(); showHouse(); scrollTo(0, 0); };
    return b;
  }));
  if (!rows.length) $('houses').append(el('p', houses.length ? 'ไม่พบบ้านตามคำค้น' : 'ยังไม่มีรายชื่อบ้าน กด "โหลดรายชื่อบ้าน"'));
}

function showHouse() {
  $('list').hidden = true; $('house').hidden = false;
  $('title').textContent = 'บ้านเลขที่ ' + cur.no + ' หมู่ ' + cur.moo + (cur.name ? ' (' + cur.name + ')' : '');
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('photos').replaceChildren(...photos.filter(p => p.houseId === cur.id).map(p => {
    const f = el('figure'), img = el('img'), del = el('button', 'ลบรูป');
    img.src = URL.createObjectURL(new Blob([p.data], { type: 'image/jpeg' })); urls.push(img.src); img.alt = 'ภาพความเสียหาย';
    del.onclick = async () => { if (confirm('ลบรูปนี้ออกจากเครื่อง?')) { await write('photos', s => s.delete(p.id)); load(); } };
    f.append(img, el('figcaption', p.lat ? 'มีพิกัด' : 'ไม่มีพิกัด'), del);
    return f;
  }));
}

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

async function addFiles(input, fromCamera) {
  const files = [...input.files], house = cur;
  input.value = '';
  let ok = 0, bad = 0;
  $('msg').textContent = 'กำลังบันทึกรูป...';
  for (const file of files) {
    try {
      const data = await shrink(file);
      // พิกัดบันทึกเฉพาะรูปที่ถ่ายตอนนี้ รูปจากอัลบั้มอาจถ่ายที่อื่น
      const g = fromCamera && pos && Date.now() - pos.timestamp < 120000 ? pos.coords : null;
      await write('photos', s => s.put({ id: uid(), houseId: house.id, data, by: $('who').value.trim(),
        takenAt: fromCamera ? Date.now() : file.lastModified, fromCamera,
        lat: g && g.latitude, lng: g && g.longitude, acc: g && g.accuracy }));
      ok++;
    } catch (e) { bad++; }
  }
  await load();
  $('msg').textContent = 'บันทึกในเครื่องแล้ว ' + ok + ' รูป' + (bad ? ' ไม่สำเร็จ ' + bad + ' รูป ลองถ่ายใหม่' : '');
}

async function api(body) {
  const url = $('url').value.trim(), code = $('code').value;
  if (!url || !code) { $('cfg').open = true; throw new Error('กรอกลิงก์และรหัสในตั้งค่าการเชื่อมต่อก่อน'); }
  let out;
  try { out = await (await fetch(url, { method: 'POST', body: JSON.stringify({ ...body, code }), signal: AbortSignal.timeout ? AbortSignal.timeout(90000) : undefined })).json(); }
  catch (e) { throw new Error('เชื่อมต่อไม่ได้ ตรวจสัญญาณหรือลิงก์ แล้วลองใหม่'); }
  if (!out.ok && !out.skip) throw new Error(out.message);
  return out;
}

const toBase64 = buf => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(r.error);
  r.readAsDataURL(new Blob([buf]));
});

let busy = false;
async function job(fn) {
  if (busy) return;
  busy = true; $('send').disabled = $('pull').disabled = true;
  try { await fn(); } catch (e) { $('net').textContent = e.message; }
  busy = false; $('send').disabled = $('pull').disabled = false;
  await load();
}

$('pull').onclick = () => job(async () => {
  $('net').textContent = 'กำลังโหลดรายชื่อบ้าน...';
  const list = (await api({ action: 'list' })).houses;
  const keep = new Set(photos.map(p => p.houseId));
  await write('houses', s => {
    houses.filter(h => !keep.has(h.id)).forEach(h => s.delete(h.id));
    list.forEach(h => s.put({ ...h, srv: true }));
  });
  $('net').textContent = 'โหลดแล้ว ' + list.length + ' หลัง';
});

$('send').onclick = () => job(async () => {
  const todo = photos.filter(p => houses.some(h => h.id === p.houseId && h.srv));
  let done = 0, skipped = 0;
  for (const p of todo) {
    $('net').textContent = 'กำลังส่ง ' + (done + skipped + 1) + ' จาก ' + todo.length + ' อย่าเพิ่งปิดแอป';
    const { data, houseId, id, ...info } = p;
    const out = await api({ action: 'upload', req: houseId, photoId: id, data: await toBase64(data), ...info });
    if (out.skip) { skipped++; continue; }
    const h = houses.find(x => x.id === houseId); h.sent = (h.sent || 0) + 1;
    await write('houses', s => s.put(h));
    await write('photos', s => s.delete(id));
    done++;
  }
  $('net').textContent = 'ส่งสำเร็จ ' + done + ' รูป' + (skipped ? ', ไม่พบคำร้องในระบบ ' + skipped + ' รูป (ยังเก็บไว้ในเครื่อง)' : '');
});

['url', 'code'].forEach(k => {
  try { $(k).value = localStorage.getItem(k) || ''; } catch (e) {}
  $(k).onchange = () => { try { localStorage.setItem(k, $(k).value.trim()); } catch (e) {} };
});
$('back').onclick = () => { cur = null; stopGps(); load(); };
$('cam').onchange = e => addFiles(e.target, true);
$('alb').onchange = e => addFiles(e.target, false);
$('q').oninput = showList; $('moo').onchange = showList;
$('who').onchange = () => { try { localStorage.setItem('who', $('who').value); } catch (e) {} };
addEventListener('online', load); addEventListener('offline', load);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
start().catch(e => alert('เปิดที่เก็บข้อมูลในเครื่องไม่ได้: ' + e.message));
