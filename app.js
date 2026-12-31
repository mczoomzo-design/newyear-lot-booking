(function () {
  const C = window.CONFIG, M = window.LOTMAP;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DEMO = !C.API_URL;

  const S = { view: 'map', zone: 'all', sel: null, mine: null, book: {}, loaded: false, filter: 'booked', q: '', pass: '', busy: false, seq: 0 };
  const isPhone = () => matchMedia('(max-width: 820px)').matches;

  // ---------- ติดต่อ Google Sheets ผ่าน Apps Script ----------
  const demo = [];
  async function api(action, data) {
    if (DEMO) return demoApi(action, data || {});
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
    try {
      // ส่งเป็นข้อความธรรมดา เพื่อให้ Apps Script รับจากเว็บต่างโดเมนได้
      const res = action === 'list'
        ? await fetch(C.API_URL + '?action=list&t=' + Date.now(), { signal: ctl.signal })
        : await fetch(C.API_URL, { method: 'POST', body: JSON.stringify({ action, ...data }), signal: ctl.signal });
      return await res.json();
    } catch (e) {
      return { ok: false, code: 'NETWORK', message: 'เชื่อมต่อไม่ได้ กรุณาตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง' };
    } finally { clearTimeout(timer); }
  }
  async function demoApi(action, d) {
    await new Promise((r) => setTimeout(r, 250));
    const reply = (o) => ({ ok: true, bookings: demo.map((x) => ({ ...x })), ...o });
    if (action === 'book') {
      const room = 'ม.' + d.level + '/' + d.room;
      const same = demo.find((x) => x.room === room);
      if (demo.some((x) => x.lot === d.lot)) return reply({ ok: false, code: 'TAKEN', message: 'ล็อกนี้มีห้องอื่นจองไปแล้ว กรุณาเลือกล็อกใหม่' });
      if (same) return reply({ ok: false, code: 'ROOM_USED', message: room + ' จองล็อก ' + same.lot + ' ไว้แล้ว' });
      demo.push({ lot: d.lot, room, teacher: d.teacher, at: new Date().toISOString() });
    }
    if (action === 'edit') {
      const cur = demo.find((x) => x.lot === d.oldLot && x.room === d.oldRoom), room = 'ม.' + d.level + '/' + d.room;
      const lotBy = demo.find((x) => x !== cur && x.lot === d.lot), roomBy = demo.find((x) => x !== cur && x.room === room);
      if (lotBy) return reply({ ok: false, message: 'ล็อก ' + d.lot + ' มี ' + lotBy.room + ' จองแล้ว' });
      if (roomBy) return reply({ ok: false, message: room + ' จองล็อก ' + roomBy.lot + ' ไว้แล้ว' });
      Object.assign(cur, { lot: d.lot, room, teacher: d.teacher });
    }
    if (action === 'cancel') { const i = demo.findIndex((x) => x.lot === d.lot && x.room === d.room); if (i >= 0) demo.splice(i, 1); }
    return reply();
  }

  function apply(res) {
    if (!res.bookings) return;
    const b = {};
    res.bookings.forEach((x) => { b[x.lot] = x; });
    S.book = b; S.loaded = true;
  }
  async function refresh() {
    if (S.busy) return;
    const seq = S.seq;
    const res = await api('list');
    if (seq !== S.seq) return; // มีการจองหรือยกเลิกระหว่างรอ ข้อมูลชุดนี้เก่าแล้ว
    if (res.ok) {
      const before = JSON.stringify(S.book), wasFree = S.sel && !S.book[S.sel], first = !S.loaded;
      apply(res);
      notice();
      if (first || before !== JSON.stringify(S.book)) {
        paint();
        if (S.sel && wasFree && S.book[S.sel]) panel('ล็อกนี้เพิ่งมีห้องอื่นจองไป กรุณาเลือกล็อกใหม่');
        else if (!S.sel && !S.mine) panel();
      }
    } else notice(res.message || 'โหลดข้อมูลไม่สำเร็จ');
  }
  function notice(msg) {
    const el = $('#notice'), text = msg || (DEMO ? 'โหมดทดลอง ข้อมูลไม่ถูกบันทึก ต้องใส่ลิงก์ Apps Script ใน config.js ก่อนใช้งานจริง' : '');
    el.textContent = text; el.hidden = !text;
  }

  // ---------- ข้อความที่ใช้ร่วมกัน ----------
  const when = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
  };
  const contact = () => C.ADMIN_PHONE
    ? `โทรหาแอดมินสภานักเรียน<br><a class="tel" href="tel:${esc(C.ADMIN_PHONE.replace(/[^0-9+]/g, ''))}">${esc(C.ADMIN_PHONE)}</a>`
    : 'กรุณาติดต่อแอดมินสภานักเรียน';
  const X = '<button type="button" class="x" data-close aria-label="ปิด"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4L16 16M16 4L4 16"/></svg></button>';

  // ---------- แผนที่ ----------
  function paint() {
    const n = Object.keys(S.book).length;
    $('#free').textContent = S.loaded ? M.TOTAL - n : '–';
    $$('.lot').forEach((g) => {
      const id = +g.dataset.lot, b = S.book[id];
      g.classList.toggle('taken', !!b);
      g.classList.toggle('sel', S.sel === id);
      g.classList.toggle('mine', S.mine === id);
      $('.room', g).textContent = b ? b.room : '';
      g.setAttribute('aria-label', 'ล็อก ' + id + (b ? ' จองแล้วโดย ' + b.room : ' ว่าง'));
    });
    if (S.view === 'report') report();
    if (S.view === 'admin' && S.pass) admin();
  }
  function zoom(id) {
    S.zone = id;
    $('#cam').style.transform = M.ZONES.find((z) => z.id === id).cam;
    $('#map').classList.toggle('wide', id === 'all');
    $$('#zones .chip').forEach((c) => {
      const on = c.dataset.zone === id;
      c.setAttribute('aria-pressed', on);
      if (on && isPhone()) { const box = $('#zones'); box.scrollLeft = c.offsetLeft - box.offsetLeft - 18; }
    });
  }
  function pick(id) {
    if (S.busy || !S.loaded) return;
    S.sel = id; S.mine = null;
    if (S.view !== 'map') go('map');
    if (isPhone()) { zoom(M.zoneOf(id).id); $('#map').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); }
    paint(); panel();
  }
  function close() {
    if (S.busy) return;
    const id = S.sel || S.mine;
    S.sel = S.mine = null;
    if (isPhone()) zoom('all');
    paint(); panel();
    if (id) $(`.lot[data-lot="${id}"]`).focus({ preventScroll: true });
  }

  // ---------- แผงด้านข้าง (บนมือถือเลื่อนขึ้นจากด้านล่าง) ----------
  function panel(warn) {
    const el = $('#panel'), id = S.mine || S.sel, b = S.book[id];
    el.classList.toggle('sheet', !!id);
    if (S.mine) el.innerHTML = `<div class="p-in p-body done">
      <svg class="confetti" viewBox="0 0 340 130" aria-hidden="true"><rect x="34" y="34" width="12" height="7" fill="#FF7A1A"/><rect x="276" y="22" width="14" height="8" fill="#FF7A1A" style="animation-delay:.1s"/><circle cx="86" cy="86" r="5" fill="#FF7A1A" style="animation-delay:.2s"/><rect x="70" y="18" width="8" height="12" fill="#141414" style="animation-delay:.15s"/><rect x="298" y="76" width="12" height="6" fill="#141414" style="animation-delay:.05s"/><rect x="240" y="60" width="9" height="9" fill="#5BB7E3" style="animation-delay:.22s"/><circle cx="24" cy="78" r="5" fill="#5BB7E3" style="animation-delay:.12s"/></svg>
      <svg class="ok" viewBox="0 0 92 92" aria-hidden="true"><circle cx="46" cy="46" r="44" fill="#FF7A1A"/><path class="tick" d="M27 47L41 61L66 34" fill="none" stroke="#141414" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <h2 tabindex="-1">จองล็อก ${id} สำเร็จ</h2><p class="brk"><strong>${esc(b.room)}</strong> ${esc(b.teacher)}</p>
      <p class="info">หากต้องการยกเลิก ${contact()}</p>
      <div class="two"><button type="button" class="btn main" data-go="report">ดูรายงาน</button><button type="button" class="btn" data-close>กลับแผนที่</button></div></div>`;
    else if (b) el.innerHTML = `<div class="p-in"><div class="p-head dark"><b>${id}</b><div><strong>จองแล้ว</strong>${M.zoneOf(id).name}</div>${X}</div>
      <div class="p-body">${warn ? `<p class="err" role="alert">${esc(warn)}</p>` : ''}<div class="big">${esc(b.room)}</div><div class="brk">${esc(b.teacher)}</div><div class="muted">จองเมื่อ ${when(b.at)}</div>
      <p class="info"><strong>ต้องการยกเลิกหรือย้ายล็อก</strong><br>${contact()}</p></div></div>`;
    else if (id) el.innerHTML = `<div class="p-in"><div class="p-head"><b>${id}</b><div><strong>ล็อกนี้ว่างอยู่</strong>${M.zoneOf(id).name}</div>${X}</div>
      <div class="p-body"><form id="f" novalidate>
      <div><label class="lbl" for="teacher">ชื่อคุณครูผู้จอง</label><input type="text" id="teacher" maxlength="80" autocomplete="name" placeholder="ชื่อ นามสกุล"></div>
      <fieldset><legend class="lbl">ระดับชั้น</legend><div class="levels">${[1, 2, 3, 4, 5, 6].map((v) => `<label><input type="radio" name="level" value="${v}"><span>ม.${v}</span></label>`).join('')}</div></fieldset>
      <div><label class="lbl" for="room">ห้องที่</label><input type="number" id="room" min="1" max="30" step="1" inputmode="numeric" placeholder="เช่น 5"></div>
      <label class="info check"><input type="checkbox" id="agree"><span>รับทราบว่าจองแล้วยกเลิกเองไม่ได้ ต้องติดต่อ<span class="nb">แอดมิน</span>เท่านั้น</span></label>
      <p class="err" id="err" role="alert" hidden></p>
      <button class="btn main">ยืนยันจองล็อก ${id}</button></form></div></div>`;
    else {
      const recent = Object.values(S.book).sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 6);
      el.innerHTML = `<div class="p-in p-body"><h2>แตะล็อกที่ต้องการ</h2><p class="muted">ล็อกกรอบสีส้มยังว่าง ล็อกสีดำมีห้องจองแล้ว แตะเพื่อดูชื่อผู้จองได้</p>
      <h3>จองล่าสุด</h3>${recent.length ? `<ul class="recent">${recent.map((r) => `<li><button type="button" data-pick="${r.lot}"><span class="badge t">${r.lot}</span><span class="brk"><strong>${esc(r.room)}</strong>${esc(r.teacher)}</span><small>${when(r.at)}</small></button></li>`).join('')}</ul>` : `<p class="muted">${S.loaded ? 'ยังไม่มีห้องจอง เลือกล็อกแรกได้เลย' : 'กำลังโหลดข้อมูล'}</p>`}</div>`;
    }
    if (S.mine) $('h2', el).focus({ preventScroll: true });
  }

  async function submit(form) {
    if (S.busy) return;
    const err = $('#err'), btn = $('.btn', form), lot = S.sel;
    const teacher = $('#teacher').value.trim().replace(/\s+/g, ' ');
    const level = Number((form.elements.level || {}).value), room = Number($('#room').value);
    const fail = (m, focus) => { err.textContent = m; err.hidden = false; if (focus) $(focus).focus(); };
    if (teacher.length < 2) return fail('กรุณากรอกชื่อคุณครูผู้จอง', '#teacher');
    if (!level) return fail('กรุณาเลือกระดับชั้น');
    if (!Number.isInteger(room) || room < 1 || room > 30) return fail('กรุณากรอกเลขห้องให้ถูกต้อง', '#room');
    if (!$('#agree').checked) return fail('กรุณาติ๊กรับทราบเงื่อนไขการยกเลิก', '#agree');
    err.hidden = true; S.busy = true; S.seq++;
    btn.disabled = true; btn.textContent = 'กำลังจอง';
    const res = await api('book', { lot, teacher, level, room });
    S.busy = false; S.seq++;
    apply(res);
    if (res.ok) {
      S.mine = lot; S.sel = null;
      paint(); panel();
      const g = $(`.lot[data-lot="${lot}"]`);
      g.classList.remove('in'); g.classList.add('stamp'); setTimeout(() => g.classList.remove('stamp'), 700);
      return;
    }
    paint();
    if (res.code === 'TAKEN') return panel(res.message);
    btn.disabled = false; btn.textContent = 'ยืนยันจองล็อก ' + lot;
    fail(res.message || 'จองไม่สำเร็จ กรุณาลองอีกครั้ง');
  }

  // ---------- รายงาน ----------
  function report(animate) {
    const n = Object.keys(S.book).length, q = S.q.trim().toLowerCase();
    $('#filters').innerHTML = [['booked', 'จองแล้ว ' + n], ['free', 'ว่าง ' + (M.TOTAL - n)], ['all', 'ทั้งหมด']].map(([id, t]) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${S.filter === id}">${t}</button>`).join('');
    const rows = [];
    for (let id = 1; id <= M.TOTAL; id++) {
      const b = S.book[id];
      if (S.filter === 'booked' && !b || S.filter === 'free' && b) continue;
      if (q && String(id) !== q && !(b && (b.room + ' ' + b.teacher).toLowerCase().includes(q))) continue;
      const cls = 'row' + (animate ? ' new' : ''), st = animate ? ` style="animation-delay:${Math.min(rows.length * 0.03, 0.6)}s"` : '';
      rows.push(b
        ? `<li class="${cls}"${st}><span class="badge t">${id}</span><strong>${esc(b.room)}</strong><span class="teacher brk">${esc(b.teacher)}</span><span class="zone muted">${M.zoneOf(id).name}</span><span class="when muted">${when(b.at)}</span></li>`
        : `<li class="${cls}"${st}><span class="badge">${id}</span><strong>ว่าง</strong><span class="teacher muted">${isPhone() ? M.zoneOf(id).name : '–'}</span><span class="zone muted">${M.zoneOf(id).name}</span><span class="when"><button type="button" class="btn hot" data-pick="${id}">จองล็อกนี้</button></span></li>`);
    }
    $('#report').innerHTML = rows.join('') || `<li class="empty">${!S.loaded ? 'กำลังโหลดข้อมูล' : q ? 'ไม่พบรายการที่ค้นหา ลองพิมพ์เฉพาะเลขห้องหรือชื่อคุณครู' : 'ยังไม่มีรายการ'}</li>`;
  }

  // ---------- แอดมิน ----------
  function admin(msg) {
    const el = $('#v-admin');
    if (!S.pass) {
      el.innerHTML = `<div class="card login"><div class="p-body"><h2>เข้าสู่ระบบแอดมิน</h2><p class="muted">สำหรับแก้ไขหรือยกเลิกการจอง</p><form id="login"><div><label class="lbl" for="pass">รหัสผ่านแอดมิน</label><input type="password" id="pass" autocomplete="current-password" required></div><p class="err" id="lerr" role="alert" hidden></p><button class="btn main">เข้าสู่ระบบ</button></form></div></div>`;
      return;
    }
    const list = Object.values(S.book).sort((a, b) => a.lot - b.lot);
    el.innerHTML = `<div class="card pad admin"><div class="bar"><div><h1>จัดการการจอง</h1><p class="lead">จองแล้ว ${list.length} จาก ${M.TOTAL} ล็อก เมื่อยกเลิก ล็อกจะกลับมาว่างทันที</p></div><button type="button" class="btn" data-logout>ออกจากระบบ</button></div>
      ${msg ? `<p class="info" role="status">${esc(msg)}</p>` : ''}
      <div class="list-head" aria-hidden="true"><span>ล็อก</span><span>ห้องเรียน</span><span>คุณครูผู้จอง</span><span>เวลาที่จอง</span><span>จัดการ</span></div>
      <ul class="list">${list.map((b) => `<li class="row"><span class="badge t">${b.lot}</span><strong>${esc(b.room)}</strong><span class="teacher brk">${esc(b.teacher)}</span><span class="when muted">${when(b.at)}</span><span class="act"><button type="button" class="btn main" data-edit="${b.lot}" aria-label="แก้ไขการจองล็อก ${b.lot}">แก้ไข</button><button type="button" class="btn" data-cancel="${b.lot}" aria-label="ยกเลิกการจองล็อก ${b.lot}">ยกเลิก</button></span></li>`).join('') || '<li class="empty">ยังไม่มีการจอง</li>'}</ul></div>`;
  }
  async function login(form) {
    const pass = $('#pass').value, btn = $('.btn', form), err = $('#lerr');
    btn.disabled = true; err.hidden = true;
    const res = await api('login', { pass });
    btn.disabled = false;
    if (res.ok) { S.pass = pass; apply(res); paint(); } else { err.textContent = res.message || 'เข้าสู่ระบบไม่สำเร็จ'; err.hidden = false; }
  }
  function askEdit(lot) {
    const b = S.book[lot], d = $('#dlg');
    if (!b) return;
    const [, lv, no] = b.room.match(/^ม\.(\d)\/(\d+)$/) || [];
    const lots = []; for (let i = 1; i <= M.TOTAL; i++) if (i === lot || !S.book[i]) lots.push(i);
    d.innerHTML = `<form id="edit" novalidate><h2 id="dlg-title">แก้ไขการจองล็อก ${lot}</h2>
      <div><label class="lbl" for="e-lot">ล็อก (เลือกได้เฉพาะล็อกที่ว่าง)</label><select id="e-lot">${lots.map((i) => `<option value="${i}"${i === lot ? ' selected' : ''}>ล็อก ${i} ${M.zoneOf(i).name}${i === lot ? ' (ล็อกเดิม)' : ''}</option>`).join('')}</select></div>
      <div><label class="lbl" for="e-teacher">ชื่อคุณครูผู้จอง</label><input type="text" id="e-teacher" maxlength="80" value="${esc(b.teacher)}"></div>
      <div class="two"><div><label class="lbl" for="e-level">ระดับชั้น</label><select id="e-level">${[1, 2, 3, 4, 5, 6].map((v) => `<option value="${v}"${v === +lv ? ' selected' : ''}>ม.${v}</option>`).join('')}</select></div>
      <div><label class="lbl" for="e-room">ห้องที่</label><input type="number" id="e-room" min="1" max="30" step="1" inputmode="numeric" value="${esc(no)}"></div></div>
      <p class="err" id="derr" role="alert" hidden></p>
      <div class="two"><button type="button" class="btn" id="keep">ปิด ไม่บันทึก</button><button class="btn hot">บันทึก</button></div></form>`;
    d.showModal();
    $('#keep').onclick = () => d.close();
    $('#edit').onsubmit = async () => {
      if (S.busy) return;
      const fail = (m) => { $('#derr').textContent = m; $('#derr').hidden = false; };
      const teacher = $('#e-teacher').value.trim().replace(/\s+/g, ' '), room = Number($('#e-room').value), to = Number($('#e-lot').value), level = Number($('#e-level').value);
      if (teacher.length < 2) return fail('กรุณากรอกชื่อคุณครูผู้จอง');
      if (!Number.isInteger(room) || room < 1 || room > 30) return fail('กรุณากรอกเลขห้องให้ถูกต้อง');
      S.busy = true; S.seq++; $$('.btn', d).forEach((x) => { x.disabled = true; });
      const res = await api('edit', { pass: S.pass, oldLot: lot, oldRoom: b.room, lot: to, teacher, level, room });
      S.busy = false; S.seq++;
      apply(res);
      if (res.ok) { d.close(); paint(); panel(); admin(`บันทึกล็อก ${to} ของ ม.${level}/${room} แล้ว`); }
      else { $$('.btn', d).forEach((x) => { x.disabled = false; }); fail(res.message || 'บันทึกไม่สำเร็จ'); paint(); }
    };
  }
  function askCancel(lot) {
    const b = S.book[lot], d = $('#dlg');
    if (!b) return;
    d.innerHTML = `<h2 id="dlg-title">ยกเลิกการจองล็อก ${lot}</h2><p class="brk"><strong>${esc(b.room)}</strong> ${esc(b.teacher)} จะเสียสิทธิ์ล็อกนี้ และล็อกจะเปิดให้ห้องอื่นจองทันที</p><p class="err" id="derr" role="alert" hidden></p><div class="two"><button type="button" class="btn" id="keep">เก็บการจองไว้</button><button type="button" class="btn hot" id="drop">ยกเลิกการจอง</button></div>`;
    d.showModal();
    $('#keep').onclick = () => d.close();
    $('#drop').onclick = async () => {
      if (S.busy) return;
      S.busy = true; S.seq++; $$('.btn', d).forEach((x) => { x.disabled = true; });
      const res = await api('cancel', { pass: S.pass, lot, room: b.room });
      S.busy = false; S.seq++;
      apply(res);
      if (res.ok) { d.close(); paint(); panel(); admin(`ยกเลิกล็อก ${lot} ของ ${b.room} แล้ว`); }
      else { $$('.btn', d).forEach((x) => { x.disabled = false; }); $('#derr').textContent = res.message || 'ยกเลิกไม่สำเร็จ'; $('#derr').hidden = false; paint(); }
    };
  }

  // ---------- สลับหน้า ----------
  function go(v) {
    if (S.busy) return;
    S.view = v;
    if (v !== 'map') { S.sel = S.mine = null; zoom('all'); panel(); }
    ['map', 'report', 'admin'].forEach((k) => { $('#v-' + k).hidden = k !== v; });
    $('#head').hidden = v === 'admin';
    $$('header [data-go]').forEach((b) => b.dataset.go === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    if (v === 'report') report(true);
    if (v === 'admin') admin();
    paint();
    window.scrollTo(0, 0);
  }

  $('#map').innerHTML = M.svg();
  $('#zones').innerHTML = M.ZONES.map((z) => `<button type="button" class="chip" data-zone="${z.id}">${z.name}${z.from ? ` ${z.from}–${z.to}` : ''}</button>`).join('');
  $$('.lot').forEach((g) => g.addEventListener('animationend', () => g.classList.remove('in'), { once: true }));

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-lot],[data-zone],[data-pick],[data-go],[data-close],[data-filter],[data-edit],[data-cancel],[data-logout]');
    if (!t) return;
    const d = t.dataset;
    if (d.lot) pick(+d.lot);
    else if (d.zone) zoom(d.zone);
    else if (d.pick) pick(+d.pick);
    else if (d.go) go(d.go);
    else if ('close' in d) close();
    else if (d.filter) { S.filter = d.filter; report(true); }
    else if (d.edit) askEdit(+d.edit);
    else if (d.cancel) askCancel(+d.cancel);
    else if ('logout' in d) { S.pass = ''; admin(); }
  });
  document.addEventListener('keydown', (e) => {
    const g = e.target.closest && e.target.closest('.lot');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(+g.dataset.lot); }
    if (e.key === 'Escape' && !$('#dlg').open && (S.sel || S.mine)) close();
  });
  document.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.id === 'f') submit(e.target); if (e.target.id === 'login') login(e.target); });
  $('#q').addEventListener('input', (e) => { S.q = e.target.value; report(); });

  notice(); zoom('all'); go('map'); panel(); refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, Math.max(10, C.REFRESH_SECONDS || 15) * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
