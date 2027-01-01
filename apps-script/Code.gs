/**
 * ระบบจองล็อกเลี้ยงปีใหม่ 2570 สภานักเรียน
 * วางโค้ดนี้ใน Google Sheets > ส่วนขยาย > Apps Script
 * ตั้งรหัสแอดมินในชีต "ตั้งค่า" ช่อง B2 (อย่างน้อย 8 ตัว)
 * จากนั้นเรียกใช้ฟังก์ชัน setup หนึ่งครั้ง
 */
const SHEET_NAME = 'การจอง';
const HEADERS = ['เวลาที่จอง', 'ล็อก', 'บริเวณ', 'ห้องเรียน', 'คุณครูผู้จอง', 'สถานะ', 'เวลาที่ยกเลิก'];
const TOTAL_LOTS = 42;
const ACTIVE = 'จองแล้ว';
const CANCELLED = 'ยกเลิก';
const CACHE_KEY = 'bookings';

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  const sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#FF7A1A');
    sh.setFrozenRows(1);
    sh.getRange('D:E').setNumberFormat('@');
    sh.getRange('A:A').setNumberFormat('d/m/yyyy hh:mm');
    sh.getRange('G:G').setNumberFormat('d/m/yyyy hh:mm');
    sh.setColumnWidths(1, HEADERS.length, 150);
  }
  CacheService.getScriptCache().remove(CACHE_KEY);
}

function doGet() {
  try {
    const hit = CacheService.getScriptCache().get(CACHE_KEY);
    return json_({ ok: true, bookings: hit ? JSON.parse(hit) : publish_(readActive_()) });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, code: 'SERVER', message: 'ระบบยังไม่พร้อม กรุณาแจ้งแอดมิน' });
  }
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.action === 'book') return json_(book_(d));
    if (d.action === 'login') return json_(checkAdmin_(d.pass) || { ok: true, bookings: publish_(readActive_()) });
    if (d.action === 'cancel') return json_(checkAdmin_(d.pass) || cancel_(d));
    if (d.action === 'edit') return json_(checkAdmin_(d.pass) || edit_(d));
    return json_({ ok: false, code: 'BAD', message: 'คำสั่งไม่ถูกต้อง' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, code: 'SERVER', message: 'ระบบขัดข้อง กรุณาลองอีกครั้ง' });
  }
}

