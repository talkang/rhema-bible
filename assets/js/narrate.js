/* =========================================================
   narrate.js — 소리 내어 읽기(낭독) 전체 화면 오버레이  v1.12.38
   · 평소 본문(8색·고딕/명조 조판)은 건드리지 않고, 「낭독」을 눌렀을 때만 #flnarrate 가 열립니다.
   · 현재 번역본의 현재 장 본문을 글자 하나하나 span 으로 그려, 읽은 글자에 불이 켜지고 다음 글자가 표시됩니다.
   · FLVoice(음성 매칭)로 듣고, 끝까지 읽으면 FLReading.markDone() 으로 읽기표의 그 장 칸이 저절로 체크됩니다.
   · 읽던 곳 이어 읽기: localStorage 'fl.narrate.pos.v1' (최대 30개 · 2주)
   · 검증용 헬퍼(화면엔 보이지 않음): FLNarrate.testFeed(text) · FLNarrate.text() · FLNarrate.state()
   ========================================================= */
window.FLNarrate = (() => {
  'use strict';
  const SP = window.FLVoice;
  const LS_POS = 'fl.narrate.pos.v1';
  const LS_FS = 'fl.narrate.fs.v1';
  const KEEP_MS = 14 * 24 * 3600 * 1000;   // 2주
  const MAX_POS = 30;
  const FS = [18, 20, 23, 26, 30, 34];
  const NARR_HIST = (typeof location !== 'undefined' && /^https?:$/.test(location.protocol));

  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let cfg = { getChapter: null, trName: () => '', navOf: null, onGoto: null, onComplete: null, toast: null };

  let el = null, passageEl = null, bodyEl = null, titleEl = null, eyebrowEl = null, subEl = null, barEl = null;
  let statusEl = null, micBtn = null, micTx = null, prevBtn = null, nextBtn = null, restartBtn = null, markBtn = null, fsBtn = null;
  let doneEl = null, doneTx = null, doneNext = null;
  let isOpen = false, bound = false;

  let cur = { bk: '', ch: 1, name: '' };
  let nav = { prev: null, next: null };
  let V = [];                 // 절 [{ n, text }] — 제목(h)은 V 에 넣지 않습니다
  let T = [], tSpan = [], disp = [], tDisp = [], vStart = [], vEnd = [], vEls = [];
  let lit = 0, done = 0, litDisp = 0, sessionStart = 0, nextSpan = null, finished = false, commitTimer = null;
  let spoken = new Set();
  let L = null;
  let openSeq = 0;
  let micErr = null;
  let fsIdx = 1;

  function configure(c) { cfg = Object.assign({}, cfg, c || {}); }

  /* ---------------- 저장 (읽던 곳) ---------------- */
  function keyNow() { return cur.bk + '.' + cur.ch; }
  function posMap() {
    try { const o = JSON.parse(localStorage.getItem(LS_POS) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  }
  function savePos() {
    if (!(T.length && done > 0 && done < T.length) || finished) return;
    const m = posMap(), now = Date.now();
    const v = V[verseAt(done)];
    m[keyNow()] = { lit: done, len: T.length, verse: (v && v.n) || null, pct: Math.round(done / T.length * 100), at: now,
      spoken: Array.from(spoken).slice(0, 400) };
    const ents = Object.entries(m)
      .filter(([, x]) => x && now - (x.at || 0) <= KEEP_MS)
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
      .slice(0, MAX_POS);
    const out = {};
    for (const [k, x] of ents) out[k] = x;
    try { localStorage.setItem(LS_POS, JSON.stringify(out)); } catch (e) {}
  }
  function clearPos() {
    const m = posMap();
    if (!m[keyNow()]) return;
    delete m[keyNow()];
    try { localStorage.setItem(LS_POS, JSON.stringify(m)); } catch (e) {}
  }
  function savedPos() {
    const x = posMap()[keyNow()];
    return (x && x.len && x.lit) ? x : null;
  }

  /* ---------------- 글자 크기 ---------------- */
  function loadFs() {
    try { const x = parseInt(localStorage.getItem(LS_FS), 10); if (x >= 0 && x < FS.length) fsIdx = x; } catch (e) {}
  }
  function applyFs() {
    if (el) el.style.setProperty('--nfs', FS[fsIdx] + 'px');
  }
  function cycleFs() {
    fsIdx = (fsIdx + 1) % FS.length;
    try { localStorage.setItem(LS_FS, String(fsIdx)); } catch (e) {}
    applyFs();
    if (cfg.toast) cfg.toast('글자 크기 ' + FS[fsIdx]);
  }

  /* ---------------- 화면 만들기 ---------------- */
  function build() {
    if (el) return;
    loadFs();
    el = document.createElement('div');
    el.className = 'narr';
    el.id = 'flnarrate';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '소리 내어 읽기');
    el.innerHTML =
      '<header class="narr-head">' +
        '<button type="button" class="narr-back" id="narrBack" aria-label="뒤로">‹</button>' +
        '<div class="narr-titles">' +
          '<div class="narr-eyebrow" id="narrEyebrow">소리 내어 읽기</div>' +
          '<div class="narr-title"><span id="narrTitle">창세기 1장</span><span class="narr-sub" id="narrSub"></span></div>' +
        '</div>' +
        '<button type="button" class="narr-fs" id="narrFont" aria-label="글자 크기" title="글자 크기">가</button>' +
      '</header>' +
      '<div class="narr-prog"><i id="narrBar"></i></div>' +
      '<div class="narr-body" id="narrBody"><div class="narr-passage" id="narrPassage"></div></div>' +
      '<div class="narr-done" id="narrDone" hidden>' +
        '<span class="narr-done-tx" id="narrDoneTx"></span>' +
        '<button type="button" class="narr-done-next" id="narrDoneNext">다음 장 낭독</button>' +
      '</div>' +
      '<footer class="narr-dock">' +
        '<div class="narr-status" id="narrStatus" role="status"></div>' +
        '<div class="narr-ctrl">' +
          '<button type="button" class="narr-side" id="narrPrev" aria-label="이전 장">이전 장</button>' +
          '<button type="button" class="narr-mic" id="narrMic" aria-pressed="false">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="1.5" width="6" height="12" rx="3"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5V22"/></svg>' +
            '<span id="narrMicTx">소리 내어 읽기</span>' +
          '</button>' +
          '<button type="button" class="narr-side" id="narrNext" aria-label="다음 장">다음 장</button>' +
        '</div>' +
        '<div class="narr-links">' +
          '<button type="button" class="narr-link" id="narrRestart" hidden>처음부터</button>' +
          '<button type="button" class="narr-link" id="narrMark">이 장 완독 체크</button>' +
          '<button type="button" class="narr-link" id="narrClose">닫기</button>' +
        '</div>' +
        '<p class="narr-priv">마이크로 들어온 음성은 저장하지 않아요</p>' +
      '</footer>';
    document.body.appendChild(el);

    passageEl = $('#narrPassage', el); bodyEl = $('#narrBody', el);
    titleEl = $('#narrTitle', el); eyebrowEl = $('#narrEyebrow', el); subEl = $('#narrSub', el);
    barEl = $('#narrBar', el); statusEl = $('#narrStatus', el);
    micBtn = $('#narrMic', el); micTx = $('#narrMicTx', el);
    prevBtn = $('#narrPrev', el); nextBtn = $('#narrNext', el);
    restartBtn = $('#narrRestart', el); markBtn = $('#narrMark', el); fsBtn = $('#narrFont', el);
    doneEl = $('#narrDone', el); doneTx = $('#narrDoneTx', el); doneNext = $('#narrDoneNext', el);
    applyFs();

    $('#narrBack', el).onclick = () => close();
    $('#narrClose', el).onclick = () => close();
    fsBtn.onclick = cycleFs;
    micBtn.onclick = () => micToggle();
    prevBtn.onclick = () => { if (nav.prev) goChapter(nav.prev.bk, nav.prev.ch, false); };
    nextBtn.onclick = () => { if (nav.next) goChapter(nav.next.bk, nav.next.ch, false); };
    doneNext.onclick = () => { if (nav.next) goChapter(nav.next.bk, nav.next.ch, true); };
    restartBtn.onclick = () => resetToStart(true);
    markBtn.onclick = () => {
      if (!T.length || !V.length) return;
      completeChapter('manual');
    };

    L = SP.createListener({
      onSession: () => { sessionStart = done; },
      onResults: items => {
        if (!T.length || finished) return;
        const list = SP.dedupe(items);
        const r = SP.follow(T, sessionStart, list, vStart);
        setProgress(r.pos, r.committed);
      },
      onError: code => {
        micErr = code;
        setStatus(SP.ERRORS[code] || '음성 인식을 쓸 수 없어요.', true);
        if (code !== 'network') { try { L.stop(); } catch (e) {} setMicUI(false, true); }
      },
    });

    document.addEventListener('keydown', e => {
      if (isOpen && e.key === 'Escape') { e.preventDefault(); close(); }
    });
    /* v1.12.40 — 낭독 화면에서도 두 손가락 핀치로 글자 크기만 바꿉니다(화면은 늘어나지 않음).
       브라우저 기본 확대는 app.js 의 두 손가락 가드가 문서 전체에서 막습니다. */
    let nDist0 = 0, nIdx0 = 1;
    const nStart = t => {
      nDist0 = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
      nIdx0 = fsIdx;
    };
    el.addEventListener('touchstart', e => {
      if (e.touches.length === 2) { e.preventDefault(); nStart(e.touches); }
    }, { passive: false });
    el.addEventListener('touchmove', e => {
      if (e.touches.length !== 2 || !nDist0) return;
      e.preventDefault();
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const next = Math.max(0, Math.min(FS.length - 1, Math.round(nIdx0 + Math.log2(d / nDist0) * 2)));
      if (next !== fsIdx) {
        fsIdx = next;
        try { localStorage.setItem(LS_FS, String(fsIdx)); } catch (err) {}
        applyFs();
        if (cfg.toast) cfg.toast('글자 크기 ' + FS[fsIdx]);
      }
    }, { passive: false });
    const nEnd = e => { if (!e.touches || e.touches.length === 0) nDist0 = 0; };
    el.addEventListener('touchend', nEnd, { passive: true });
    el.addEventListener('touchcancel', nEnd, { passive: true });
    bound = true;
  }

  function setStatus(msg, warn) {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.classList.toggle('warn', !!warn);
  }
  function showDone(msg) {
    if (!doneEl) return;
    doneTx.textContent = msg;
    doneEl.hidden = false;
    doneNext.hidden = !(nav && nav.next);
  }
  function hideDone() { if (doneEl) doneEl.hidden = true; }

  function syncRestart() {
    if (restartBtn) restartBtn.hidden = (L && L.on) || lit <= 0 || lit >= T.length;
  }
  function setMicUI(really, keepStatus) {
    if (!micBtn) return;
    micBtn.classList.toggle('on', !!really);
    micBtn.setAttribute('aria-pressed', really ? 'true' : 'false');
    if (micTx) micTx.textContent = really ? '듣는 중 · 멈추기' : (lit > 0 && lit < T.length ? '이어서 읽기' : '소리 내어 읽기');
    el.classList.toggle('listening', !!really);
    syncRestart();
    if (!keepStatus) {
      setStatus(really ? '천천히 또박또박 읽어 주세요'
        : (lit > 0 && lit < T.length ? '멈췄어요 · 다음에 열어도 여기부터 이어 읽어요' : '마이크를 누르고 소리 내어 읽어 보세요'));
    }
  }

  /* ---------------- 그리기 · 따라가기 ---------------- */
  function verseAt(pos) {
    const vi = vEnd.findIndex(e => e > pos);
    return vi < 0 ? Math.max(0, V.length - 1) : vi;
  }
  function lastVerseNo() {
    let top = 0;
    for (const v of V) if ((v.n || 0) > top) top = v.n;
    return top;
  }
  function updateSub() {
    if (!subEl) return;
    if (!V.length) { subEl.textContent = ''; return; }
    const v = V[Math.min(verseAt(Math.min(lit, Math.max(0, T.length - 1))), V.length - 1)];
    const last = lastVerseNo();
    subEl.textContent = (v && v.n ? v.n + '절' : '') + (last ? ' / ' + last + '절' : '');
  }
  function followLit() {
    if (!bodyEl || !tSpan.length) return;
    const sp = tSpan[Math.min(lit, T.length - 1)];
    if (!sp) return;
    const r = sp.getBoundingClientRect(), br = bodyEl.getBoundingClientRect();
    if (!br.height) return;
    if (r.top > br.top + br.height * .62 || r.top < br.top + 36) {
      bodyEl.scrollBy({ top: r.top - br.top - br.height * .35, behavior: 'smooth' });
    }
  }
  function paint(spokenFrom, spokenTo) {
    if (spokenFrom === undefined || spokenFrom === null) spokenFrom = null;
    if (spokenTo === undefined) spokenTo = done;
    const target = lit ? tDisp[lit - 1] + 1 : 0;
    if (target < litDisp) for (let i = target; i < litDisp; i++) disp[i].classList.remove('lit');
    else for (let i = litDisp; i < target; i++) disp[i].classList.add('lit');
    litDisp = target;
    if (nextSpan) nextSpan.classList.remove('next');
    /* 다음 읽을 글자 — 듣는 중이거나, 멈춘 자리(이어 읽기)가 있을 때 표시 */
    nextSpan = ((L && L.on) || lit > 0) && lit < T.length ? tSpan[lit] : null;
    if (nextSpan) nextSpan.classList.add('next');
    if (barEl) barEl.style.width = (T.length ? (lit / T.length) * 100 : 0) + '%';
    updateSub();
    vEls.forEach((p, vi) => {
      p.classList.toggle('read', vEnd[vi] > vStart[vi] && vEnd[vi] <= lit);
      if (spokenFrom !== null && vEnd[vi] > vStart[vi] && vEnd[vi] > spokenFrom && vEnd[vi] <= spokenTo) spoken.add(vi);
    });
    syncRestart();
    followLit();
  }

  function setProgress(pos, committed) {
    if (finished) return;
    const prevDone = done;
    if (committed > done) done = committed;
    const show = Math.max(done, pos);
    if (show === lit && done === prevDone) return;
    const prevLit = lit;
    lit = show;
    paint(prevDone, done);
    if (done > prevDone) savePos();
    clearTimeout(commitTimer);
    // 임시 결과가 1.2초 동안 바뀌지 않으면 확정으로 본다 (폰이 확정을 늦게 주는 경우)
    if (lit > done) commitTimer = setTimeout(() => setProgress(lit, lit), 1200);
    if (done >= T.length) finish();
  }

  /* 절을 누르면 그 절부터 읽기 (건너뛴 절은 읽은 것으로 세지 않음) */
  function jumpTo(vi) {
    if (finished || !V.length || vi < 0 || vi >= V.length) return;
    clearTimeout(commitTimer);
    lit = done = vStart[vi];
    hideDone();
    paint();
    savePos();
    if (L.on) { L.stop(); L.start(); }
    setStatus(V[vi].n ? V[vi].n + '절부터 읽어요' : '처음부터 읽어요');
    syncRestart();
  }

  /* 처음부터 */
  function resetToStart(scroll) {
    clearTimeout(commitTimer);
    finished = false;
    lit = 0; done = 0;
    spoken.clear();
    clearPos();
    hideDone();
    if (L.on) L.stop();
    setMicUI(false, true);
    paint();
    setStatus('처음부터 다시 읽어요');
    if (scroll && bodyEl) bodyEl.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* 마이크 켜기/끄기 */
  function micToggle() {
    if (!T.length) return;
    if (L.on) {
      if (lit > done && !finished) setProgress(lit, lit);
      L.stop();
      savePos();
      setMicUI(false);
      paint();
      return;
    }
    if (finished || (lit >= T.length && T.length)) resetToStart(false);
    micErr = null;
    L.start();
    const ok = L.on && !micErr;
    setMicUI(ok, !!micErr);
    if (ok) paint();
  }

  /* 끝까지 읽음 → 읽기표 자동 체크 */
  function finish() {
    clearTimeout(commitTimer);
    const readable = V.filter((_, vi) => vEnd[vi] > vStart[vi]).length;
    const ok = readable > 0 && spoken.size >= Math.ceil(readable * .9);
    if (!ok) {
      setStatus('건너뛴 절이 있어 완독으로 체크하지 않았어요 — 빠진 절을 눌러 다시 읽어 보세요', true);
      return;
    }
    completeChapter('voice');
  }

  function completeChapter(via) {
    finished = true;
    clearTimeout(commitTimer);
    if (L.on) L.stop();
    clearPos();
    let label = (cur.name || '') + ' ' + cur.ch + '장';
    if (cfg.onComplete) {
      try {
        const r = cfg.onComplete(cur.bk, cur.ch, via || 'voice');
        if (r && r.label) label = r.label;
      } catch (e) {}
    }
    setMicUI(false, true);
    setStatus(via === 'voice' ? '끝까지 읽었어요' : '이 장을 완독으로 체크했어요');
    paint();
    showDone(label + ' 완독 · 읽기표에 체크했어요');
    if (window.FLReading && FLReading.refreshIfOpen) { try { FLReading.refreshIfOpen(); } catch (e) {} }
  }

  /* ---------------- 장 불러오기 ---------------- */
  async function loadChapter(bk, ch, opts) {
    opts = opts || {};
    const seq = ++openSeq;
    clearTimeout(commitTimer);
    if (T.length && done > 0 && done < T.length && !finished) savePos();
    if (L.on) L.stop();
    hideDone();
    finished = false; lit = 0; done = 0; litDisp = 0; spoken.clear();
    T = []; tSpan = []; disp = []; tDisp = []; vStart = []; vEnd = []; vEls = []; V = [];
    cur.bk = bk; cur.ch = ch; cur.name = '';
    nav = { prev: null, next: null };
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    if (barEl) barEl.style.width = '0%';
    if (subEl) subEl.textContent = '';
    if (statusEl) setStatus('본문을 불러오는 중…');
    if (passageEl) passageEl.innerHTML = '<div class="narr-empty">불러오는 중…</div>';
    if (micBtn) { micBtn.disabled = true; micBtn.classList.remove('on'); }
    if (micTx) micTx.textContent = '소리 내어 읽기';
    if (markBtn) markBtn.disabled = true;
    if (restartBtn) restartBtn.hidden = true;
    if (titleEl) titleEl.textContent = ch + '장';
    if (eyebrowEl) eyebrowEl.textContent = '소리 내어 읽기' + (cfg.trName && cfg.trName() ? ' · ' + cfg.trName() : '');

    let info = null;
    try { info = await cfg.getChapter(bk, ch); } catch (e) { info = null; }
    if (seq !== openSeq || !isOpen) return;

    nav = { prev: null, next: null };
    if (cfg.navOf) { try { nav = cfg.navOf(bk, ch) || nav; } catch (e) {} }
    cur.name = (info && info.name) || (nav.cur && nav.cur.name) || '';
    if (titleEl) titleEl.textContent = (cur.name ? cur.name + ' ' : '') + ch + '장';
    if (eyebrowEl) eyebrowEl.textContent = '소리 내어 읽기' + (cfg.trName && cfg.trName() ? ' · ' + cfg.trName() : '');
    if (prevBtn) prevBtn.disabled = !nav.prev;
    if (nextBtn) nextBtn.disabled = !nav.next;

    passageEl.innerHTML = '';
    const items = (info && info.verses) || [];
    let vi = -1;
    for (const item of items) {
      if (item.h) {
        const hd = document.createElement('div');
        hd.className = 'narr-h';
        hd.textContent = item.h;
        passageEl.appendChild(hd);
        continue;
      }
      vi++;
      V.push(item);
      vStart[vi] = T.length;
      const p = document.createElement('p');
      p.className = 'nv';
      p.dataset.vi = String(vi);
      if (item.n !== undefined && item.n !== null) {
        const num = document.createElement('span');
        num.className = 'nvn';
        num.textContent = String(item.n);
        p.appendChild(num);
      }
      for (const c of Array.from(String(item.text || ''))) {
        const sp = document.createElement('span');
        sp.className = 'nch';
        sp.textContent = c;
        p.appendChild(sp);
        disp.push(sp);
        if (SP.keep(c)) { T.push(c); tSpan.push(sp); tDisp.push(disp.length - 1); }
      }
      vEnd[vi] = T.length;
      p.addEventListener('click', () => jumpTo(vi));
      passageEl.appendChild(p);
      vEls.push(p);
    }

    if (!V.length || !T.length) {
      passageEl.innerHTML = '<div class="narr-empty">' + esc((info && info.why) || '이 장의 본문이 없어 소리 내어 읽을 수 없어요') + '</div>';
      if (micBtn) micBtn.disabled = true;
      if (markBtn) markBtn.disabled = true;
      setStatus('본문이 없어 소리 내어 읽을 수 없어요', true);
      return;
    }
    if (micBtn) micBtn.disabled = false;
    if (markBtn) markBtn.disabled = false;

    // 읽던 곳 이어 읽기 — 본문 글자 수가 같고 중간에서 멈춘 자리가 있을 때만
    const saved = savedPos();
    let resumed = false;
    if (saved && saved.len === T.length && saved.lit > 0 && saved.lit < T.length) {
      lit = done = saved.lit;
      (saved.spoken || []).forEach(x => { if (x >= 0 && x < V.length) spoken.add(x); });
      resumed = true;
    }
    paint();
    setMicUI(false, true);
    if (resumed) {
      const v = V[verseAt(lit)];
      setStatus('지난번 읽던 곳' + (v && v.n ? ' (' + v.n + '절)' : '') + '부터 이어서 읽을 수 있어요');
      if (micTx) micTx.textContent = '이어서 읽기';
    } else {
      setStatus('마이크를 누르고 소리 내어 읽어 보세요');
    }
    syncRestart();
    if (opts.autoStart) micToggle();
  }

  async function goChapter(bk, ch, autoStart) {
    if (cfg.onGoto) { try { cfg.onGoto(bk, ch); } catch (e) {} }
    await loadChapter(bk, ch, { autoStart: !!autoStart });
  }

  /* ---------------- 열기 · 닫기 ---------------- */
  function open(bk, ch) {
    build();
    const wasOpen = isOpen;
    isOpen = true;
    el.hidden = false;
    requestAnimationFrame(() => { if (isOpen) el.classList.add('on'); });
    document.body.classList.add('narr-on');
    if (!wasOpen && NARR_HIST) {
      try { if (!history.state || !history.state.narr) history.pushState({ narr: 1 }, ''); } catch (e) {}
      window.addEventListener('popstate', onPop);
    }
    loadChapter(bk, ch, {});
  }

  function onPop() {
    if (!isOpen) return;
    close(true);
    if (document.querySelector('.sheet.on') && (!history.state || history.state.fl !== 'sheet')) {
      try { history.pushState({ fl: 'sheet' }, ''); } catch (e) {}
    }
  }

  function close(fromPop) {
    if (!el || !isOpen) return;
    isOpen = false;
    clearTimeout(commitTimer);
    if (L && L.on) L.stop();
    if (T.length && done > 0 && done < T.length && !finished) savePos();
    el.classList.remove('on', 'listening');
    document.body.classList.remove('narr-on');
    window.removeEventListener('popstate', onPop);
    setTimeout(() => { if (!isOpen && el) el.hidden = true; }, 220);
    if (NARR_HIST && !fromPop) {
      if (history.state && history.state.narr) {
        window.__flSelfBack = (window.__flSelfBack || 0) + 1;
        window.__flSelfBackAt = Date.now();
        try { history.back(); } catch (e) {}
      }
    }
  }

  /* ---------------- 검증용 헬퍼 (화면엔 보이지 않음) ---------------- */
  function state() {
    return {
      open: isOpen, bk: cur.bk, ch: cur.ch, name: cur.name,
      title: titleEl ? titleEl.textContent : '',
      len: T.length, lit: lit, done: done, finished: finished, spoken: spoken.size,
      verses: V.length, micOn: !!(L && L.on), micTx: micTx ? micTx.textContent : '',
      micDisabled: micBtn ? micBtn.disabled : null,
      status: statusEl ? statusEl.textContent : '',
      banner: !!(doneEl && !doneEl.hidden), bannerTx: doneTx ? doneTx.textContent : '',
      doneNext: !!(doneNext && !doneNext.hidden),
      prev: !!(nav && nav.prev), next: !!(nav && nav.next),
      litCount: litDisp, nextMarked: !!(nextSpan && nextSpan.classList.contains('next')),
      fs: FS[fsIdx]
    };
  }
  function testFeed(text) {
    if (!T.length || finished) return state();
    const list = SP.dedupe([{ text: String(text), final: true }]);
    const r = SP.follow(T, done, list, vStart);
    setProgress(r.pos, r.committed);
    return state();
  }

  return {
    configure, open, close, goChapter, loadChapter,
    state, testFeed, text: () => T.join(''), jumpTo,
    isOpen: () => isOpen,
    savedPos: () => savedPos(),
    posAll: () => posMap(),
    _SP: SP
  };
})();
