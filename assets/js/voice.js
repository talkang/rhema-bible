/* =========================================================
   voice.js — 소리 내어 읽기(낭독) 음성 매칭 엔진  (v1.12.38)
   · 한신성경(hanshin-bible)의 speech.js 로직을 레마 바이블에 맞게 이식했습니다: Web Speech API(ko-KR),
     한글 초·중·종성 유사도, 단어/구절 매칭(follow), 겹친 결과 제거(dedupe), 조용해지면 자동 재시작.
   · 화면(DOM)은 건드리지 않는 순수 엔진입니다 — 화면은 narrate.js 가 맡습니다.
   ========================================================= */
window.FLVoice = (() => {
  const keep = c => /[가-힣0-9a-zA-Z]/.test(c);

  // 한글을 초성·중성·종성으로 나눠 비슷한 정도를 잰다 (보내사 ≈ 보내서)
  function jamo(c) {
    const code = c.charCodeAt(0) - 0xAC00;
    if (code < 0 || code > 11171) return null;
    return [Math.floor(code / 588), Math.floor((code % 588) / 28), code % 28];
  }
  function charSim(a, b) {
    if (a === b) return 1;
    const x = jamo(a), y = jamo(b);
    if (!x || !y) return 0;
    return (x[0] === y[0] ? .4 : 0) + (x[1] === y[1] ? .4 : 0) + (x[2] === y[2] ? .2 : 0);
  }

  // 들린 단어 하나를 본문(T)의 pos 다음 부분에서 찾아 끝 위치를 돌려준다. 못 찾으면 pos 그대로.
  // 짧은 단어("하고", "그의"…)는 본문에 자주 나와서 멀리 건너뛰면 엉뚱한 곳에 붙는다 → 짧을수록 엄격하게, 조금만 건너뛴다.
  // starts: 절이 시작하는 위치들 — 절을 넘어 건너뛸 때는 세 글자 이상이 거의 똑같이 들렸을 때만
  function matchWord(T, pos, w, starts) {
    const n = w.length;
    const maxSkip = n === 1 ? 0 : n === 2 ? 3 : n === 3 ? 6 : 10;
    const need = n <= 2 ? 1 : n === 3 ? .8 : .7;
    let best = -1, bestScore = 0;
    for (let s = pos; s <= Math.min(pos + maxSkip, T.length - 1); s++) {
      const crosses = s > pos && starts && starts.some(v => v > pos && v <= s);
      if (crosses && n < 3) continue;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += s + i < T.length ? charSim(w[i], T[s + i]) : 0;
      const raw = sum / n;
      if (raw < (crosses ? Math.max(need, .9) : need)) continue;
      const score = raw - (s - pos) * .03;
      if (score > bestScore) { best = s; bestScore = score; }
    }
    return best < 0 ? pos : Math.min(T.length, best + n);
  }
  // 단어를 놓쳐 막혔을 때: 최근 들린 글자 여러 개(6자 이상)를 한 덩어리로 앞쪽에서 찾아 따라잡는다.
  // 길게 맞아야 하니 엉뚱한 곳에 붙을 일이 적고, 지금 절의 다음 절 끝(limit)을 넘지는 않는다.
  function matchPhrase(T, pos, chars, limit, need) {
    const n = chars.length;
    let best = -1, bestScore = 0;
    for (let s = pos; s + n <= limit; s++) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += charSim(chars[i], T[s + i]);
      const raw = sum / n;
      if (raw < need) continue;
      const score = raw - (s - pos) * .004;
      if (score > bestScore) { best = s; bestScore = score; }
    }
    return best < 0 ? pos : best + n;
  }
  // pos가 있는 절에서 ahead 절 뒤의 시작 위치 (ahead=2면 다음 절 끝)
  function limitFor(T, pos, starts, ahead = 2) {
    if (!starts || !starts.length) return Math.min(T.length, pos + 30 * ahead);
    let k = 0;
    while (k + 1 < starts.length && starts[k + 1] <= pos) k++;
    return k + ahead < starts.length ? starts[k + ahead] : T.length;
  }

  // 이번 인식 묶음에서 들린 말(items: [{ text, final }])을 처음부터 차례로 맞춘다.
  // 돌려주는 값: pos — 지금까지 맞춘 곳(임시 결과 포함), committed — 폰이 확정한 결과까지만 맞춘 곳
  // - 단어 하나로는 들린 글자 수보다 훨씬 많이 나아가지 못한다 (훅훅 넘어가기 방지)
  // - 단어를 놓쳐 막히면 최근 들린 글자 덩어리(6자 이상)로 따라잡되 다음 절 끝까지만 (다다음 절 방지)
  //   10자 이상이 거의 똑같을 때만 몇 절 앞까지 찾는다
  // - 장 끝에 4자 이하만 남았으면 끝까지 읽은 것으로 본다 (마지막 말이 인식에서 잘리는 일이 잦다)
  function follow(T, start, items, starts) {
    let pos = start, committed = start, buf = [], from = start, heard = 0;
    for (const it of items) {
      for (const raw of String(it.text || '').split(/\s+/)) {
        const w = [...raw].filter(keep);
        if (!w.length) continue;
        heard += w.length;
        const next = matchWord(T, pos, w, starts);
        if (next !== pos && next - from <= heard * 1.25 + 4) { pos = next; buf = []; continue; }
        buf.push(...w);
        if (buf.length < 6) continue;
        const tail = buf.slice(-12);
        let r = matchPhrase(T, pos, tail, limitFor(T, pos, starts, 2), .8);
        if (r === pos && tail.length >= 10) r = matchPhrase(T, pos, tail, limitFor(T, pos, starts, 5), .9);
        if (r !== pos) { pos = r; buf = []; from = pos; heard = 0; }
      }
      if (T.length - pos <= 4 && pos > start) pos = T.length;
      if (it.final) committed = pos;
    }
    return { pos, committed };
  }
  // 글 한 덩어리를 확정 결과로 맞춘다 (시험 입력용)
  const advance = (T, pos, text, starts) => follow(T, pos, [{ text, final: true }], starts).pos;

  // 안드로이드 Chrome은 앞 결과를 다음 결과에 다시 담아 보내기도 한다 → 겹친 것은 하나로
  const flat = t => [...t].filter(keep).join("");
  function dedupe(items) {
    const out = [];
    for (const it of items) {
      const cur = flat(it.text);
      if (!cur) continue;
      const prev = out.length ? flat(out[out.length - 1].text) : "";
      if (prev && cur.startsWith(prev)) out[out.length - 1] = it;   // 앞 결과를 포함한 누적 결과
      else if (prev && prev.endsWith(cur)) continue;                  // 같은 말이 한 번 더
      else out.push(it);
    }
    return out;
  }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  // 듣기: 폰은 잠깐 조용하면 인식을 끝내므로, 켜져 있는 동안은 자동으로 다시 시작한다.
  // onSession() — 새 인식 묶음이 시작될 때, onResults(items[]) — 이번 묶음에서 들린 말 전체 [{ text, final }]
  //   final: 폰이 확정한 결과 / 아니면 말하는 도중의 임시 결과(나중에 바뀔 수 있음)
  function createListener({ onSession, onResults, onError }) {
    let rec = null, on = false;
    function begin() {
      rec = new SR();
      rec.lang = "ko-KR";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      onSession();
      rec.onresult = e => {
        const items = [];
        for (let i = 0; i < e.results.length; i++) items.push({ text: e.results[i][0].transcript, final: e.results[i].isFinal });
        onResults(items);
      };
      rec.onerror = e => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") { stop(); onError("denied"); }
        else if (e.error === "network") onError("network");
      };
      rec.onend = () => { if (on) setTimeout(() => on && begin(), 200); };
      try { rec.start(); } catch {}
    }
    function stop() {
      on = false;
      if (rec) { rec.onend = null; try { rec.stop(); } catch {} rec = null; }
    }
    return {
      get on() { return on; },
      start() {
        if (!SR) return onError("unsupported");
        if (!window.isSecureContext) return onError("insecure");
        on = true;
        begin();
      },
      stop,
    };
  }

  const ERRORS = {
    unsupported: "이 브라우저는 음성 인식을 지원하지 않아요. 안드로이드는 Chrome, 아이폰은 Safari로 열어주세요.",
    insecure: "음성 인식은 https:// 주소에서만 동작해요.",
    denied: "마이크 사용이 막혀 있어요. 브라우저 설정에서 마이크를 허용해 주세요.",
    network: "음성 인식에 인터넷 연결이 필요해요.",
  };

  return { keep, follow, advance, dedupe, supported: !!SR, createListener, ERRORS, charSim };
})();
