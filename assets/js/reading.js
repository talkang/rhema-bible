/* =========================================================
   reading.js — 성경읽기표 (66권 · 1,189장 · Bible Reading Checklist)  v1.12.38
   · 첨부 PDF(Bible Reading Checklist)의 책별 15칸 격자를 앱에 맞게 재현한 기기 안 읽기표입니다.
   · 저장: localStorage 'fl.reading.v1'  { v:1, checks:{ "01.1": { at:ISO, via:'voice'|'manual' }, … }, updated }
     (책 번호는 레마 바이블 책 id 그대로 '01'~'66', 장은 1부터)
   · 낭독(narrate.js)이 장을 끝까지 읽으면 markDone(…, 'voice')를 불러 이 격자의 칸을 저절로 채웁니다.
   · 화면: ≡ 목차 시트의 「읽기표」 칩 → #sheet-reading
       상단 요약(읽은 장/1,189장 · 퍼센트 · 진행 막대) · 구약/신약/전체 · 체크/열기 모드
       책마다 이름 + 읽은수/전체장 + 격자(넓은 화면 15칸, 좁은 폰도 15칸 촘촘하게)
       하단 읽기표 초기화(두 번 눌러 확인)
   ========================================================= */
window.FLReading = (() => {
  'use strict';
  const LS = 'fl.reading.v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CANON = [["01","창세기",50],["02","출애굽기",40],["03","레위기",27],["04","민수기",36],["05","신명기",34],["06","여호수아",24],["07","사사기",21],["08","룻기",4],["09","사무엘상",31],["10","사무엘하",24],["11","열왕기상",22],["12","열왕기하",25],["13","역대상",29],["14","역대하",36],["15","에스라",10],["16","느헤미야",13],["17","에스더",10],["18","욥기",42],["19","시편",150],["20","잠언",31],["21","전도서",12],["22","아가",8],["23","이사야",66],["24","예레미야",52],["25","예레미야애가",5],["26","에스겔",48],["27","다니엘",12],["28","호세아",14],["29","요엘",3],["30","아모스",9],["31","오바댜",1],["32","요나",4],["33","미가",7],["34","나훔",3],["35","하박국",3],["36","스바냐",3],["37","학개",2],["38","스가랴",14],["39","말라기",4],["40","마태복음",28],["41","마가복음",16],["42","누가복음",24],["43","요한복음",21],["44","사도행전",28],["45","로마서",16],["46","고린도전서",16],["47","고린도후서",13],["48","갈라디아서",6],["49","에베소서",6],["50","빌립보서",4],["51","골로새서",4],["52","데살로니가전서",5],["53","데살로니가후서",3],["54","디모데전서",6],["55","디모데후서",4],["56","디도서",3],["57","빌레몬서",1],["58","히브리서",13],["59","야고보서",5],["60","베드로전서",5],["61","베드로후서",3],["62","요한1서",5],["63","요한2서",1],["64","요한3서",1],["65","유다서",1],["66","요한계시록",22]];
  /* 공개 사이트처럼 아직 번역본을 불러오지 않아 목차가 없을 때도 66권 격자는 그대로 보입니다 */
  const CANON_BOOKS = CANON.map(a => ({ id: a[0], name: a[1], nc: a[2] }));
  let cfg = null;
  let D = { v: 1, checks: {}, updated: '' };
  let loaded = false;
  let bound = false;
  const st = { tab: 'ot', mode: 'check', confirmReset: false };
  const WIDE_MQ = (typeof window.matchMedia === 'function') ? window.matchMedia('(min-width:1100px)') : null;
  let wideNow = !!(WIDE_MQ && WIDE_MQ.matches);

  function configure(c) { cfg = c || {}; }

  function books() {
    let list = [];
    try { list = (cfg && cfg.books && cfg.books()) || []; } catch (e) { list = []; }
    return (list && list.length) ? list : CANON_BOOKS;
  }
  function totalChapters() {
    return books().reduce((a, b) => a + (b.nc || 0), 0) || 1189;
  }
  function keyOf(bk, ch) { return bk + '.' + ch; }
  function bookOf(bk) { return books().find(b => b.id === bk) || null; }
  function valid(bk, ch) {
    const b = bookOf(bk);
    return !!(b && ch >= 1 && ch <= (b.nc || 0));
  }

  /* ---------------- 저장 ---------------- */
  function load() {
    loaded = true;
    let raw = null;
    try { raw = localStorage.getItem(LS); } catch (e) {}
    D = { v: 1, checks: {}, updated: '' };
    if (!raw) return D;
    try {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        if (o.checks && typeof o.checks === 'object') D.checks = o.checks;
        if (o.updated) D.updated = String(o.updated);
      }
    } catch (e) {}
    // 없는 책·장은 버립니다 (자료가 바뀌었거나 손상된 경우)
    if (books().length) {
      for (const k of Object.keys(D.checks)) {
        const p = k.split('.');
        if (!valid(p[0], +p[1])) delete D.checks[k];
      }
    }
    return D;
  }
  function ensure() { if (!loaded) load(); return D; }
  function save() {
    D.updated = new Date().toISOString();
    try { localStorage.setItem(LS, JSON.stringify(D)); } catch (e) {}
  }

  function isChecked(bk, ch) { ensure(); return !!D.checks[keyOf(bk, ch)]; }
  function checkOf(bk, ch) { ensure(); return D.checks[keyOf(bk, ch)] || null; }
  function setCheck(bk, ch, on, via) {
    ensure();
    if (!valid(bk, ch)) return false;
    const k = keyOf(bk, ch);
    if (on) D.checks[k] = { at: new Date().toISOString(), via: via || 'manual' };
    else delete D.checks[k];
    save();
    syncCell(bk, ch);
    syncSummary();
    return !!on;
  }
  function toggle(bk, ch, via) {
    ensure();
    if (isChecked(bk, ch)) return setCheck(bk, ch, false, via);
    return setCheck(bk, ch, true, via || 'manual');
  }
  /* 낭독 완독 · 수동 완독 — 읽기표에 체크 */
  function markDone(bk, ch, via) {
    return setCheck(bk, ch, true, via || 'voice');
  }
  function count() {
    ensure();
    return Object.keys(D.checks).length;
  }
  function bookDone(bk) {
    ensure();
    let n = 0;
    for (const k of Object.keys(D.checks)) if (k.startsWith(bk + '.')) n++;
    return n;
  }
  function reset() {
    ensure();
    D.checks = {};
    save();
    if ($('#rdBooks')) render();
  }
  function data() { ensure(); return JSON.parse(JSON.stringify(D)); }

  /* ---------------- 화면 ---------------- */
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function bookRowHtml(b) {
    const nc = b.nc || 0;
    let cells = '';
    for (let c = 1; c <= nc; c++) {
      const on = isChecked(b.id, c);
      cells += '<button type="button" class="rdcell' + (on ? ' on' : '') + '" data-bk="' + esc(b.id) + '" data-ch="' + c +
        '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(b.name + ' ' + c + '장') + '">' + c + '</button>';
    }
    return '<div class="rdbook" data-bk="' + esc(b.id) + '">' +
      '<div class="rdbook-l"><span class="rdbook-n">' + esc(b.name) + '</span>' +
        '<span class="rdbook-c" data-cnt="' + esc(b.id) + '">' + bookDone(b.id) + '/' + nc + '</span></div>' +
      '<div class="rdbook-g" role="group" aria-label="' + esc(b.name) + '">' + cells + '</div>' +
    '</div>';
  }

  function visibleBooks() {
    const all = books();
    if (st.tab === 'ot') return all.filter(b => +b.id <= 39);
    if (st.tab === 'nt') return all.filter(b => +b.id >= 40);
    return all;
  }

  function renderBooks() {
    const box = $('#rdBooks');
    if (!box) return;
    const list = visibleBooks();
    if (!list.length) {
      box.innerHTML = '<div class="rd-empty">성경 목차를 불러오면 읽기표가 나타납니다</div>';
    } else {
      /* 넓은 화면(태블릿 가로·PC)에서는 PDF 처럼 책 목록을 두 단으로 나란히 */
      const half = Math.ceil(list.length / 2);
      const cols = (wideNow && list.length > 10) ? [list.slice(0, half), list.slice(half)] : [list];
      box.innerHTML = '<div class="rdcols">' + cols.map(col =>
        '<div class="rdcol">' + col.map(bookRowHtml).join('') + '</div>').join('') + '</div>';
    }
    box.scrollTop = 0;
    const sheet = $('#sheet-reading');
    if (sheet) sheet.scrollTop = 0;
    syncSummary();
  }

  function syncCell(bk, ch) {
    const cell = $('#rdBooks .rdcell[data-bk="' + bk + '"][data-ch="' + ch + '"]');
    if (!cell) return;
    const on = isChecked(bk, ch);
    cell.classList.toggle('on', on);
    cell.setAttribute('aria-pressed', on ? 'true' : 'false');
    const b = bookOf(bk);
    const cnt = $('#rdBooks .rdbook-c[data-cnt="' + bk + '"]');
    if (cnt && b) cnt.textContent = bookDone(bk) + '/' + (b.nc || 0);
  }

  function syncSummary() {
    const total = totalChapters();
    const done = count();
    const pct = total ? Math.round(done / total * 1000) / 10 : 0;
    const d = $('#rdDone'), t = $('#rdTotal'), p = $('#rdPct'), bar = $('#rdBar');
    if (d) d.textContent = fmt(done);
    if (t) t.textContent = '/ ' + fmt(total) + '장';
    if (p) p.textContent = (pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)) + '%';
    if (bar) bar.style.width = (total ? Math.min(100, done / total * 100) : 0) + '%';
    const sub = $('#rdSub');
    if (sub) sub.textContent = (cfg && cfg.trName && cfg.trName()) ? '66권 · 1,189장' : '66권 · 1,189장';
    // 탭 · 모드 단추 표시
    $$('#rdTest button').forEach(b => {
      const on = b.dataset.v === st.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('#rdMode button').forEach(b => {
      const on = b.dataset.v === st.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const hint = $('#rdHint');
    if (hint) hint.textContent = st.mode === 'open'
      ? '칸을 누르면 그 장이 열립니다 — 체크하려면 「체크」로 바꾸세요'
      : '칸을 누르면 읽은 장으로 체크되고, 다시 누르면 풀립니다';
  }

  function renderFoot() {
    const f = $('#rdFoot');
    if (!f) return;
    if (st.confirmReset) {
      f.innerHTML = '<span class="rd-confirm-tx">읽은 장을 모두 지울까요?</span>' +
        '<button type="button" class="rd-link" id="rdResetNo">취소</button>' +
        '<button type="button" class="rd-link rd-danger" id="rdResetYes">지우기</button>';
      const no = $('#rdResetNo'), yes = $('#rdResetYes');
      if (no) no.onclick = () => { st.confirmReset = false; renderFoot(); };
      if (yes) yes.onclick = () => { st.confirmReset = false; reset(); renderFoot(); if (cfg && cfg.toast) cfg.toast('읽기표를 비웠습니다'); };
    } else {
      f.innerHTML = '<button type="button" class="rd-link rd-reset" id="rdReset">읽기표 초기화</button>';
      const r = $('#rdReset');
      if (r) r.onclick = () => { st.confirmReset = true; renderFoot(); };
    }
  }

  function render() {
    ensure();
    if (!bound) bind();
    renderBooks();
    renderFoot();
  }

  function bind() {
    if (bound) return;
    bound = true;
    const close = $('#rdClose');
    if (close) close.onclick = () => { if (cfg && cfg.close) cfg.close(); else if (window.FLApp) FLApp.closeSheets(); };
    const voice = $('#rdVoice');
    if (voice) voice.onclick = () => { if (cfg && cfg.narrateCurrent) cfg.narrateCurrent(); };
    $$('#rdTest button').forEach(b => b.onclick = () => { st.tab = b.dataset.v; renderBooks(); });
    $$('#rdMode button').forEach(b => b.onclick = () => { st.mode = b.dataset.v; syncSummary(); });
    const box = $('#rdBooks');
    if (box) box.addEventListener('click', e => {
      const cell = e.target.closest && e.target.closest('.rdcell');
      if (!cell) return;
      const bk = cell.getAttribute('data-bk');
      const ch = +cell.getAttribute('data-ch');
      if (st.mode === 'open') {
        if (cfg && cfg.openChapter) cfg.openChapter(bk, ch);
        return;
      }
      toggle(bk, ch, 'manual');
    });
    if (WIDE_MQ && WIDE_MQ.addEventListener) WIDE_MQ.addEventListener('change', e => {
      wideNow = !!e.matches;
      const sh = $('#sheet-reading');
      if (sh && sh.classList.contains('on')) renderBooks();
    });
  }

  /* ≡ 목차 시트의 「읽기표」 칩 → 이 시트를 연다 */
  function open() {
    ensure();
    bind();
    if (cfg && cfg.openSheet) cfg.openSheet('sheet-reading');
    st.confirmReset = false;
    render();
  }

  /* 시트가 이미 열려 있을 때(예: 낭독 완독 자동 체크)만 다시 그립니다 */
  function refreshIfOpen() {
    const sh = $('#sheet-reading');
    if (sh && sh.classList.contains('on')) { renderFoot(); syncSummary(); }
  }

  return {
    configure, open, render, refreshIfOpen, bind,
    load, data, count, totalChapters, isChecked, checkOf, bookDone,
    toggle, setCheck, markDone, reset,
    tab: (v) => { st.tab = v; if ($('#rdBooks')) renderBooks(); },
    mode: (v) => { st.mode = v; syncSummary(); },
    state: () => ({ tab: st.tab, mode: st.mode, count: count(), total: totalChapters(), confirmReset: st.confirmReset })
  };
})();
