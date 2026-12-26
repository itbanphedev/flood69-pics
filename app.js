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
    b.append(el('small', [h.name, h.ref].filter(Boolean).join(', ')), el('small', n ? 'รอส่ง ' + n + ' รูป' : 'ยังไม่ถ่าย'));
    b.onclick = () => { cur = h; $('msg').textContent = ''; startGps(); showHouse(); scrollTo(0, 0); };
    return b;
  }));
  if (!rows.length) $('houses').append(el('p', houses.length ? 'ไม่พบบ้านตามคำค้น' : 'ยังไม่มีรายชื่อบ้าน กด "เพิ่มบ้าน" เพื่อเริ่มทดลอง'));
}

function showHouse() {
  $('list').hidden = true; $('house').hidden = false;
  $('title').textContent = 'บ้านเลขที่ ' + cur.no + ' หมู่ ' + cur.moo + (cur.name ? ' (' + cur.name + ')' : '');
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('photos').replaceChildren(...photos.filter(p => p.houseId === cur.id).map(p => {
    const f = el('figure'), img = el('img'), del = el('button', 'ลบรูป');
    img.src = URL.createObjectURL(new Blob([p.data], { type: 'image/jpeg' })); urls.push(img.src); img.alt = p.type;
    del.onclick = async () => { if (confirm('ลบรูปนี้ออกจากเครื่อง?')) { await write('photos', s => s.delete(p.id)); load(); } };
    f.append(img, el('figcaption', p.type + (p.lat ? ', มีพิกัด' : ', ไม่มีพิกัด')), del);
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
  const files = [...input.files], house = cur, type = $('type').value;
  input.value = '';
  let ok = 0, bad = 0;
  $('msg').textContent = 'กำลังบันทึกรูป...';
  for (const file of files) {
    try {
      const data = await shrink(file);
      // พิกัดบันทึกเฉพาะรูปที่ถ่ายตอนนี้ รูปจากอัลบั้มอาจถ่ายที่อื่น
      const g = fromCamera && pos && Date.now() - pos.timestamp < 120000 ? pos.coords : null;
      await write('photos', s => s.put({ id: uid(), houseId: house.id, type, data, by: $('who').value.trim(),
        takenAt: fromCamera ? Date.now() : file.lastModified, fromCamera,
        lat: g && g.latitude, lng: g && g.longitude, acc: g && g.accuracy }));
      ok++;
    } catch (e) { bad++; }
  }
  await load();
  $('msg').textContent = 'บันทึกในเครื่องแล้ว ' + ok + ' รูป' + (bad ? ' ไม่สำเร็จ ' + bad + ' รูป ลองถ่ายใหม่' : '');
}

$('add').onclick = async () => {
  const no = $('nNo').value.trim(), moo = $('nMoo').value.trim();
  if (!no || !moo) return alert('กรอกบ้านเลขที่และหมู่ที่');
  await write('houses', s => s.put({ id: uid(), ref: $('nId').value.trim(), name: $('nName').value.trim(), no, moo }));
  ['nId', 'nName', 'nNo', 'nMoo'].forEach(i => $(i).value = '');
  load();
};
$('back').onclick = () => { cur = null; stopGps(); load(); };
$('cam').onchange = e => addFiles(e.target, true);
$('alb').onchange = e => addFiles(e.target, false);
$('q').oninput = showList; $('moo').onchange = showList;
$('who').onchange = () => { try { localStorage.setItem('who', $('who').value); } catch (e) {} };
addEventListener('online', load); addEventListener('offline', load);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
start().catch(e => alert('เปิดที่เก็บข้อมูลในเครื่องไม่ได้: ' + e.message));