/** ตรวจข้อมูลที่ส่งมา คืน {error} หรือ {lot, room, teacher} */
function clean_(d) {
  const lot = Number(d.lot), level = Number(d.level), roomNo = Number(d.room);
  const teacher = String(d.teacher || '').replace(/\s+/g, ' ').trim();
  const whole = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  if (!whole(lot, TOTAL_LOTS)) return invalid_('เลขล็อกไม่ถูกต้อง');
  if (!whole(level, 6) || !whole(roomNo, 30)) return invalid_('ห้องเรียนไม่ถูกต้อง');
  // กันสูตรที่แฝงมากับชื่อ ไม่ให้ทำงานในชีต
  if (teacher.length < 2 || teacher.length > 80 || /^[=+\-@']/.test(teacher)) return invalid_('ชื่อคุณครูไม่ถูกต้อง');
  return { lot: lot, room: 'ม.' + level + '/' + roomNo, teacher: teacher };
}

function book_(d) {
  const c = clean_(d);
  if (c.error) return c.error;
  const lot = c.lot, room = c.room, teacher = c.teacher;

  return locked_(function () {
    const list = readActive_();
    const onLot = list.find(function (x) { return x.lot === lot; });
    // กดซ้ำเพราะเน็ตหลุด: การจองเดิมสำเร็จแล้ว
    if (onLot && onLot.room === room && onLot.teacher === teacher) return { ok: true, bookings: publish_(list) };
    if (onLot) return { ok: false, code: 'TAKEN', message: 'ล็อกนี้มีห้องอื่นจองไปแล้ว กรุณาเลือกล็อกใหม่', bookings: publish_(list) };
    const own = list.find(function (x) { return x.room === room; });
    if (own) return { ok: false, code: 'ROOM_USED', message: room + ' จองล็อก ' + own.lot + ' ไว้แล้ว', bookings: publish_(list) };
    sheet_().appendRow([new Date(), lot, zone_(lot), room, teacher, ACTIVE, '']);
    SpreadsheetApp.flush();
    return { ok: true, bookings: publish_(readActive_()) };
  });
}

/** แอดมินแก้ชื่อครู ห้อง หรือย้ายล็อก โดยอ้างอิงล็อกและห้องเดิม */
function edit_(d) {
  const c = clean_(d);
  if (c.error) return c.error;
  return locked_(function () {
    const list = readActive_();
    const hit = list.find(function (x) { return x.lot === Number(d.oldLot) && x.room === d.oldRoom; });
    if (!hit) return { ok: false, code: 'GONE', message: 'ไม่พบการจองเดิม อาจถูกแก้ไขหรือยกเลิกไปแล้ว', bookings: publish_(list) };
    const others = list.filter(function (x) { return x.row !== hit.row; });
    const onLot = others.find(function (x) { return x.lot === c.lot; });
    if (onLot) return { ok: false, code: 'TAKEN', message: 'ล็อก ' + c.lot + ' มี ' + onLot.room + ' จองแล้ว', bookings: publish_(list) };
    const own = others.find(function (x) { return x.room === c.room; });
    if (own) return { ok: false, code: 'ROOM_USED', message: c.room + ' จองล็อก ' + own.lot + ' ไว้แล้ว', bookings: publish_(list) };
    sheet_().getRange(hit.row, 2, 1, 4).setValues([[c.lot, zone_(c.lot), c.room, c.teacher]]);
    SpreadsheetApp.flush();
    return { ok: true, bookings: publish_(readActive_()) };
  });
}

function cancel_(d) {
  return locked_(function () {
    const list = readActive_();
    const hit = list.find(function (x) { return x.lot === Number(d.lot) && x.room === d.room; });
    if (!hit) return { ok: false, code: 'GONE', message: 'ไม่พบการจองนี้แล้ว อาจถูกยกเลิกไปก่อนหน้า', bookings: publish_(list) };
    sheet_().getRange(hit.row, 6, 1, 2).setValues([[CANCELLED, new Date()]]);
    SpreadsheetApp.flush();
    return { ok: true, bookings: publish_(readActive_()) };
  });
}

/** คืนค่า null เมื่อรหัสถูก หรือคืนข้อความผิดพลาด */
function checkAdmin_(pass) {
  const real = adminPass_();
  if (!real || real.length < 8) return { ok: false, code: 'NO_PASS', message: 'ยังไม่ได้ตั้งรหัสแอดมินอย่างน้อย 8 ตัว ในชีต ตั้งค่า ช่อง B2' };
  const cache = CacheService.getScriptCache(), fails = Number(cache.get('fails') || 0);
  if (fails >= 20) return { ok: false, code: 'WAIT', message: 'ใส่รหัสผิดหลายครั้ง กรุณารอ 5 นาที' };
  if (String(pass || '') === real) return null;
  cache.put('fails', String(fails + 1), 300);
  return { ok: false, code: 'PASS', message: 'รหัสผ่านไม่ถูกต้อง' };
}

/** รหัสแอดมิน: อ่านจากชีต "ตั้งค่า" ช่อง B2 ก่อน ถ้าว่างใช้พร็อพเพอร์ตี้ ADMIN_PASSWORD */
function adminPass_() {
  try {
    const s = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getSheetByName('ตั้งค่า');
    const v = s ? String(s.getRange('B2').getDisplayValue()).trim() : '';
    if (v) return v;
  } catch (err) { console.error(err); }
  return PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '';
}

/** ให้ทำงานทีละคำขอ ห้องที่มาถึงก่อนได้ล็อกไป */
function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, code: 'BUSY', message: 'มีผู้ใช้งานจำนวนมาก กรุณากดอีกครั้ง' };
  try { return fn(); } finally { lock.releaseLock(); }
}

function readActive_() {
  const sh = sheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEADERS.length).getValues()
    .map(function (r, i) { return { row: i + 2, at: r[0] instanceof Date ? r[0].toISOString() : '', lot: Number(r[1]), room: String(r[3]).trim(), teacher: String(r[4]).trim(), status: String(r[5]).trim() }; })
    .filter(function (x) { return x.status === ACTIVE && x.lot >= 1 && x.lot <= TOTAL_LOTS; });
}

function publish_(list) {
  const out = list.map(function (x) { return { lot: x.lot, room: x.room, teacher: x.teacher, at: x.at }; });
  CacheService.getScriptCache().put(CACHE_KEY, JSON.stringify(out), 10);
  return out;
}

function sheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('ยังไม่ได้เรียกใช้ฟังก์ชัน setup');
  return SpreadsheetApp.openById(id).getSheetByName(SHEET_NAME);
}

function zone_(lot) {
  if (lot <= 23) return 'สนามหน้าเสาธง';
  if (lot <= 27) return 'มุมสวน';
  if (lot <= 29) return 'ร่มไม้หน้าอาคาร';
  if (lot <= 34) return 'ร่มไม้ข้างห้องสมุด';
  return 'ทางเดินหน้าอาคาร';
}

function invalid_(message) { return { error: { ok: false, code: 'BAD', message: message } }; }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
