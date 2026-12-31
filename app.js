// 介護福祉士 過去問アプリ
//
// 記録の形（progress）
//   progress = {
//     v: 1,
//     q: { "<問題ID・一問一答ID・用語ID>": { n:解いた回数, c:正解回数, last:最後に答えた日時ms, box:0-5, due:次の復習日ms,
//            flag?:true, ft?:★を変えた日時, u?:1（自信なし）, ut?:自信なしを変えた日時,
//            h?:[(ミリ秒-H0MS)*2+正誤, …]（過去問だけ、直近3回。前の版の日番号・秒の形は読む時にミリ秒へ直す） } },
//     days: { "2026-11-25": 23 },          // 日ごとの解いた数（その端末の日付）
//     settings: { font:0|1|2|3（小・中・大・特大）, goal:5-200, at:変えた日時ms, goalSet?:bool, parts?:["A","B","C"] },
//     memos: { "<ID>": { t:"自分のメモ", at:日時ms } },   // t が空 = 消した
//     read: { "<まとめ表のカードID>": { r:1（読んだ）|0（外した）, at:日時ms } }, // 前の版の記録には無い
//     pred: { "2026-11-25": [72, 日時ms] }, // その日の合格予測点（総合）
//     gen・gat・gdev: 世代 = (記録を消した回数, 消した時刻, 消した端末ID)。この組のいちばん新しい物だけを使う。
//     ex: [採点した模試の答案ID]（同じ答案を2回数えない）
//   }
//   時刻はどこもミリ秒。前の版の記録（ft・ut が無い）は、last を★・自信なしの日時とみなして読む。
//
// 保存先
//   ・端末: localStorage の kaigo-mine-v2:<ユーザーID>（分からない時は :local）に
//     { dev:端末ID, base:最後に db と合わせた自分の記録, bs:その文書の版, bids:[基準に入った操作ID（直近 IDS_MAX）],
//       ops:[[並び順, まだ送っていない変更（作った世代つき）, 操作ID], …], rq?:{at:消した時刻, seen:その時に見ていた世代} }。
//     本人確認の間（最長10秒）は kaigo-pre-v1 に同じ形で置き、ユーザーが分かったら1回だけ（操作IDで）その人の記録へ移す。
//   ・アカウント: db の data/users/<id>/dev_<端末ID> に、同じく「この端末の分」だけを書く（seq = 文書の版、ids = 含めた操作ID）。
//     送ったかどうかは、時計ではなく、db が受け取った操作ID（ids）で照合する。
//   画面に出す記録は、自分の分＋ほかの端末の文書を足し合わせた物（combineSources）。いちばん新しい世代の物だけを使う。
//   前の版の共通キー kaigo-progress-v1・文書 progress は読まない（移さない）。貼り付けの読み込みは無い（書き出しだけ）。
//   記録を消す要求（rq）は送るまで端末に残し、db を読んだ時に、ほかの端末の世代との前後を確かめて世代を確定する。
//   消したことを知らない端末でその間に答えた分は、同期した時に捨てる。
//   操作できるのは1つのタブだけ（navigator.locks の kaigo-active）。ほかのタブは見るだけ。鍵の無いブラウザーは鍵なしで動く。

const MIN = 60e3, DAY = 864e5;
export const INTERVALS = [10 * MIN, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
export const EXAM_DATE = new Date(2027, 0, 31); // 第39回 筆記試験
export const HIST = 3;          // 解答の履歴は過去問だけ、直近3回（db の文書の大きさを抑える）
export const MEMO_MAX = 300;    // メモの長さの上限
export const PRED_MIN = 30;     // 予測を出すのに要る、答えた過去問の数
export const DOC_MAX = 240000;  // db の1文書の上限 256 KiB に余裕を残す（UTF-8 のバイト数）

export const SUBJECTS = [
  ["songen", "人間の尊厳と自立", "A", 1], ["kihon", "介護の基本", "A", 1],
  ["shakai", "社会の理解", "A", 3], ["kankei", "人間関係とコミュニケーション", "A", 2],
  ["comm", "コミュニケーション技術", "A", 2], ["seikatsu", "生活支援技術", "A", 4],
  ["kokoro", "こころとからだのしくみ", "B", 6], ["hattatsu", "発達と老化の理解", "B", 7],
  ["ninchi", "認知症の理解", "B", 8], ["shogai", "障害の理解", "B", 9],
  ["iryo", "医療的ケア", "B", 10], ["katei", "介護過程", "C", 5], ["sogo", "総合問題", "C", 11],
].map(([id, name, part, group]) => ({ id, name, part, group }));
export const SUBJ = Object.fromEntries(SUBJECTS.map(s => [s.id, s]));
export const GROUPS = { 1: "人間の尊厳と自立・介護の基本", 2: "人間関係とコミュニケーション・コミュニケーション技術", 3: "社会の理解", 4: "生活支援技術", 5: "介護過程", 6: "こころとからだのしくみ", 7: "発達と老化の理解", 8: "認知症の理解", 9: "障害の理解", 10: "医療的ケア", 11: "総合問題" };
export const GSHORT = { 1: "尊厳・介護の基本", 2: "人間関係・コミュ技術", 3: "社会の理解", 4: "生活支援技術", 5: "介護過程", 6: "こころとからだ", 7: "発達と老化", 8: "認知症の理解", 9: "障害の理解", 10: "医療的ケア", 11: "総合問題" };
export const groupPart = g => SUBJECTS.find(s => s.group === +g).part;
export const PART_GROUPS = { A: [1, 2, 3, 4], B: [6, 7, 8, 9, 10], C: [5, 11] };
export const PARTS = { A: "人間の尊厳と自立・人間と社会・介護", B: "こころとからだのしくみ・医療的ケア", C: "介護過程・総合問題" };
export const EXPECTED = { ABC: 125, A: 60, B: 45, C: 20 }; // 1回の予定の問題数（第29〜38回の収録で確かめた）
// 第38回の公式のパート別合格基準点（試験センター「第38回介護福祉士国家試験の合格基準及び正答について」）
export const OFFICIAL_PART_LINES = { 38: { pass: 64, A: 32.23, B: 20.43, C: 11.33 } };
// 第39回の時間割（試験センター https://www.sssc.or.jp/kaigo/tetsuzuki.html）。分。
export const PART_TIME = { A: 105, B: 75, C: 40, BC: 115 };
export const PART_CLOCK = { A: "10:00〜11:45", B: "13:40〜14:55", C: "13:40〜14:20", BC: "13:40〜15:35" };
export const MINI = { n: 15, min: 20 };

// パートの合格ライン。公式があればそれ、無い回は第38回の比で総合の合格点を分けた目安。
export function partLine(exam, pt, pass) {
  const o = OFFICIAL_PART_LINES[exam];
  if (o) return { line: o[pt], official: true };
  if (pass == null) return { line: null, official: false };
  const r = OFFICIAL_PART_LINES[38];
  return { line: Math.round(pass * r[pt] / r.pass * 100) / 100, official: false };
}
export const lineText = l => l == null ? "—" : Number.isInteger(l) ? `${l}` : `${l}（${Math.ceil(l)}点以上）`;

export function emptyProgress() {
  return { v: 1, q: {}, days: {}, settings: { font: 1, goal: 20, at: 0 }, memos: {}, read: {}, pred: {}, gen: 0, gat: 0, gdev: "", ex: [] };
}

export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// その端末の日付を通し番号に（履歴を短く持つため）
export const dayNo = ms => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
export const dateOfNo = n => { const d = new Date(n * DAY); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
export const H0 = 20454; // 2026-01-01
export const H0S = H0 * 86400, H0MS = H0S * 1000; // 履歴は (ミリ秒 - H0MS)*2 + 正誤。端末をまたいでミリ秒の順に並べるため
export const histVal = (ms, ok) => (ms - H0MS) * 2 + (ok ? 1 : 0);
export const histMs = v => Math.floor(v / 2) + H0MS;
// 世代の組 (gen, gat, gdev) を比べる。前の版の文書は (gen, 0, "")。
export const genOf = p => ({ gen: p?.gen || 0, gat: p?.gat || 0, gdev: p?.gdev || "" });
export function genCmp(a, b) { a = genOf(a); b = genOf(b); return a.gen - b.gen || a.gat - b.gat || (a.gdev > b.gdev) - (a.gdev < b.gdev); }
export const genStr = p => { const g = genOf(p); return `${g.gen}.${g.gat}.${g.gdev}`; };
export const EX_MAX = 100; // 覚えておく採点済みの答案IDの数

// ft・ut は★・自信なしを変えた日時。新しい記録では 0（答えても動かない）。前の版の記録は読む時に last を入れる。
const fresh = () => ({ n: 0, c: 0, last: 0, box: 0, due: 0, ft: 0, ut: 0 });
const ftOf = e => e.ft ?? e.last ?? 0, utOf = e => e.ut ?? e.last ?? 0;

// view: 画面の記録（ほかの端末・前の版も合わせた物）。そちらの方が新しければ、その box から数える。
// 時計のずれ: 画面で見た記録より後の操作なので、答えた時刻は見た記録より必ず後にする（復習の予定は本当の時刻から）。
export function recordAnswer(p, id, ok, now, view = null, opts = null) {
  const e = p.q[id] || (p.q[id] = fresh());
  const base = view && view.last > e.last ? view.box : e.box;
  const hadUnsure = effectiveUnsure(e, view) || !!opts?.unsure; // V2: 自信なしのまま正解しても、間隔は翌日まで
  const seen = Math.max(e.last, view?.last || 0), t = Math.max(now, seen ? seen + 1 : 0);
  e.n++;
  if (ok) { e.c++; delete e.u; e.ut = Math.max(t, (view?.ut || 0) + 1); } // まだ届いていない自信なしも、この正解より前の物は外れる
  e.box = ok ? (hadUnsure ? 1 : Math.min(5, base + 1)) : 0;
  e.due = now + INTERVALS[e.box];
  if (opts?.unsure) { e.u = 1; e.ut = Math.max(t, (view?.ut || 0) + 1); }
  e.last = t;
  if (!/^(ox|g)-/.test(id)) e.h = [...(e.h || []), histVal(t, ok)].slice(-HIST);
  const k = dayKey(now);
  p.days[k] = (p.days[k] || 0) + 1;
  return e;
}

// ★と自信なしは、正誤（last）を動かさず、それぞれの日時だけを進める。
export function setFlag(p, id, on, now, view = null) {
  const e = p.q[id] || (p.q[id] = fresh());
  if (on) e.flag = true; else delete e.flag;
  e.ft = Math.max(now, Math.max(e.ft || 0, view?.ft || 0) + 1);
  return e;
}
export function toggleFlag(p, id, now) { return !!setFlag(p, id, !p.q[id]?.flag, now).flag; }

// 「自信がなかった」: 正誤と復習予定は変えず、付けた10分後に復習に出す（isDue で見る）。
export function setUnsure(p, id, on, now, view = null) {
  const e = p.q[id] || (p.q[id] = fresh());
  if (on) e.u = 1; else delete e.u;
  e.ut = Math.max(now, Math.max(e.ut || 0, view?.ut || 0) + 1);
  return e;
}

export function setMemo(p, id, text, now, seenAt = 0) {
  (p.memos ||= {})[id] = { t: String(text).slice(0, MEMO_MAX), at: Math.max(now, (seenAt || 0) + 1) };
}
// まとめ表の「読んだ」印。メモと同じく、見ていた時刻より必ず後にする（新しい方を使う）
export function setNoteRead(p, id, on, now, seenAt = 0) {
  (p.read ||= {})[id] = { r: on ? 1 : 0, at: Math.max(now, (seenAt || 0) + 1) };
}

export const dueAt = e => e.u ? Math.min(e.due, utOf(e) + INTERVALS[0]) : e.due;
export const isDue = (e, now) => !!e && e.n > 0 && dueAt(e) <= now;
export const isWrong = e => !!e && e.n > 0 && e.box === 0;
export const lastOk = e => e.h?.length ? e.h[e.h.length - 1] % 2 === 1 : e.box > 0;

// 全員正解（ans が []）はどれを選んでも、選ばなくても正解。複数正答はどちらでも正解。
export const isCorrect = (q, choice) => q.ans.length === 0 || q.ans.includes(choice);
export const scores = (q, choice) => q.ans.length === 0 || (choice != null && q.ans.includes(choice));

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 出題の選び方: 復習が来ている物（期限の古い順）→ 苦手と未回答を交互 → 残り。
export function pick(p, dueFrom, fillFrom, n, now, rng = Math.random) {
  const out = [], seen = new Set();
  const add = id => { if (out.length < n && !seen.has(id)) { seen.add(id); out.push(id); } };
  dueFrom.filter(id => isDue(p.q[id], now)).sort((a, b) => dueAt(p.q[a]) - dueAt(p.q[b])).forEach(add);
  const rest = fillFrom.filter(id => !seen.has(id) && !isDue(p.q[id], now));
  const weak = rest.filter(id => p.q[id]?.n > 0 && p.q[id].c / p.q[id].n < 0.7).sort((a, b) => p.q[a].c / p.q[a].n - p.q[b].c / p.q[b].n);
  const fr = shuffle(rest.filter(id => !(p.q[id]?.n > 0)), rng);
  for (let i = 0; out.length < n && (i < weak.length || i < fr.length); i++) { if (weak[i]) add(weak[i]); if (fr[i]) add(fr[i]); }
  shuffle(rest, rng).forEach(add);
  return out;
}

export function orderIds(p, ids, mode, rng = Math.random) {
  if (mode === "rand") return shuffle(ids, rng);
  if (mode === "wrong") return ids.filter(id => isWrong(p.q[id]));
  if (mode === "new") return ids.filter(id => !(p.q[id]?.n > 0));
  return ids.slice();
}


// ---------- V2: 学習効率エンジン（DOM を使わない純粋関数。tests/test_v2.mjs で検査） ----------
export const MAX_STACK = 20; // 重ねて開ける答案の段数（履歴にも同じ数まで残す）
export const EH_MAX = 30, PRESET_MAX = 10, SHORT_STEM_MAX = 160, SHORT_CHOICE_MAX = 60;
export const V2_HUBS = ["quick", "smart", "deep"];
const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const plainObj = o => !!o && typeof o === "object" && !Array.isArray(o);

// 短文問題: 事例・図なし、問題文160字以内、選択肢すべて60字以内
export const isShortQuestion = q =>
  !!q && !q.case && !q.fig && typeof q.stem === "string" && q.stem.length <= SHORT_STEM_MAX && Array.isArray(q.choices) && q.choices.every(c => String(c).length <= SHORT_CHOICE_MAX);
export function shortPastIds(questions, parts = ["A", "B", "C"]) {
  const inPt = (questions || []).filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part));
  const strict = inPt.filter(isShortQuestion).map(q => q.id);
  return strict.length >= 5 ? strict : inPt.filter(q => !q.case && !q.fig).map(q => q.id);
}

// 自信なしの状態（画面の記録の方が新しければそちら）
export function effectiveUnsure(e, view = null) {
  const src = view && utOf(view) > utOf(e || {}) ? view : e;
  return src?.u === 1;
}

// 解答直後の「自信がなかった」: setUnsure はそのまま使い、正解だった時だけ次の間隔を翌日に縮める。OFF で控えから戻す。
export function toggleSmartUnsure(p, id, on, now, view = null, answeredOk = false, snap = null) {
  const e = setUnsure(p, id, on, now, view);
  const useView = view && view.last > e.last;
  const curBox = useView ? view.box : e.box, curDue = useView ? view.due : e.due;
  if (on && answeredOk && curBox > 1) {
    const saved = [curBox, curDue];
    e.box = 1; e.due = Math.min(curDue || Infinity, now + INTERVALS[1]);
    return { e, snap: saved };
  }
  if (!on && Array.isArray(snap) && snap.length === 2) { e.box = snap[0]; e.due = snap[1]; }
  return { e, snap: null };
}

// 0点足切り回避: 未着手・0点（Tier0）→ 正答率40%未満（Tier1）の群を、本番の問題数が少ない順にラウンドロビン
export function riskGroups(p, questions, counts = {}, parts = ["A", "B", "C"]) {
  const byG = new Map();
  for (const q of questions || []) {
    const s = own(SUBJ, q.subj) ? SUBJ[q.subj] : null;
    if (!s || !parts.includes(s.part)) continue;
    if (!byG.has(s.group)) byG.set(s.group, []);
    byG.get(s.group).push(q);
  }
  const out = [];
  for (const [g, qs] of byG) {
    let done = 0, ok = 0;
    for (const q of qs) { const e = p.q[q.id]; if (e?.n > 0) { done++; if (lastOk(e)) ok++; } }
    const rate = done ? ok / done : null;
    const tier = done === 0 || rate === 0 ? 0 : rate < 0.4 ? 1 : 2;
    out.push({ g, qs, done, rate, tier, cnt: counts[g] || 99 });
  }
  return out.sort((a, b) => a.tier - b.tier || a.cnt - b.cnt || (a.rate ?? -1) - (b.rate ?? -1) || a.g - b.g);
}
function guardFill(p, groups, cap, now, rng, out, seen) {
  const queues = groups.map(gr => {
    const ids = gr.qs.map(q => q.id), qBy = Object.fromEntries(gr.qs.map(q => [q.id, q]));
    const due = ids.filter(id => isDue(p.q[id], now)).sort((a, b) => dueAt(p.q[a]) - dueAt(p.q[b]));
    const weak = ids.filter(id => !isDue(p.q[id], now) && (isWrong(p.q[id]) || p.q[id]?.u)).sort((a, b) => p.q[a].c / p.q[a].n - p.q[b].c / p.q[b].n);
    const fresh = ids.filter(id => !(p.q[id]?.n > 0));
    return [...due, ...weak, ...shuffle(fresh.filter(id => isShortQuestion(qBy[id])), rng), ...shuffle(fresh.filter(id => !isShortQuestion(qBy[id])), rng)];
  });
  let moved = true;
  while (out.length < cap && moved) {
    moved = false;
    for (const qu of queues) {
      while (qu.length && seen.has(qu[0])) qu.shift();
      if (qu.length && out.length < cap) { const id = qu.shift(); seen.add(id); out.push(id); moved = true; }
    }
  }
}
export function smartPick(p, questions, extraIds = [], counts = {}, parts = ["A", "B", "C"], n = 10, now = Date.now(), rng = Math.random) {
  const qs = (questions || []).filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part));
  const out = [], seen = new Set();
  const risky = riskGroups(p, qs, counts, parts).filter(g => g.tier < 2);
  guardFill(p, risky, Math.ceil(n * 0.5), now, rng, out, seen);
  const pool = [...qs.map(q => q.id), ...extraIds];
  const dueCap = out.length + Math.ceil((n - out.length) * 0.7);
  pool.filter(id => !seen.has(id) && isDue(p.q[id], now)).sort((a, b) => dueAt(p.q[a]) - dueAt(p.q[b]))
    .forEach(id => { if (out.length < dueCap) { seen.add(id); out.push(id); } });
  const pastIds = qs.map(q => q.id).filter(id => !seen.has(id));
  for (const id of pick(p, [], pastIds, n - out.length, now, rng)) { seen.add(id); out.push(id); }
  return out.slice(0, n);
}
export function zeroGuardPick(p, questions, counts = {}, parts = ["A", "B", "C"], n = 10, now = Date.now(), rng = Math.random) {
  const qs = (questions || []).filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part));
  const risky = riskGroups(p, qs, counts, parts).filter(g => g.tier < 2);
  if (!risky.length) { const ids = qs.map(q => q.id); return pick(p, ids, ids, n, now, rng); }
  const out = [], seen = new Set();
  guardFill(p, risky, n, now, rng, out, seen);
  return out;
}

// まとめ表の連続周回: 科目順 × 学習順に並べ、今の表の次の「未読」を返す（末尾から先頭へ回る。全部読んだら null）
export function orderedNoteCards(notesMap, parts = ["A", "B", "C"]) {
  const list = [];
  for (const s of SUBJECTS) {
    if (!parts.includes(s.part)) continue;
    const nt = notesMap?.[s.id];
    if (!nt?.cards?.length) continue;
    const byId = Object.fromEntries(nt.cards.map(c => [c.id, c])), used = new Set();
    for (const g of nt.map || []) for (const id of g.cards || []) if (byId[id] && !used.has(id)) { used.add(id); list.push({ subj: s.id, card: byId[id] }); }
    for (const c of nt.cards) if (!used.has(c.id)) list.push({ subj: s.id, card: c });
  }
  return list;
}
export function findNextUnreadNote(list, read = {}, curSubj = null, curId = null) {
  if (!list?.length) return null;
  const at = list.findIndex(x => x.subj === curSubj && x.card.id === curId);
  for (let k = 1; k <= list.length; k++) {
    const x = list[(at + k + list.length) % list.length];
    if (!(read?.[x.card.id]?.r === 1)) return x;
  }
  return null;
}

// V2 の画面設定（kaigo-v2-ui-v1）。cleanUi の4項目とは分けて持つ
export function cleanV2Ui(raw) {
  const r = plainObj(raw) ? raw : {};
  return { hub: V2_HUBS.includes(r.hub) ? r.hub : "smart" };
}

// 模試の履歴（progress.eh）
const PARTS_OF = ["A", "B", "C", "BC", "ABC"];
export function cleanExamHistEntry(e) {
  if (!plainObj(e) || typeof e.sid !== "string" || !/^[\w.:-]{1,80}$/.test(e.sid)) return null;
  const nOk = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
  if (!nOk(e.at, 0, 1e14) || !nOk(e.dur, 0, 864e5)) return null;
  if (typeof e.title !== "string" || !e.title.trim()) return null;
  if (!(e.exam === null || (Number.isInteger(e.exam) && e.exam >= 1 && e.exam <= 99))) return null;
  if (!PARTS_OF.includes(e.partsOf)) return null;
  if (!(Number.isInteger(e.total) && e.total >= 1 && e.total <= 200)) return null;
  if (!(Number.isInteger(e.score) && e.score >= 0 && e.score <= e.total)) return null;
  if (!(e.line === null || nOk(e.line, 0, 200))) return null;
  if (![true, false, null].includes(e.passed)) return null;
  if (!(Number.isInteger(e.zero) && e.zero >= 0 && e.zero <= 11)) return null;
  const parts = {};
  if (plainObj(e.parts)) for (const k of ["A", "B", "C"]) {
    const v = e.parts[k];
    if (Array.isArray(v) && v.length === 3 && Number.isInteger(v[0]) && Number.isInteger(v[1]) && v[0] >= 0 && v[0] <= v[1] && v[1] <= 200 && [-1, 0, 1].includes(v[2])) parts[k] = v.slice();
  }
  return { sid: e.sid, at: e.at, dur: e.dur, title: e.title.trim().slice(0, 60), exam: e.exam, partsOf: e.partsOf, mini: !!e.mini,
    score: e.score, total: e.total, line: e.line, passed: e.passed, zero: e.zero, parts };
}
export function cleanExamHist(list) {
  const seen = new Set(), out = [];
  for (const x of Array.isArray(list) ? list : []) { const c = cleanExamHistEntry(x); if (c && !seen.has(c.sid)) { seen.add(c.sid); out.push(c); } }
  return out.sort((a, b) => a.at - b.at || (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0)).slice(-EH_MAX);
}
// 初回採点だけ記録（同じ sid は増やさない）。最新30件を残す
export function addExamHist(p, entry) {
  const c = cleanExamHistEntry(entry);
  if (!c) return false;
  const cur = Array.isArray(p.eh) ? p.eh : [];
  if (cur.some(x => x.sid === c.sid)) return false;
  p.eh = cleanExamHist([...cur, c]);
  return true;
}

// カスタム演習のプリセット（settings.presets）
const ORDERS2 = ["smart", "seq", "old", "rand", "wrong", "new"], FORMS = ["all", "short", "case", "fig"];
const STATES = ["unanswered", "wrong", "unsure", "due", "ok", "flag", "memo"], PRESET_N = [5, 10, 20, 50, 125];
export function cleanPresets(list) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    if (!plainObj(x) || typeof x.id !== "string" || !/^[\w.:-]{1,40}$/.test(x.id) || seen.has(x.id)) continue;
    const name = typeof x.name === "string" ? x.name.replace(/[<>&"'`]/g, "").trim().slice(0, 24) : "";
    if (!name) continue;
    const exams = [...new Set((Array.isArray(x.exams) ? x.exams : []).filter(v => Number.isInteger(v) && v >= 29 && v <= 99))].sort((a, b) => a - b);
    const subjs = [...new Set((Array.isArray(x.subjs) ? x.subjs : []).filter(v => typeof v === "string" && own(SUBJ, v)))];
    const parts = [...new Set((Array.isArray(x.parts) ? x.parts : []).filter(v => ["A", "B", "C"].includes(v)))];
    const states = [...new Set((Array.isArray(x.states) ? x.states : []).filter(v => STATES.includes(v)))];
    seen.add(x.id);
    out.push({ id: x.id, name, exams, subjs, parts: parts.length ? parts : ["A", "B", "C"], states,
      form: FORMS.includes(x.form) ? x.form : "all", order: ORDERS2.includes(x.order) ? x.order : "smart",
      n: PRESET_N.includes(x.n) ? x.n : 20, at: typeof x.at === "number" && Number.isFinite(x.at) ? x.at : 0 });
  }
  return out.slice(-PRESET_MAX);
}
// 年度×科目×パート×状態×形式の絞り込み
export function filterCustomQuestions(p, questions, f = {}, now = Date.now()) {
  const exams = f.exams || [], subjs = f.subjs || [], parts = f.parts?.length ? f.parts : ["A", "B", "C"], states = f.states || [], form = f.form || "all";
  const st = (q, s) => { const e = p.q[q.id];
    return s === "unanswered" ? !(e?.n > 0) : s === "wrong" ? isWrong(e) : s === "unsure" ? e?.u === 1 : s === "due" ? isDue(e, now)
      : s === "ok" ? !!e && e.n > 0 && lastOk(e) : s === "flag" ? !!e?.flag : s === "memo" ? !!p.memos?.[q.id]?.t : false; };
  return (questions || []).filter(q => {
    const s = own(SUBJ, q.subj) ? SUBJ[q.subj] : null;
    if (!s || !parts.includes(s.part)) return false;
    if (exams.length && !exams.includes(+String(q.id).split("-")[0])) return false;
    if (subjs.length && !subjs.includes(q.subj)) return false;
    if (form === "short" && !isShortQuestion(q)) return false;
    if (form === "case" && !q.case) return false;
    if (form === "fig" && !q.fig) return false;
    return !states.length || states.some(x => st(q, x));
  }).map(q => q.id);
}

// マイノート: 空のメモは出さず、ひらがな/カタカナ・全角/半角の違いを無視して探す
const foldKana = s => String(s).normalize("NFKC").toLowerCase().replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
export function memoList(memos, query = "") {
  const q = foldKana(query.trim());
  return Object.entries(memos || {}).filter(([, m]) => m && typeof m.t === "string" && m.t.trim() && (!q || foldKana(m.t).includes(q)))
    .map(([id, m]) => ({ id, t: m.t, at: m.at || 0 })).sort((a, b) => b.at - a.at);
}

// ---------- V2.2: 直前1か月向けUX基盤（試験日・進捗・徹底復習・弱点洗い出し） ----------
export const DEFAULT_EXAM_DATE = "2027-01-31";
const WD_JA = ["日", "月", "火", "水", "木", "金", "土"];
export function examDateOk(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  if (y < 2025 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
export const examDateStr = p => examDateOk(p?.settings?.examDate) ? p.settings.examDate : DEFAULT_EXAM_DATE;
export function examDateObj(p) {
  const [y, m, d] = examDateStr(p).split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function formatExamDateJa(str) {
  const ok = examDateOk(str) ? str : DEFAULT_EXAM_DATE;
  const [y, m, d] = ok.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${y}年${m}月${d}日（${WD_JA[dt.getDay()]}）`;
}

// 全体および全13科目の進捗集計（未習得問題数と残り日数から今日の目安を算出）
export function studySummary(p, questions, now = Date.now(), parts = ["A", "B", "C"]) {
  const qs = Array.isArray(questions) ? questions : [];
  const examDate = examDateStr(p);
  const daysLeft = daysUntil(examDateObj(p), now);
  const leftForPace = Math.max(1, daysLeft);
  const bySubj = Object.fromEntries(SUBJECTS.map(s => [s.id, {
    id: s.id, name: s.name, part: s.part, group: s.group, inParts: parts.includes(s.part),
    total: 0, answered: 0, ok: 0, mastered: 0, wrong: 0, flag: 0,
  }]));
  let total = 0, answered = 0, ok = 0, mastered = 0, wrongCount = 0, flagCount = 0, reviewCount = 0;
  for (const q of qs) {
    const b = bySubj[q.subj];
    if (!b) continue;
    const e = p.q?.[q.id];
    const has = !!(e?.n > 0), isOk = has && lastOk(e), isM = isOk && !e.u, isW = isWrong(e), isF = !!(e?.flag || e?.u === 1), isR = isF || isDue(e, now);
    b.total++;
    if (has) { b.answered++; if (isOk) b.ok++; if (isM) b.mastered++; }
    if (isW) b.wrong++;
    if (isF) b.flag++;
    if (b.inParts) {
      total++;
      if (has) { answered++; if (isOk) ok++; if (isM) mastered++; }
      if (isW) wrongCount++;
      if (isF) flagCount++;
      if (isR) reviewCount++;
    }
  }
  const unmastered = Math.max(0, total - mastered);
  const autoDaily = Math.max(5, Math.ceil(unmastered / leftForPace));
  const s = p.settings || {};
  const manual = !!(s.goalSet ?? (s.goal != null && s.goal !== 20));
  const dailyTarget = manual ? (s.goal || 20) : autoDaily;
  const todayDone = p.days?.[dayKey(now)] || 0;
  const todayRate = dailyTarget ? Math.min(1, todayDone / dailyTarget) : 0;
  const subjects = SUBJECTS.map(sb => {
    const b = bySubj[sb.id];
    return { ...b, attemptRate: b.total ? b.answered / b.total : 0, accuracyRate: b.answered ? b.ok / b.answered : null };
  });
  return {
    examDate, daysLeft, leftForPace, total, answered, ok, mastered, unmastered,
    wrongCount, flagCount, reviewCount,
    attemptRate: total ? answered / total : 0,
    accuracyRate: answered ? ok / answered : null,
    autoDaily, manual, dailyTarget, todayDone, todayRate, subjects,
  };
}

// 間違えた問題だけ・要復習（ふせん・自信なし）だけ・今日の集中復習（間違い＋要復習＋未着手から自動編成）
export function wrongOnlyIds(p, questions, parts = ["A", "B", "C"]) {
  return (questions || [])
    .filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part) && isWrong(p.q?.[q.id]))
    .sort((a, b) => {
      const ea = p.q[a.id], eb = p.q[b.id];
      return (ea.c / ea.n) - (eb.c / eb.n) || (ea.last || 0) - (eb.last || 0);
    })
    .map(q => q.id);
}
export function flaggedReviewIds(p, questions, parts = ["A", "B", "C"]) {
  return (questions || [])
    .filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part) && (p.q?.[q.id]?.flag || p.q?.[q.id]?.u === 1))
    .sort((a, b) => {
      const ea = p.q[a.id], eb = p.q[b.id];
      return (eb.flag ? 1 : 0) - (ea.flag ? 1 : 0) || (eb.u ? 1 : 0) - (ea.u ? 1 : 0) || (ea.last || 0) - (eb.last || 0);
    })
    .map(q => q.id);
}
export function buildFocusedReview(p, questions, n = 10, now = Date.now(), parts = ["A", "B", "C"], rng = Math.random) {
  const qs = (questions || []).filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part));
  const wrongPool = wrongOnlyIds(p, qs, parts);
  const wrongSet = new Set(wrongPool);
  const reviewPool = qs
    .filter(q => {
      if (wrongSet.has(q.id)) return false;
      const e = p.q?.[q.id];
      return !!(e?.flag || e?.u === 1 || isDue(e, now));
    })
    .sort((a, b) => {
      const ea = p.q[a.id], eb = p.q[b.id];
      const pa = ea.flag ? 0 : ea.u === 1 ? 1 : 2;
      const pb = eb.flag ? 0 : eb.u === 1 ? 1 : 2;
      return pa - pb || (dueAt(ea) || 0) - (dueAt(eb) || 0);
    })
    .map(q => q.id);
  const reviewSet = new Set(reviewPool);
  const freshPool = shuffle(qs.filter(q => !wrongSet.has(q.id) && !reviewSet.has(q.id) && !(p.q?.[q.id]?.n > 0)).map(q => q.id), rng);
  const out = [], seen = new Set(), counts = { wrong: 0, review: 0, fresh: 0, other: 0 };
  const take = (arr, key) => {
    for (const id of arr) {
      if (out.length >= n) break;
      if (seen.has(id)) continue;
      seen.add(id); out.push(id); counts[key]++;
    }
  };
  take(wrongPool, "wrong");
  take(reviewPool, "review");
  take(freshPool, "fresh");
  if (out.length < n) {
    const rest = qs.filter(q => !seen.has(q.id)).sort((a, b) => {
      const ea = p.q?.[a.id], eb = p.q?.[b.id];
      return ((ea?.c || 0) / Math.max(1, ea?.n || 1)) - ((eb?.c || 0) / Math.max(1, eb?.n || 1)) || (ea?.last || 0) - (eb?.last || 0);
    }).map(q => q.id);
    take(rest, "other");
  }
  return { ids: out, counts, pool: { wrong: wrongPool.length, review: reviewPool.length, fresh: freshPool.length } };
}

// 共通の過去問がない単元は、他科目を含む関連表に案内する。
const THEME_NOTE_MAP = {
  "kihon-shikaku": "n-kihon-02",
  "kihon-kousoku": "n-shogai-12",
  "kihon-songen": "n-kihon-03",
  "kihon-reha": "n-shogai-11",
  "kihon-kosei": "n-kihon-04",
  "kihon-kazoku": "n-comm-07",
  "shakai-selfhelp": "n-sogo-05",
  "kokoro-temp": "n-kokoro-03",
  "kokoro-metab": "n-hattatsu-11",
  "kokoro-bone": "n-hattatsu-11",
  "kokoro-will": "n-seikatsu-12",
  "ninchi-ftd": "n-ninchi-01",
  "ninchi-young": "n-ninchi-11",
  "ninchi-decide": "n-songen-05",
  "ninchi-family": "n-comm-07",
  "shogai-kazoku": "n-comm-07",
  "katei-ishi": "n-songen-05",
  "sogo-kansen": "n-kihon-07",
};

export function findNoteForTheme(themeId, subj, themeQs, notesMap) {
  const qids = themeQs?.[themeId] || [];
  const qSet = new Set(qids);
  const relatedId = THEME_NOTE_MAP[themeId];
  let best = null, related = null;
  for (const [s, nt] of Object.entries(notesMap || {})) {
    for (const c of nt?.cards || []) {
      if (c.id === relatedId) related = { subj: s, id: c.id, title: c.title, hits: 0 };
      let hits = 0;
      for (const r of c.refs || []) if (qSet.has(r)) hits++;
      if (!hits) continue;
      const sameSubj = s === subj ? 1 : 0;
      if (!best || hits > best.hits || (hits === best.hits && sameSubj > best.sameSubj)) {
        best = { subj: s, id: c.id, title: c.title, hits, sameSubj };
      }
    }
  }
  if (best) return { subj: best.subj, id: best.id, title: best.title, hits: best.hits };
  return related;
}

// 弱点単元の自動抽出（履歴が少ない時は重要頻出単元を案内）
export function extractWeaknesses(p, questions, themes, tags, notesMap, parts = ["A", "B", "C"], limit = 6) {
  const qs = (questions || []).filter(q => own(SUBJ, q.subj) && parts.includes(SUBJ[q.subj].part));
  const qById = Object.fromEntries(qs.map(q => [q.id, q]));
  const themeQs = {};
  for (const [qid, ts] of Object.entries(tags || {})) {
    if (!qById[qid]) continue;
    for (const t of ts) (themeQs[t] ||= []).push(qid);
  }
  const allUnits = [];
  for (const [subj, arr] of Object.entries(themes || {})) {
    if (!own(SUBJ, subj) || !parts.includes(SUBJ[subj].part)) continue;
    for (const th of arr || []) {
      const qids = (themeQs[th.id] || []).slice();
      if (!qids.length) continue;
      let done = 0, ok = 0, wrong = 0, wrongTotal = 0;
      for (const qid of qids) {
        const e = p.q?.[qid];
        if (!(e?.n > 0)) continue;
        done++;
        if (lastOk(e)) ok++;
        else wrong++;
        wrongTotal += Math.max(0, e.n - e.c);
      }
      const rate = done ? ok / done : null;
      const orderedQids = qids.slice().sort((a, b) => {
        const ea = p.q?.[a], eb = p.q?.[b];
        const pa = isWrong(ea) ? 0 : (ea?.flag || ea?.u === 1) ? 1 : !(ea?.n > 0) ? 2 : 3;
        const pb = isWrong(eb) ? 0 : (eb?.flag || eb?.u === 1) ? 1 : !(eb?.n > 0) ? 2 : 3;
        return pa - pb || (qById[b].exam - qById[a].exam);
      });
      allUnits.push({
        themeId: th.id, themeName: th.name, subj, subjName: SUBJ[subj].name,
        total: qids.length, done, ok, wrong, wrongTotal, rate,
        note: findNoteForTheme(th.id, subj, themeQs, notesMap),
        qids: orderedQids, recommended: false,
      });
    }
  }
  const weakUnits = allUnits
    .filter(u => u.done >= 1 && (u.wrong > 0 || (u.rate != null && u.rate < 0.7)))
    .sort((a, b) => (a.wrong > 0 ? 0 : 1) - (b.wrong > 0 ? 0 : 1) || (a.rate ?? 1) - (b.rate ?? 1) || b.wrong - a.wrong || b.wrongTotal - a.wrongTotal || b.total - a.total);
  const sum = studySummary(p, qs, Date.now(), parts);
  const weakSubjects = sum.subjects
    .filter(s => s.inParts && s.answered >= 1 && ((s.accuracyRate != null && s.accuracyRate < 0.7) || (s.wrong >= 2 && (s.accuracyRate ?? 1) < 0.8)))
    .sort((a, b) => (a.accuracyRate ?? 1) - (b.accuracyRate ?? 1) || b.wrong - a.wrong);
  if (weakUnits.length >= 2) {
    return { mode: "history", historyCount: weakUnits.length, items: weakUnits.slice(0, limit), weakSubjects };
  }
  const picked = weakUnits.slice(0, limit);
  const usedIds = new Set(picked.map(x => x.themeId));
  const usedSubj = new Set(picked.map(x => x.subj));
  const byFreq = allUnits.filter(u => !usedIds.has(u.themeId)).sort((a, b) => b.total - a.total || (b.note ? 1 : 0) - (a.note ? 1 : 0));
  for (const u of byFreq) {
    if (picked.length >= limit) break;
    if (usedSubj.has(u.subj)) continue;
    usedSubj.add(u.subj); usedIds.add(u.themeId);
    picked.push({ ...u, recommended: true });
  }
  for (const u of byFreq) {
    if (picked.length >= limit) break;
    if (usedIds.has(u.themeId)) continue;
    usedIds.add(u.themeId);
    picked.push({ ...u, recommended: true });
  }
  return { mode: "recommended", historyCount: weakUnits.length, items: picked, weakSubjects };
}

// ---------- V2: バックアップ（書き出し・読み込み） ----------
export const BACKUP_MAX = 5 * 1024 * 1024;
export const BACKUP_APP = "kaigo-sukima";
export function makeBackup(p, nowMs = Date.now()) {
  return JSON.stringify({ app: BACKUP_APP, kind: "backup", v: 2, at: nowMs, progress: { v: 5, p: packProgress(p) } });
}
// 3つの形（V2の封筒 / 生の progress / v:5 の詰めた形）を見分ける。壊れた・他のアプリ・大きすぎる物は ok:false
export function parseBackupText(text) {
  if (typeof text !== "string") return { ok: false, why: "読めない形です" };
  if (text.length > BACKUP_MAX) return { ok: false, why: "ファイルが大きすぎます（5MBまで）" };
  let raw;
  try { raw = JSON.parse(text, (k, v) => (k === "__proto__" || k === "constructor" || k === "prototype") ? undefined : v); } catch { return { ok: false, why: "JSONとして読めません" }; }
  if (!plainObj(raw)) return { ok: false, why: "このアプリの控えではありません" };
  let body = raw, kind = "raw";
  if (raw.app === BACKUP_APP && plainObj(raw.progress)) { body = raw.progress; kind = "v2"; }
  else if (own(raw, "app")) return { ok: false, why: "このアプリの控えではありません" };
  let prog = null;
  try {
    if (body.v === 5 && plainObj(body.p)) { prog = cleanProgress(unpackProgress(body)); if (kind === "raw") kind = "packed"; }
    else if (plainObj(body.q) && plainObj(body.days)) prog = cleanProgress(body);
  } catch { prog = null; }
  if (!prog || !Object.keys(prog.q).length && !Object.keys(prog.days).length && !Object.keys(prog.memos || {}).length && !prog.settings?.examDate) return { ok: false, why: "記録が入っていません" };
  return { ok: true, kind, progress: prog, stats: { q: Object.keys(prog.q).length, days: Object.keys(prog.days).length, memos: Object.keys(prog.memos || {}).length } };
}
// 冪等マージ: 同じ控えを何度合わせても回数・日数が増えない（問題ごと・日ごとに「大きい／新しい方」を採る）
export function mergeBackup(cur, imp) {
  const out = JSON.parse(JSON.stringify(cur));
  for (const [id, e] of Object.entries(imp.q || {})) {
    const a = out.q[id];
    if (!a) { out.q[id] = JSON.parse(JSON.stringify(e)); continue; }
    const pickNew = (e.last || 0) > (a.last || 0) ? e : a;
    const m = { ...pickNew, n: Math.max(a.n || 0, e.n || 0), c: Math.max(a.c || 0, e.c || 0) };
    if (m.c > m.n) m.c = m.n;
    const fa = a.ft || 0, fe = e.ft || 0;
    if (fe > fa) { if (e.flag) m.flag = true; else delete m.flag; m.ft = fe; } else if (fa) { if (a.flag) m.flag = true; else delete m.flag; m.ft = fa; }
    const ua = a.ut ?? a.last ?? 0, ue = e.ut ?? e.last ?? 0;
    if (ue > ua) { if (e.u) m.u = 1; else delete m.u; m.ut = ue; } else { if (a.u) m.u = 1; else delete m.u; if (a.ut != null) m.ut = a.ut; }
    const h = [...new Set([...(a.h || []), ...(e.h || [])])].sort((x, y) => x - y).slice(-HIST);
    if (h.length) m.h = h;
    out.q[id] = m;
  }
  for (const [k, v] of Object.entries(imp.days || {})) out.days[k] = Math.max(out.days[k] || 0, v);
  for (const key of ["memos", "read"]) for (const [id, m] of Object.entries(imp[key] || {})) {
    if (!(out[key] ||= {})[id] || (m.at || 0) > (out[key][id].at || 0)) out[key][id] = { ...m };
  }
  const eh = cleanExamHist([...(cur.eh || []), ...(imp.eh || [])]);
  if (eh.length) out.eh = eh;
  const cs = cur.settings || {}, is = imp.settings || {};
  if ((is.at || 0) > (cs.at || 0)) out.settings = { ...cs, ...is };
  else if (!cs.examDate && examDateOk(is.examDate)) out.settings = { ...cs, examDate: is.examDate };
  return out;
}
// 上書き復元: 世代を1つ進めて、今の記録を捨てて控えの記録にする
export function overwriteBackup(cur, imp, nowMs = Date.now()) {
  const out = JSON.parse(JSON.stringify(imp));
  out.gen = Math.max(cur.gen || 0, imp.gen || 0) + 1; out.gat = nowMs;
  return out;
}
export const backupNote = isStandalone => isStandalone
  ? "記録はこの端末のブラウザーに保存されています。機種変更や消去に備えて、ときどき控えを書き出してください。"
  : "このプレビュー画面では記録が保存されません。控えの書き出し・読み込みは公開版で使えます。";

// 本番の採点。answers は {問題ID: 選んだ番号}。全員正解の問題は答えなくても1点。
// need は、そろっているべき科目群の数。expected は予定の問題数（欠けがあれば合否は「判定保留」= null）。
// reach（点数ライン）と allGroups（全科目群で得点）を別々に返す。
export function scoreExam(qs, answers, pass, need = 11, expected = qs.length) {
  const groups = {};
  let score = 0;
  for (const q of qs) {
    const g = SUBJ[q.subj].group;
    const gr = groups[g] || (groups[g] = { group: g, name: GROUPS[g], part: groupPart(g), score: 0, total: 0 });
    gr.total++;
    if (scores(q, answers[q.id])) { score++; gr.score++; }
  }
  const list = Object.values(groups).sort((a, b) => a.group - b.group);
  const zero = list.filter(g => g.score === 0).map(g => g.name);
  const hold = qs.length < expected || list.length < need;
  const reach = pass == null ? null : score >= pass;
  const allGroups = list.length === need && zero.length === 0;
  return { score, total: qs.length, groups: list, zero, reach, allGroups, hold, passed: hold || pass == null ? null : reach && allGroups };
}

// パートごとの採点。B と C は別々に判定する。ミニ模試は、そのパートの出題数 ÷ 本番のそのパートの問題数で線を縮める。
export function scoreParts(qs, answers, exam, pass, mini = false) {
  const out = {};
  for (const pt of ["A", "B", "C"]) {
    const pq = qs.filter(q => SUBJ[q.subj].part === pt);
    if (!pq.length) continue;
    const pl = partLine(exam, pt, pass), scale = mini ? pq.length / EXPECTED[pt] : 1;
    const line = pl.line == null ? null : Math.round(pl.line * scale * 100) / 100;
    out[pt] = { ...scoreExam(pq, answers, line, PART_GROUPS[pt].length, mini ? pq.length : EXPECTED[pt]), line, official: pl.official && !mini };
  }
  return out;
}
// ミニ模試の上の目安。全パートなら合格点を出題数で縮め、一部のパートならそのパートの線を出題数で縮めて足す。n = {パート: 問題数}
export function miniLine(exam, pass, n) {
  const pts = ["A", "B", "C"].filter(pt => n[pt] > 0);
  if (pts.length === 3) return pass == null ? null : Math.round(pass * (n.A + n.B + n.C) / EXPECTED.ABC * 10) / 10;
  let s = 0;
  for (const pt of pts) { const l = partLine(exam, pt, pass).line; if (l == null) return null; s += l * n[pt] / EXPECTED[pt]; }
  return pts.length ? Math.round(s * 10) / 10 : null;
}

// 合格予測: 科目群ごとの正答率（過去問の最後の答え）× 本番の科目群ごとの出題数。
// 答えの無い群は全体の正答率で埋め、rate を null にして「未着手」と分かるようにする。
// 点数ライン（reach）と「全科目群で得点の見込み」（allGroups：正答0・未着手の群が無い）を別々に出す。
export function predict(p, qs, counts, pass, exam = 38, min = PRED_MIN) {
  const byG = {};
  let done = 0, ok = 0;
  for (const q of qs) {
    const e = p.q[q.id];
    if (!(e?.n > 0)) continue;
    const b = byG[SUBJ[q.subj].group] ||= { done: 0, ok: 0 };
    b.done++; done++;
    if (lastOk(e)) { b.ok++; ok++; }
  }
  const overall = done ? ok / done : null;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const groups = Object.keys(GROUPS).map(Number).map(g => {
    const b = byG[g] || { done: 0, ok: 0 }, rate = b.done ? b.ok / b.done : null, n = counts[g] || 0;
    return { group: g, name: GROUPS[g], short: GSHORT[g], part: groupPart(g), n, done: b.done, rate, est: n * (rate ?? overall ?? 0) };
  });
  const gState = gs => ({ zero: gs.filter(x => x.rate === 0).map(x => x.name), untouched: gs.filter(x => x.rate == null).map(x => x.name) });
  const parts = {};
  for (const pt of ["A", "B", "C"]) {
    const gs = groups.filter(x => x.part === pt), t = gs.reduce((a, x) => a + x.n, 0);
    const score = Math.round(gs.reduce((a, x) => a + x.est, 0)), line = partLine(exam, pt, pass).line;
    const st = gState(gs), pdone = gs.reduce((a, x) => a + x.done, 0);
    // 線・本番の出題数が分からない、またはそのパートをまだ解いていなければ null（判定保留）
    parts[pt] = { total: t, score, line, done: pdone, ...st, risk: gs.filter(x => x.rate == null || x.rate < 0.4).map(x => x.name),
      reach: line == null || !t || !pdone ? null : score >= line, allGroups: !st.zero.length && !st.untouched.length };
    parts[pt].ok = parts[pt].reach && parts[pt].allGroups;
  }
  const score = Math.round(groups.reduce((a, x) => a + x.est, 0)), st = gState(groups);
  return { ready: done >= min, need: Math.max(0, min - done), done, rate: overall, score, total, pass, groups, parts,
    ...st, reach: pass == null ? null : score >= pass, allGroups: !st.zero.length && !st.untouched.length };
}
// ホームの見出し。一部のパートだけ受ける人は、受けるパートごとの点数と科目群で決める。合格点が分からなければ hold。
export const HOLD_WHY = { pass: "合格点が不明", count: "本番の出題数が分からない", none: "まだ解いていないパートがある" };
// 本番の出題数が分からない時の保留（見出し・パート欄・日別の履歴で同じ物を使う）。pt を渡すとそのパート
export const countHold = (pr, pt) => !(pt ? pr?.parts?.[pt]?.total : pr?.total);
export function verdict(pr, mine = ["A", "B", "C"]) {
  if (!pr?.ready) return null;
  if (countHold(pr)) return { kind: "hold", why: "count" };
  if (mine.length === 3) {
    if (pr.pass == null) return { kind: "hold", why: "pass" };
    return pr.reach && pr.allGroups ? { kind: "ok" } : pr.reach ? { kind: "groups" } : { kind: "short", gap: pr.pass - pr.score };
  }
  const xs = mine.map(pt => pr.parts[pt]);
  if (mine.some(pt => countHold(pr, pt))) return { kind: "hold", why: "count" };
  if (xs.some(x => !x.done)) return { kind: "hold", why: "none" };
  if (xs.some(x => x.line == null)) return { kind: "hold", why: "pass" };
  if (xs.every(x => x.ok)) return { kind: "ok" };
  if (xs.every(x => x.reach)) return { kind: "groups" };
  return { kind: "short", gap: xs.reduce((a, x) => a + Math.max(0, Math.ceil(x.line) - x.score), 0) };
}

// 「あと◯点」。全パートを受ける時は今回の総得点だけで見た差（過去に合格したパートは数えていない）と分かる言い方にする
export const gapText = (gap, some) => some ? `あと ${gap}点` : `今回の総得点で見ると、あと ${gap}点`;

// 今日のノルマ: 未回答＋復習を、試験までの日数で割る。自分で目標を決めていればそちら。
export function dailyGoal(p, ids, now) {
  const left = Math.max(1, daysUntil(examDateObj(p), now));
  let todo = 0;
  for (const id of ids) { const e = p.q[id]; if (!(e?.n > 0) || isDue(e, now)) todo++; }
  const auto = Math.max(5, Math.ceil(todo / left));
  const s = p.settings || {};
  // 前の版には goalSet が無い。20 から変えてあれば、自分で決めた目標とみなす。
  const manual = !!(s.goalSet ?? (s.goal != null && s.goal !== 20));
  return { goal: manual ? s.goal : auto, auto, manual, todo, left };
}

// ミニ模試の配分: 本番の科目群の割合で n 問を分ける（最大剰余、各群1問以上）。
export function allocate(counts, n) {
  const gs = Object.keys(counts).filter(g => counts[g] > 0);
  const tot = gs.reduce((a, g) => a + counts[g], 0);
  const rows = gs.map(g => { const x = counts[g] * n / tot; return { g, k: Math.max(1, Math.floor(x)), r: x % 1 }; });
  let s = rows.reduce((a, r) => a + r.k, 0);
  for (const r of [...rows].sort((a, b) => b.r - a.r)) { if (s >= n) break; r.k++; s++; }
  while (s > n) { const r = rows.filter(r => r.k > 1).sort((a, b) => b.k - a.k)[0]; if (!r) break; r.k--; s--; }
  return Object.fromEntries(rows.map(r => [r.g, r.k]));
}

// ---------- 教材の検証 ----------
export const idOkPublic = k => typeof k === "string" && /^[\w-]{1,64}$/.test(k);
export function cleanPast(raw) {
  if (!raw || !Array.isArray(raw.questions)) return null;
  let bad = 0;
  const questions = raw.questions.filter(q => {
    const ok = q && idOkPublic(q.id) && SUBJ[q.subj] && Number.isInteger(q.exam) && Number.isInteger(q.no) && typeof q.stem === "string"
      && Array.isArray(q.choices) && q.choices.length >= 2 && q.choices.length <= 5 && q.choices.every(c => typeof c === "string")
      && Array.isArray(q.ans) && q.ans.every(a => Number.isInteger(a) && a >= 1 && a <= q.choices.length);
    if (!ok) bad++;
    return ok;
  });
  const cases = Array.isArray(raw.cases) ? raw.cases.filter(c => c && idOkPublic(c.id) && typeof c.text === "string") : [];
  const exams = (Array.isArray(raw.exams) ? raw.exams : []).filter(e => e && Number.isInteger(e.exam)).map(e => ({ ...e, pass: Number.isFinite(e.pass) ? e.pass : null }));
  for (const ex of new Set(questions.map(q => q.exam))) if (!exams.some(e => e.exam === ex)) exams.push({ exam: ex, pass: null });
  return questions.length ? { past: { exams: exams.sort((a, b) => a.exam - b.exam), cases, questions }, bad } : null;
}

// 一問一答・まとめ表・テーマとタグ・用語: 形の合う物だけを使う（壊れた物は捨てて、止まらない）
const strArr = a => Array.isArray(a) && a.every(x => typeof x === "string");
const refsOf = r => Array.isArray(r) ? r.filter(idOkPublic) : [];
export const cleanOx = list => (Array.isArray(list) ? list : []).filter(o => o && idOkPublic(o.id) && typeof o.q === "string" && typeof o.a === "boolean")
  .map(o => ({ ...o, refs: refsOf(o.refs), exp: str(o.exp), tip: str(o.tip).trim(), tag: str(o.tag) }));
// 一問一答の出題の条件。おすすめ（smart）は全部を渡し、pick が復習の時期・苦手・未解答の順に選ぶ
export const OX_STATES = [["smart", "おすすめ"], ["new", "未解答のみ"], ["weak", "間違えた・自信なし"], ["hot", "頻出（過去2回以上）"], ["all", "すべて"]];
export const oxFilter = (p, list, state) => list.filter(o => {
  const e = p.q?.[o.id];
  return state === "new" ? !(e?.n > 0) : state === "weak" ? isWrong(e) || e?.u === 1 : state === "hot" ? o.refs.length > 1 : true;
}).map(o => o.id);
// 一問一答に関係するまとめ表と用語。元の過去問（refs）を多く共有する物から。用語は、問題文や解説に出てくる物を先にする
export function oxRelated(o, noteRef, gRef, gById, nNote = 3, nTerm = 4) {
  const notes = new Map(), terms = new Map(), text = `${o.q} ${o.exp}`;
  for (const q of new Set(o.refs)) {
    for (const n of noteRef[q] || []) { const k = `${n.subj}:${n.id}`, x = notes.get(k) || { ...n, qid: q, hits: 0 }; x.hits++; notes.set(k, x); }
    for (const id of new Set(gRef[q] || [])) if (gById[id]) terms.set(id, (terms.get(id) ?? (text.includes(gById[id].term) ? 100 : 0)) + 1);
  }
  return { notes: [...notes.values()].sort((a, b) => b.hits - a.hits).slice(0, nNote), terms: [...terms].sort((a, b) => b[1] - a[1]).slice(0, nTerm).map(([id]) => gById[id]) };
}
// subj は読み込み元の科目（ファイルの中の科目IDが欠けていても止まらない）
export const cleanNotes = (n, subj) => !n || !Array.isArray(n.cards) ? null : { ...n, subj: subj ?? n.subj, cards: n.cards.filter(c => c && idOkPublic(c.id) && typeof c.title === "string"
  && strArr(c.head) && c.head.length && Array.isArray(c.rows) && c.rows.every(strArr))
  .map(c => ({ ...c, lead: typeof c.lead === "string" ? c.lead : "", point: strArr(c.point) ? c.point : [], exam: strArr(c.exam) ? c.exam : [], tips: strArr(c.tips) ? c.tips : [], refs: refsOf(c.refs), fig: cleanFig(c.fig), ill: cleanIll(c.ill) })),
  map: Array.isArray(n.map) ? n.map.filter(g => g && typeof g.name === "string" && strArr(g.cards)) : [] };
// イラストは同じ場所の fig/ill/ の絵だけ（外のURLは使わない）。labels は絵の上に重ねる文字（位置は絵の幅・高さに対する％）
const pct100 = v => Number.isFinite(v) && v >= 0 && v <= 100;
export const cleanIll = x => x && typeof x.src === "string" && /^fig\/ill\/[a-z0-9-]+\.(svg|webp|png)$/.test(x.src) && typeof x.alt === "string" ? {
  src: x.src, alt: x.alt, cap: typeof x.cap === "string" ? x.cap : "",
  labels: (Array.isArray(x.labels) ? x.labels : []).filter(b => b && typeof b.t === "string" && pct100(b.x) && pct100(b.y) && pct100(b.lx) && pct100(b.ly)).map(b => ({ t: b.t, x: b.x, y: b.y, lx: b.lx, ly: b.ly })) } : null;
export const FIG_KINDS = ["pyramid", "steps", "cycle", "timeline", "hub", "groups", "ratio", "arch", "stats"];
const str = v => typeof v === "string" ? v : "";
const figItem = x => x && typeof x.t === "string" ? { t: x.t, s: str(x.s), v: Number.isFinite(x.v) ? x.v : null, icon: str(x.icon), big: str(x.big), id: str(x.id),
  r: Number.isInteger(x.r) ? x.r : -1, c: Number.isInteger(x.c) ? x.c : -1,
  kids: Array.isArray(x.kids) ? x.kids.filter(k => k && typeof k.t === "string").map(k => ({ t: k.t, s: str(k.s), icon: str(k.icon) })) : [] } : null;
export function cleanFig(f) {
  if (!f || !FIG_KINDS.includes(f.kind) || !Array.isArray(f.items)) return null;
  const items = f.items.map(figItem).filter(Boolean);
  if (items.length < 2 || (f.kind === "ratio" && !items.every(i => i.v > 0))) return null;
  let edges = [];
  if (f.kind === "arch") {
    // 構成図: 箱は3列（c 0〜2）× 7段（r 0〜6）のどこか。同じ場所に2つ置かない。矢印は箱のidをつなぐ
    const ids = new Set(), cells = new Set();
    for (const n of items) {
      if (!n.id || ids.has(n.id) || n.c < 0 || n.c > 2 || n.r < 0 || n.r > 6 || cells.has(`${n.r},${n.c}`)) return null;
      ids.add(n.id); cells.add(`${n.r},${n.c}`);
    }
    edges = (Array.isArray(f.edges) ? f.edges : []).filter(e => e && ids.has(e.f) && ids.has(e.to) && e.f !== e.to && typeof e.t === "string")
      .map(e => ({ f: e.f, to: e.to, t: e.t, both: e.both === true }));
    if (!edges.length) return null;
  }
  return { kind: f.kind, title: str(f.title), center: str(f.center), note: str(f.note), icon: str(f.icon), items, edges };
}
export function cleanThemes(themes, tags) {
  if (!themes || typeof themes !== "object" || !tags || typeof tags !== "object") return null;
  const th = {};
  for (const [subj, arr] of Object.entries(themes)) if (SUBJ[subj] && Array.isArray(arr)) th[subj] = arr.filter(t => t && idOkPublic(t.id) && typeof t.name === "string");
  const tg = {};
  for (const [qid, ts] of Object.entries(tags)) if (idOkPublic(qid) && strArr(ts)) tg[qid] = ts;
  return { themes: th, tags: tg };
}
export const cleanGloss = g => (Array.isArray(g) ? g : []).filter(x => x && idOkPublic(x.id) && SUBJ[x.subj] && typeof x.term === "string" && typeof x.def === "string")
  .map(x => ({ ...x, yomi: typeof x.yomi === "string" ? x.yomi : "", hint: typeof x.hint === "string" ? x.hint : "", refs: refsOf(x.refs) }));
// 問題ごとの用語。その問題にしぼった用語（参照する問題が少ない物）を先に、同じなら用語集の順
export function glossByQ(gloss) {
  const m = {};
  gloss.map((g, i) => [g, i]).sort(([a, i], [b, j]) => a.refs.length - b.refs.length || i - j)
    .forEach(([g]) => g.refs.forEach(q => (m[q] ||= []).push(g.id)));
  return m;
}

// ---------- 画面の判断（テストできるように関数に出した物） ----------
// メモの下書きを確定するか。保存済みと同じなら何もしない（空にした時も確定する）。
export const memoToCommit = (draft, saved) => draft && draft.text !== (saved || "") ? draft.text : null;
// AI の答えが途切れた時に残す文。ことわられた時だけ消す。
export const aiKeepText = (kind, fromError, streamed) => kind === "refused" ? "" : fromError || streamed || "";
// スワイプの判定。横の動きが縦の1.5倍より大きい時だけ。
export function swipeKind(dx, dy, onCard) {
  if (Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  if (onCard) return Math.abs(dx) > 80 ? (dx > 0 ? "o" : "x") : null;
  return Math.abs(dx) < 70 ? null : dx < 0 ? "next" : "prev";
}
// 「同じ問題をもう一度」: 答え・記録の印・めくった用語カードを初めに戻す
// 模試をやり直す時は答案IDも新しくする（やり直しの分は数える）
export const restartSession = (s, now) => Object.assign(s, { i: 0, ans: {}, rec: {}, flip: {}, elim: {}, done: false, start: now, lost: false }, s.sid ? { sid: s.sid.replace(/-\d+$/, `-${now}`) } : {});
// 答案ID。前の版の束には無いので、始めた時刻から決める（2つのタブで再開しても同じIDになる）
export const examId = s => s.sid || `s-${s.start}`;
// 模試の採点: 最後に選んだ答えを1回だけ記録へ（途中で変えても成績と合う）。view は画面の記録。
// done は採点済みの答案ID。同じ答案（別のタブで再開した物も）は2回目を数えない（null を返す）。
export function finalizeExam(p, s, qById, now, view = {}, done = p.ex || []) {
  const sid = examId(s);
  if (done.includes(sid)) return null;
  let k = 0;
  for (const it of s.items) {
    if (s.ans[it.id] == null || s.rec?.[it.id] || !qById[it.id]) continue;
    (s.rec ||= {})[it.id] = 1;
    recordAnswer(p, it.id, isCorrect(qById[it.id], s.ans[it.id]), now, view[it.id]); k++;
  }
  (p.ex ||= []).push(sid);
  return k;
}
// 模試の履歴の1件（採点を確定した時に作る）
export function examHistEntry(s, qById, nowMs) {
  const items = s.items.filter(it => qById[it.id]), parts = {}, grp = {};
  let score = 0;
  for (const it of items) {
    const q = qById[it.id], sj = SUBJ[q.subj], ok = s.ans[it.id] != null && isCorrect(q, s.ans[it.id]) ? 1 : 0;
    score += ok;
    if (sj) { const x = parts[sj.part] ||= [0, 0, -1]; x[0] += ok; x[1]++; grp[sj.group] = (grp[sj.group] || 0) + ok; }
  }
  const line = typeof s.line === "number" ? s.line : typeof s.pass === "number" ? s.pass : null, zero = Object.values(grp).filter(v => v === 0).length;
  return { sid: examId(s), at: nowMs, dur: Math.max(0, Math.min(864e5, (s.end || nowMs) - (s.start || nowMs))), title: String(s.title || "模試"),
    exam: Number.isInteger(s.exam) && s.exam >= 1 && s.exam <= 99 ? s.exam : null, partsOf: PARTS_OF.includes(s.partsOf) ? s.partsOf : "ABC", mini: !!s.mini,
    score, total: Math.max(1, items.length), line, passed: line == null ? null : score >= line && zero === 0, zero: Math.min(11, zero), parts };
}
// 採点した答案の控え（端末だけ）: 同じ答案IDをもう一度採点した時は、最初に確定した答えと時間を出す
export const examSnap = s => [s.items.map(it => s.ans[it.id] ?? "-").join(","), s.end || 0];
export function applySnap(s, snap) {
  const a = String(snap?.[0] ?? "").split(",");
  s.ans = {}; s.items.forEach((it, i) => { if (/^[1-5]$/.test(a[i] || "")) s.ans[it.id] = +a[i]; });
  if (Number.isFinite(snap?.[1]) && snap[1]) s.end = snap[1];
  return s;
}
// 2回目の採点の表示。控えが読めない時は、その場の答案から点を出さない（lost =「結果を復元できません」）
export const replayExam = (s, snap) => Array.isArray(snap) ? applySnap(s, snap) : Object.assign(s, { lost: true });
// 途中答案は答案IDごとに保存する（閉じた答案だけを消す。ほかの答案は残す）
export const SESS_MAX = 8;
// 壊れた物（null など）は保存の前に捨てる。上限 SESS_MAX は演習と採点済みだけ（古い物から消す）。未完了の模試は知らせずに消さない
export function sessPut(map, s, at) {
  const m = Object.entries({ ...map, [examId(s)]: { ...s, at } }).filter(([, x]) => cleanSess(x)).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  const keep = x => x.mode === "exam" && !x.done;
  return Object.fromEntries([...m.filter(([, x]) => keep(x)), ...m.filter(([, x]) => !keep(x)).slice(0, SESS_MAX)]);
}
export const sessDrop = (map, sid) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== sid));
// 「進む」で控えから答案に入り直してよいか。採点済みは保存から消してあるので戻す（結果の再表示）。
// 未完了は、保存してある最新の分と位置・答えが同じ時だけ（別のタブが答えを足した・閉じた後の古い控えで上書きしない）
const canon = o => JSON.stringify(Object.entries(o && typeof o === "object" ? o : {}).sort());
export const sessCacheOk = (c, saved) => !!c.done || (!!saved && typeof saved === "object" && !saved.done && saved.i === c.i
  && (saved.g ?? null) === (c.g ?? null) && ["ans", "rec", "flip"].every(k => canon(saved[k]) === canon(c[k])));
export const sessLatest = (map, ok) => Object.values(map).map(cleanSess).filter(s => s && ok(s)).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
// 初めての端末が新しい世代へ記録を引き継いだ時・消した世代を確定した時: 答案の世代も一緒に上げる
export const sessRetag = (map, from, to) => Object.fromEntries(Object.entries(map).map(([k, s]) => [k, s?.g === from ? { ...s, g: to } : s]));
// その日の予測点を記録し直すか（合わせた後の記録で、変わった時だけ）
// 出題数が分からない時（countHold）は保存しない（保留を0点として残さない）
export const predEntry = (stored, pr, now) => pr?.ready && !countHold(pr) && stored?.[0] !== pr.score ? [pr.score, Math.max(now, (stored?.[1] || 0) + 1)] : null;
// 記録の状態の文
// standalone: Artifact の外（GitHub Pages など。window.claude が無い）。そこではアカウントが無いのが当たり前なので、落ち着いた言葉にする
export function syncMessage({ localOk, mode, sync, standalone }) {
  if (!localOk) return "この端末に記録を保存できませんでした（容量がいっぱいなど）。画面を閉じると消えるおそれがあります。下の「書き出す」で控えを取ってください。";
  if (mode === "pending") return "記録を読み込んでいます…";
  if (mode === "local" && standalone) return "記録はこの端末に保存されます。";
  if (mode === "local") return "アカウントを確認できなかったので、この端末だけに記録しています。この分はアカウントの記録とは合わせません。";
  return { cloud: "記録はアカウントにも保存しています。スマホとPCで同じ記録が使えます。", local: "記録はこの端末に保存しています。", slow: "アカウントへの保存に時間がかかっています。この端末には保存されています。終わってから続きを送ります。", error: "アカウントへの保存に失敗しました。この端末には保存されています。次の保存の時にもう一度試します。", full: "この端末の記録が大きくなりすぎたため、アカウントへの保存を止めました。この端末には保存されています。" }[sync] || "";
}

const standalone = () => !globalThis.window?.claude?.use;

// ---------- 記録の検証（端末・db の各文書の、すべての入口で使う） ----------
const num = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const idOk = k => typeof k === "string" && k.length <= 64 && /^[\w-]+$/.test(k) && k !== "__proto__";
export const devOk = v => typeof v === "string" && /^[a-z0-9]{8,32}$/.test(v);
export function cleanProgress(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = emptyProgress();
  out.gen = Number.isInteger(raw.gen) && raw.gen >= 0 && raw.gen < 1e9 ? raw.gen : 0;
  out.gat = num(raw.gat, 0, 1e14) ? raw.gat : 0;
  out.gdev = idOk(raw.gdev) ? raw.gdev : "";
  out.ex = Array.isArray(raw.ex) ? raw.ex.filter(idOk).slice(-EX_MAX) : [];
  if (idOk(raw.dev)) out.dev = raw.dev;
  if (raw.q && typeof raw.q === "object") for (const [id, e] of Object.entries(raw.q)) {
    if (!idOk(id) || !e || typeof e !== "object") continue;
    if (!num(e.n, 0, 1e6) || !num(e.c, 0, e.n) || !num(e.last, 0, 1e14)) continue;
    const x = { n: Math.floor(e.n), c: Math.floor(e.c), last: e.last, box: num(e.box, 0, 5) ? Math.floor(e.box) : 0, due: num(e.due, 0, 1e14) ? e.due : 0 };
    if (e.flag === true) x.flag = true;
    x.ft = num(e.ft, 0, 1e14) ? e.ft : x.last; // 前の版は★を変えた時も last を進めていた
    if (e.u === 1 || e.u === true) x.u = 1;
    x.ut = num(e.ut, 0, 1e14) ? e.ut : x.last;
    // 前の版の履歴は日番号（1e5 未満）か秒（1e10 未満）。日番号はその日の 0 時（UTC）の秒に、秒はミリ秒に直す
    if (Array.isArray(e.h)) {
      const h = e.h.filter(v => Number.isInteger(v) && v >= 0 && v < 1e14).map(v => v < 1e5 ? Math.floor(v / 2) * 172800 + v % 2 : v)
        .map(v => v < 1e10 ? Math.floor(v / 2) * 2000 + v % 2 : v).slice(-HIST);
      if (h.length) x.h = h;
    }
    out.q[id] = x;
  }
  if (raw.days && typeof raw.days === "object") for (const [k, v] of Object.entries(raw.days))
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && num(v, 0, 1e5)) out.days[k] = Math.floor(v);
  if (raw.memos && typeof raw.memos === "object") for (const [id, m] of Object.entries(raw.memos))
    if (idOk(id) && m && typeof m.t === "string" && num(m.at, 0, 1e14)) out.memos[id] = { t: m.t.slice(0, MEMO_MAX), at: m.at };
  if (raw.read && typeof raw.read === "object") for (const [id, m] of Object.entries(raw.read))
    if (idOk(id) && m && (m.r === 0 || m.r === 1) && num(m.at, 0, 1e14)) out.read[id] = { r: m.r, at: m.at };
  if (raw.pred && typeof raw.pred === "object") for (const [k, v] of Object.entries(raw.pred))
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Array.isArray(v) && num(v[0], 0, 125) && num(v[1], 0, 1e14)) out.pred[k] = [Math.round(v[0]), v[1]];
  const s = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
  out.settings = { font: [0, 1, 2, 3].includes(s.font) ? s.font : 1, goal: num(s.goal, 5, 200) ? Math.round(s.goal) : 20, at: num(s.at, 0, 1e14) ? s.at : 0 };
  if (typeof s.goalSet === "boolean") out.settings.goalSet = s.goalSet;
  if (Array.isArray(s.parts)) { const ps = ["A", "B", "C"].filter(x => s.parts.includes(x)); if (ps.length) out.settings.parts = ps; }
  if (examDateOk(s.examDate)) out.settings.examDate = s.examDate;
  const eh = cleanExamHist(raw.eh); if (eh.length) out.eh = eh; // 模試の履歴（ある時だけ）
  return out;
}

// ---------- 記録の合わせ方（端末ごとの記録を足す） ----------
// 時刻はミリ秒。同じ時刻なら端末IDの大きい方を新しいとみなす（どの端末でも同じ答えになる）。
const later = (t1, d1, t2, d2) => t1 > t2 || (t1 === t2 && (d1 || "") > (d2 || ""));
// いちばん新しい世代の組 (gen, gat, gdev) と同じ組の記録だけを使う。回数と日ごとの数は足す。
// 正誤・復習予定は答えた日時、★は ft、自信なしは ut、メモ・読んだ印・予測・設定は at の新しい方。
export function combineSources(list) {
  list = list.filter(Boolean);
  const top = list.reduce((t, p) => genCmp(p, t) > 0 ? p : t, emptyProgress());
  list = list.filter(p => genCmp(p, top) === 0);
  const out = emptyProgress(), acc = {}, md = {}, rd = {}, pd = {}, ex = new Set();
  Object.assign(out, genOf(top));
  let best = null;
  for (const p of list) {
    const d = p.dev || "";
    (p.ex || []).forEach(x => ex.add(x));
    for (const [id, e] of Object.entries(p.q || {})) {
      const a = acc[id] ||= { n: 0, c: 0, hs: [] };
      a.n += e.n; a.c += e.c; if (e.h) a.hs.push(...e.h.map(v => [v, d]));
      if (!a._s || later(e.last, d, a._s.last, a.sd)) { a._s = e; a.sd = d; }
      if (!a._f || later(e.ft || 0, d, a._f.ft || 0, a.fd)) { a._f = e; a.fd = d; }
      if (!a._u || later(e.ut || 0, d, a._u.ut || 0, a.ud)) { a._u = e; a.ud = d; }
    }
    for (const [id, m] of Object.entries(p.memos || {})) if (!out.memos[id] || later(m.at, d, out.memos[id].at, md[id])) { out.memos[id] = { ...m }; md[id] = d; }
    for (const [id, m] of Object.entries(p.read || {})) if (!out.read[id] || later(m.at, d, out.read[id].at, rd[id])) { out.read[id] = { ...m }; rd[id] = d; }
    for (const [k, v] of Object.entries(p.days || {})) out.days[k] = (out.days[k] || 0) + v;
    for (const [k, v] of Object.entries(p.pred || {})) if (!out.pred[k] || later(v[1], d, out.pred[k][1], pd[k])) { out.pred[k] = [...v]; pd[k] = d; }
    if (!best || later(p.settings?.at || 0, d, best.settings?.at || 0, best.dev)) best = p;
  }
  if (best?.settings) out.settings = { ...best.settings };
  out.ex = [...ex].slice(-EX_MAX);
  const eh = cleanExamHist(list.flatMap(p => p.eh || [])); if (eh.length) out.eh = eh;
  for (const [id, a] of Object.entries(acc)) {
    const s = a._s, x = { n: a.n, c: a.c, last: s.last, box: s.box, due: s.due, ft: a._f.ft || 0, ut: a._u.ut || 0 };
    // 履歴は全端末の分をミリ秒の順（同じなら端末ID）に並べてから直近3回。いちばん新しい答えを最後に置く（正誤の判定に使う）
    let h = a.hs.sort((p, q) => Math.floor(p[0] / 2) - Math.floor(q[0] / 2) || (p[1] > q[1]) - (p[1] < q[1])).map(v => v[0]);
    if (s.h?.length) { const v = s.h.at(-1); h.splice(h.lastIndexOf(v), 1); h.push(v); }
    h = h.slice(-HIST);
    if (h.length) x.h = h;
    if (a._f.flag) x.flag = true;
    if (a._u.u) x.u = 1;
    out.q[id] = x;
  }
  return out;
}

export const stable = v => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x);
export const bytes = s => new TextEncoder().encode(s).length;
// 上限に近い時だけ、アカウントへ送る写しの履歴を「最後の1回」に縮める（最後の正誤は残す）。
export function slimForSync(p) { // 模試の履歴（eh）は小さい（最大30件）のでそのまま残す
  return { ...p, q: Object.fromEntries(Object.entries(p.q).map(([id, e]) => [id, e.h?.length > 1 ? { ...e, h: e.h.slice(-1) } : e])) };
}
// 端末ごとの文書（v:3、時刻はミリ秒）は短い形で持つ: 問題ごとに [回数, 正解, 答えた時刻, box, 復習の時刻, ★, ★の時刻, 自信なし, その時刻, 履歴…]
// 後ろの5つが全部 0 なら省く。v:2（前の版の端末の文書）は時刻が秒。v:3 までは履歴が日番号（cleanProgress で直す）。v:4 は seq を持つ。
// v:4 は短くするため、復習の時刻を last との差、★・自信なしの時刻を rel（0 = 無し、奇数 = last 以後、偶数 = last より前）で持つ。
// v:5 は履歴（ミリ秒）を、最後に答えた時刻の値からの差 + 1 で持つ（最後の答えは 1 か 2）。文書に ids（含めた操作ID）を持つ。
// 読んだ印（read: { ID: [r, at] }）は v:5 のまま、ある時だけ入れる（前の版の端末は知らない鍵を読まないだけ）。
const rel = (v, last) => !v ? 0 : v >= last ? (v - last) * 2 + 1 : (last - v) * 2 + 2;
const unrel = (x, last) => typeof x !== "number" ? NaN : !x ? 0 : x % 2 ? last + (x - 1) / 2 : last - (x - 2) / 2;
export function packProgress(p) {
  const q = {};
  for (const [id, e] of Object.entries(p.q)) {
    const a = [e.n, e.c, e.last, e.box, e.due - e.last], hb = histVal(e.last, true) + 1;
    const more = [e.flag ? 1 : 0, rel(e.ft, e.last), e.u ? 1 : 0, rel(e.ut, e.last), ...(e.h || []).map(v => hb - v)];
    q[id] = more.some(v => v !== 0) ? a.concat(more) : a;
  }
  const read = Object.entries(p.read || {});
  return { q, days: p.days, memos: Object.fromEntries(Object.entries(p.memos).map(([k, m]) => [k, [m.t, m.at]])),
    ...(read.length ? { read: Object.fromEntries(read.map(([k, m]) => [k, [m.r, m.at]])) } : {}),
    pred: p.pred, settings: p.settings, ...genOf(p), ex: p.ex || [], ...(p.eh?.length ? { eh: p.eh } : {}) };
}
export function unpackProgress(doc) {
  const x = doc?.p;
  if (!doc || ![2, 3, 4, 5].includes(doc.v) || !x || typeof x !== "object" || !x.q || typeof x.q !== "object") return null;
  const k = doc.v === 2 ? 1000 : 1, ms = v => typeof v === "number" ? v * k : NaN, q = {};
  for (const [id, a] of Object.entries(x.q)) {
    if (!Array.isArray(a) || a.length < 5) continue;
    const last = ms(a[2]), v4 = doc.v >= 4, t = x => v4 ? unrel(x, last) : ms(x);
    const e = { n: a[0], c: a[1], last, box: a[3], due: v4 ? last + a[4] : ms(a[4]), ft: a.length > 5 ? t(a[6]) : 0, ut: a.length > 5 ? t(a[8]) : 0 };
    if (a[5] === 1) e.flag = true;
    if (a[7] === 1) e.u = 1;
    if (a.length > 9) e.h = doc.v === 5 ? a.slice(9).map(r => histVal(last, true) + 1 - r) : a.slice(9);
    q[id] = e;
  }
  const pairs = (o, f) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, f(v)]));
  return { q, days: x.days, memos: pairs(x.memos, v => ({ t: v[0], at: ms(v[1]) })), read: pairs(x.read, v => ({ r: v[0], at: ms(v[1]) })), pred: pairs(x.pred, v => [v[0], ms(v[1])]), settings: x.settings, gen: x.gen, gat: x.gat, gdev: x.gdev, ex: x.ex, ...(Array.isArray(x.eh) && x.eh.length ? { eh: x.eh } : {}) };
}
export function docBody(p, now, seq = 0, ids = []) {
  let body = { v: 5, p: packProgress(p), seq, ids, savedAt: now };
  if (bytes(JSON.stringify(body)) > DOC_MAX) body = { ...body, p: packProgress(slimForSync(p)) };
  return bytes(JSON.stringify(body)) > DOC_MAX ? null : body;
}

// ---------- 端末の記録（基準 + まだ送っていない変更） ----------
// 端末IDは記録と同じ値の中（dev）に持つ。別々に失われると、同じ解答を新しい端末の分として二重に数えるため。
export const MINE_KEY = uid => `kaigo-mine-v2:${uid || "local"}`;
export const PRE_KEY = "kaigo-pre-v1";        // 本人確認の間に解いた分（ユーザーが分かったら1回だけ移して消す）
export const OLD_DEV_KEY = "kaigo-device-v1"; // 第3版は端末IDを別のキーに持っていた
export const IDS_MAX = 200;                   // 文書と端末に覚えておく、送った操作IDの数
export const opIdOk = v => typeof v === "string" && /^[\w-]{1,40}$/.test(v);
// 操作ID: 作った時に決めて変えない（端末の値が古くても、同じIDを二度出さないように乱数）
export const newOpId = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), b => b.toString(36).padStart(2, "0")).join("");
export const emptyLoc = dev => ({ dev, base: emptyProgress(), bs: 0, bids: [], ops: [] });
export const lastSeq = loc => Math.max(0, ...loc.ops.map(o => o[0]));
const sameGen = (a, b) => genCmp(a, b) === 0;
// 端末の値の形を確かめる。第4版までの形（記録そのもの）は、それを基準にして読む。
// 前の版の変更（操作IDが無い）は L<順番> を操作IDにし、基準と同じ世代とみなす。
export function cleanLoc(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const dev = devOk(raw.dev) ? raw.dev : null;
  if (!raw.base) { const p = cleanProgress(raw); return p && { dev, base: p, bs: 0, bids: [], ops: [] }; }
  const base = cleanProgress(raw.base);
  if (!base) return null;
  const ops = (Array.isArray(raw.ops) ? raw.ops : []).filter(o => Array.isArray(o) && num(o[0], 0, 1e15))
    .map(o => { const d = cleanProgress(o[1]), id = opIdOk(o[2]) ? o[2] : null; return d && [o[0], id ? d : { ...d, ...genOf(base) }, id || `L${o[0]}`]; }).filter(Boolean);
  const out = { dev, base, bs: num(raw.bs, 0, 1e15) ? raw.bs : 0, bids: Array.isArray(raw.bids) ? raw.bids.filter(opIdOk).slice(-IDS_MAX) : [], ops };
  if (raw.rq && num(raw.rq.at, 0, 1e14)) out.rq = { at: raw.rq.at, seen: genOf(cleanProgress(raw.rq.seen || {})) };
  return out;
}
// 自分の記録 = 基準 + まだ送っていない変更のうち、基準と同じ世代で作った物（消した前の世代の変更は数えない）
export function mineOf(loc) {
  return { ...combineSources([loc.base, ...loc.ops.filter(o => sameGen(o[1], loc.base)).map(o => o[1])]), dev: loc.dev };
}
// 記録を変える: fn(変更, 今の自分の記録) で、空の変更に書き込む。変更は今の世代と操作IDを持つ。
export function addOp(loc, fn, now, id = newOpId()) {
  const mine = mineOf(loc), d = { ...emptyProgress(), ...genOf(loc.base) };
  fn(d, mine);
  const empty = !Object.keys(d.q).length && !Object.keys(d.days).length && !Object.keys(d.memos).length && !Object.keys(d.read).length && !Object.keys(d.pred).length && !d.settings.at && !d.ex.length && !d.eh?.length;
  return empty ? loc : { ...loc, ops: [...loc.ops, [Math.max(now, lastSeq(loc) + 1), d, id]] };
}
// 端末に保存してある値（raw）と手元の値（cur）のどちらを使うか。保存に失敗した手元の分も、鍵の無いブラウザーの別のタブの分も失わない:
// 新しい世代の方を使い、同じ世代なら先まで送った方の基準に、まだ送っていない変更を両方から（同じ操作IDは1回、送った操作IDは除いて）足す。
export function pickLoc(raw, cur) {
  const x = cleanLoc(raw);
  if (!x) return cur;
  const g = genCmp(x.base, cur.base);
  if (g) return g > 0 ? { ...x, dev: cur.dev } : cur;
  const [b, o] = x.bs >= cur.bs ? [x, cur] : [cur, x], skip = new Set([...b.bids, ...b.ops.map(op => op[2])]);
  return { ...b, dev: cur.dev, ops: [...b.ops, ...o.ops.filter(op => !skip.has(op[2]))].sort((p, q) => p[0] - q[0]) };
}
// 本人確認の間に解いた分（一時のキーの変更）を、その人の記録の変更として足す。操作IDは作った時のまま（もう足した・送った物は足さない）。
// 1回の答えは、本人の今の記録（復習の段階）から数え直す（確認中は空の記録から数えていたため）。srcs はほかの端末の写し。
export function adoptPre(loc, pre, now, srcs = []) {
  const have = new Set([...loc.bids, ...loc.ops.map(o => o[2])]);
  let l = loc;
  for (const [, d, id] of pre?.ops || []) {
    if (have.has(id)) continue;
    have.add(id);
    const view = combineSources([mineOf(l), ...srcs]), x = { ...d, ...genOf(l.base), q: { ...d.q }, days: { ...d.days } };
    if ((d.ex || []).some(sid => view.ex.includes(sid))) continue; // 本人の記録で採点済みの答案を、確認中にもう一度採点した分は足さない
    for (const [qid, e] of Object.entries(d.q)) {
      if (e.n !== 1) continue;
      const k = dayKey(e.last);
      delete x.q[qid]; if (!((x.days[k] = (x.days[k] || 0) - 1) > 0)) delete x.days[k];
      const y = recordAnswer(x, qid, e.c === 1, e.last, view.q[qid]);
      if (e.flag) { y.flag = true; y.ft = e.ft; }
    }
    l = { ...l, ops: [...l.ops, [Math.max(now, lastSeq(l) + 1), x, id]] };
  }
  return l;
}
// 記録を消す: いまは仮の世代（知っている中でいちばん大きい回数の次, 消した時刻, この端末）にして、要求（rq）を残す。
// 送る時に、ほかの端末の世代との前後を確かめて確定する（syncRound）。
export function resetLoc(loc, view, now) {
  const g = { gen: Math.max(view.gen || 0, loc.base.gen || 0) + 1, gat: now, gdev: loc.dev || "" };
  return { dev: loc.dev, base: { ...emptyProgress(), settings: { ...view.settings }, ...g }, bs: loc.bs, bids: [], ops: [], rq: { at: now, seen: genOf(view) } };
}
// 画面に出す世代（ほかの端末の写しを含めた中でいちばん新しい物）と、書き込む先の世代をそろえる。
// 自分の記録の方が古い世代なら、その分は画面に出ていない（同期でも捨てる）ので捨てて、その世代に入る。消す要求の途中はそろえない（送る時に決める）。
export function alignLoc(loc, srcs) {
  if (loc.rq) return loc;
  const top = srcs.reduce((t, p) => p && genCmp(p, t) > 0 ? p : t, loc.base);
  return top === loc.base ? loc : { dev: loc.dev, base: { ...emptyProgress(), settings: loc.base.settings, ...genOf(top) }, bs: loc.bs, bids: [], ops: [] };
}
export function openMine(get, uid, makeId) {
  const key = MINE_KEY(uid), raw = get(key), c = cleanLoc(raw);
  const dev = c?.dev || (c && devOk(get(OLD_DEV_KEY)) ? get(OLD_DEV_KEY) : null);
  let loc;
  if (dev) loc = { ...c, dev };
  // どの端末の文書の分か分からない記録は数えない（その分はアカウントの文書に残っている）。設定と世代だけ引き継ぐ。
  else loc = { ...emptyLoc(makeId()), base: { ...emptyProgress(), settings: c?.base.settings || emptyProgress().settings, ...genOf(c?.base) } };
  return { key, dev: loc.dev, loc, mine: mineOf(loc) };
}

// 第4版までの形どうし（順番が無い）だけで使う: 同じ端末の2つの写しを、問題ごとに回数の多い方で合わせる。
const touched = e => Math.max(e.last, e.ft || 0, e.ut || 0);
export function mergeSame(a, b) {
  if (!b || genCmp(a, b) !== 0) return a;
  const out = { ...a, q: { ...a.q }, days: { ...a.days }, memos: { ...a.memos }, read: { ...a.read }, pred: { ...a.pred } };
  for (const [id, e] of Object.entries(b.q)) { const x = out.q[id]; if (!x || e.n > x.n || (e.n === x.n && touched(e) > touched(x))) out.q[id] = e; }
  for (const [k, v] of Object.entries(b.days)) out.days[k] = Math.max(out.days[k] || 0, v);
  for (const [id, m] of Object.entries(b.memos)) if (!out.memos[id] || m.at > out.memos[id].at) out.memos[id] = m;
  for (const [id, m] of Object.entries(b.read || {})) if (!out.read[id] || m.at > out.read[id].at) out.read[id] = m;
  for (const [k, v] of Object.entries(b.pred)) if (!out.pred[k] || v[1] > out.pred[k][1]) out.pred[k] = v;
  if ((b.settings?.at || 0) > (a.settings?.at || 0)) out.settings = b.settings;
  if (b.eh?.length) { const eh = cleanExamHist([...(a.eh || []), ...b.eh]); if (eh.length) out.eh = eh; }
  return stable(out) === stable(a) ? a : out;
}

export const withTimeout = (pr, ms) => { let t; return Promise.race([pr, new Promise((_, rej) => { t = setTimeout(() => rej(new Error("timeout")), ms); })]).finally(() => clearTimeout(t)); };

// ---------- アカウントとの同期（1回分）。db は claude.use("db") の名前空間。 ----------
// 自分の端末の文書 dev_<端末ID> にだけ書く。ほかの端末の文書は読むだけ。前の版の文書 progress は読まない。
// 自分の文書の版（seq）が端末の基準より新しければ（端末への保存に失敗して開き直した時など）、それを基準にし、
// 文書が受け取った操作ID（ids）に無い変更だけを足す。文書の方が古ければ（遅れた古い書き込み）、端末の基準で書き直す。
// より新しい世代の文書があれば、記録が消されたので、自分の記録と変更を捨てて（設定は残す）その世代になる。
export async function syncRound({ db, uid, deviceId, loc, now = Date.now(), write = (path, body) => db.doc(path).set(body) }) {
  const snap = await withTimeout(db.collection(`data/users/${uid}`).get(), 20000); // 読むだけなので、止まったら打ち切ってよい
  const srcs = {};
  let ownRaw = null, bad = 0;
  for (const d of snap.docs) {
    if (!d.exists || !d.id.startsWith("dev_")) continue;
    const data = d.data() || {};
    if (d.id === `dev_${deviceId}`) { ownRaw = data; continue; }
    const p = cleanProgress(unpackProgress(data));
    if (!p) { bad++; continue; }
    srcs[d.id] = { ...p, dev: d.id.slice(4) };
  }
  const own = ownRaw && cleanProgress(unpackProgress(ownRaw)), oseq = num(ownRaw?.seq, 0, 1e15) ? ownRaw.seq : 0;
  const oids = Array.isArray(ownRaw?.ids) ? ownRaw.ids.filter(opIdOk) : null; // 前の版の文書には無い
  const from = genOf(loc.base), others = Object.values(srcs);
  let { base, bs, bids, ops } = loc, rq = loc.rq || null, reset = false, relabel = null;
  const move = g => { relabel = genOf(g); base = { ...base, ...relabel }; ops = ops.map(o => sameGen(o[1], from) ? [o[0], { ...o[1], ...relabel }, o[2]] : o); };
  const drop = top => { reset = true; base = own && sameGen(own, top) ? own : { ...emptyProgress(), settings: base.settings, ...genOf(top) }; bs = Math.max(oseq, bs); bids = own && sameGen(own, top) ? oids || [] : []; ops = []; };
  if (rq) { // 消す要求の確定: ほかの端末の世代 T と前後を比べる
    const T = others.reduce((t, p) => genCmp(p, t) > 0 ? p : t, emptyProgress()), ours = p => p && p.gdev === deviceId && p.gat === rq.at;
    let F = null;
    if (ours(T)) F = genOf(T); // ほかの端末が、もうこの端末の消した世代に入っている
    else if (ours(own) && genCmp(own, T) >= 0) F = genOf(own); // 前に確定して送った
    else if (genCmp(T, rq.seen) <= 0 || T.gat < rq.at) F = { gen: Math.max(T.gen || 0, rq.seen.gen) + 1, gat: rq.at, gdev: deviceId }; // こちらが後で消した
    if (F) { if (!sameGen(F, base)) move(F); } else drop(T); // ほかの端末が後で消した: その世代に入る（この端末が消した後に答えた分は捨てる）
  }
  if (own && sameGen(own, base)) {
    if (oseq > bs) { // db の方が先まで進んでいる: それを基準に。前の版の変更（L…）は順番で照合する
      base = own; bs = oseq; bids = oids || [];
      if (!oids) ops = ops.filter(o => !(o[2].startsWith("L") && o[0] <= oseq));
    } else if (!oseq && !bs) base = mergeSame(base, own);
  }
  const sentSet = new Set(bids);
  ops = ops.filter(o => !sentSet.has(o[2]));
  const top = [own, ...others].reduce((t, p) => p && genCmp(p, t) > 0 ? p : t, base);
  if (genCmp(top, base) > 0) {
    if (ownRaw) drop(top); // この端末は消された時にもういた: 知らずに答えた分は捨てる（自分の文書の方が新しい世代なら、それを使う）
    else move(top);        // 初めての端末（自分の文書がまだ無い）は、記録を残してその世代に入る
  }
  ops = ops.filter(o => sameGen(o[1], base));
  const mine = mineOf({ dev: deviceId, base, bs, bids, ops }), ids = [...bids, ...ops.map(o => o[2])].slice(-IDS_MAX);
  let body = docBody(mine, now, bs, ids), wrote = false;
  const same = body && ownRaw && ownRaw.v === body.v && ownRaw.seq === bs && stable(ownRaw.p) === stable(body.p) && stable(ownRaw.ids) === stable(ids); // 送る形のまま比べる
  if (body && !same) {
    body = { ...body, seq: Math.max(bs, oseq) + 1 }; // 版は数えるだけ（時計を使わない）
    await write(`data/users/${uid}/dev_${deviceId}`, body); wrote = true;
  }
  const out = body ? { dev: deviceId, base: mine, bs: body.seq, bids: ids, ops: [] } : { dev: deviceId, base, bs, bids, ops, ...(rq && !reset ? { rq } : {}) };
  // sent は今回の文書に入れた全部の操作ID（文書と端末に覚えるのは直近 IDS_MAX だけ。切った分を未送信に戻すと二重に数える）
  return { loc: out, from, inBs: loc.bs, sent: body ? [...bids, ...ops.map(o => o[2])] : [], relabel, reset, srcs, wrote, full: !body, bad };
}
// 1回分の結果を、いま端末にある値に合わせる。送っている間に足した変更（送った操作IDに無い物）は残す（世代を上げた時は一緒に上げる）。
export function applyRound(L, r) {
  if (!sameGen(L.base, r.from) || L.bs > r.inBs) return L; // 待っている間に、この端末で消した・別のタブが先に進めた
  const known = new Set([...r.sent, ...r.loc.ops.map(o => o[2])]);
  const extra = r.reset ? [] : L.ops.filter(o => !known.has(o[2]) && sameGen(o[1], r.from)).map(o => r.relabel ? [o[0], { ...o[1], ...r.relabel }, o[2]] : o);
  return { ...r.loc, dev: L.dev, ops: [...r.loc.ops, ...extra] };
}

// 書き込みは同時に1つだけ（タブの間も navigator.locks があれば1つ）。遅れている間に頼まれた分は、終わってから最新の記録でもう1回。
// 書き込みが返らない時は、時間がたっても同じ文書へ重ねて送らない（端末に残したまま、返るまで待つ）。遅れて返った時は、文書を読み直す。
export function createSync({ db, uid, getDev, readLoc, onDone, onSlow = () => {}, now = Date.now, slowMs = 15000, locks = globalThis.navigator?.locks, canWrite = () => true }) {
  let running = null, dirty = false;
  const api = { flush() { dirty = true; return running ||= run(); }, get busy() { return !!running; } };
  async function run() {
    await null; // すぐ終わる時（見るだけ・例外）も、running への代入の後で外す（先に外れると、終了済みの物が残って止まる）
    try {
      do {
        dirty = false;
        if (!canWrite()) break; // 見るだけのタブになった
        let late = false;
        const slow = setTimeout(() => { late = true; onSlow(); }, slowMs), sent = stable(mineOf(readLoc()));
        const round = async () => onDone(await syncRound({ db, uid, deviceId: getDev(), loc: readLoc(), now: now() }), null);
        try { await (locks ? locks.request(`kaigo-sync:${uid}`, round) : round()); }
        finally { clearTimeout(slow); }
        if (late || stable(mineOf(readLoc())) !== sent) dirty = true; // 書いている間に記録が変わった・遅れて返った: もう1回（読み直して、要れば書き直す）
      } while (dirty);
    } catch (e) { dirty = true; onDone(null, e); } // 失敗は次に頼まれた時にもう一度
    finally { running = null; }
  }
  return api;
}

// ---------- 操作できるのは1つのタブだけ ----------
// navigator.locks の kaigo-active を、ページが開いている間ずっと持つ。取れなかったタブは見るだけ。
// take: BroadcastChannel で前のタブに手放させてから取る（前のタブが応えなければ、wait ミリ秒で奪う）。locks が無ければ、いつも操作できる。
// 手放し方は2つ。協調（"take" の知らせを wait より前に受けた）の時だけ、onLose(true) で最後の保存をしてから手放す。
// 強制（鍵を奪われた・wait を過ぎて届いた知らせ）の時は onLose(false)。新しいタブがもう書いているので何も保存しない。
// 最初の request() が拒否された時は、見るだけにして failed に理由を持つ（take でもう一度試せる）。
export function createActive({ locks, bc, onChange = () => {}, onLose = () => {}, wait = 3000, now = Date.now }) {
  const NAME = "kaigo-active", a = { state: locks ? "wait" : "active", taking: false, failed: "" };
  const hold = () => { const was = a.state; a.state = "active"; a.taking = false; a.failed = ""; onChange(was); return new Promise(r => (a.release = r)); };
  a.lose = (coop = false) => {
    if (a.state !== "active") return;
    if (coop) onLose(true); // まだ操作できる間に、下書き・途中答案を保存する
    a.state = "readonly"; a.release?.(); a.release = null;
    if (!coop) onLose(false);
    onChange("active");
  };
  a.ready = !locks ? Promise.resolve() : new Promise(res => {
    locks.request(NAME, { ifAvailable: true }, l => {
      if (!l) { a.state = "readonly"; res(); onChange("wait"); return; }
      const h = hold(); res(); return h;
    }).catch(e => {
      if (a.state !== "wait") return a.lose(); // 奪われた
      a.state = "readonly"; a.failed = e?.name || "エラー"; res(); onChange("wait"); // 最初から取れなかった
    });
  });
  if (bc) bc.onmessage = e => { const at = e.data?.take; if (Number.isFinite(at)) a.lose(now() - at < wait); };
  a.take = () => {
    if (!locks || a.state === "active" || a.taking) return;
    a.taking = true;
    bc?.postMessage({ take: now() });
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), wait), got = () => { clearTimeout(t); return hold(); };
    locks.request(NAME, { signal: ctl.signal }, got).catch(e => {
      if (a.state === "active") return a.lose(); // 取った後で奪われた
      if (!ctl.signal.aborted) { clearTimeout(t); a.taking = false; a.failed = e?.name || "エラー"; onChange(a.state); return; }
      return locks.request(NAME, { steal: true }, got).catch(() => a.lose());
    });
  };
  return a;
}

export function streak(days, now) {
  let d = new Date(now), n = 0;
  if (!days[dayKey(+d)]) d.setDate(d.getDate() - 1); // 今日まだでも、昨日まで続いていれば切らない
  while (days[dayKey(+d)] > 0) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function daysUntil(target, now) {
  const t = new Date(now); t.setHours(0, 0, 0, 0);
  return Math.round((target - t) / DAY);
}

export function stats(p, ids) {
  let n = 0, c = 0, done = 0;
  for (const id of ids) { const e = p.q[id]; if (e?.n) { n += e.n; c += e.c; done++; } }
  return { n, c, done, total: ids.length, rate: n ? c / n : null };
}

// 今の力: 答えた問題のうち、最後に正解した割合
export function nowRate(p, ids) {
  let done = 0, ok = 0;
  for (const id of ids) { const e = p.q[id]; if (e?.n > 0) { done++; if (lastOk(e)) ok++; } }
  return { done, ok, total: ids.length, rate: done ? ok / done : null };
}

// 検索: 全角半角・大小・カタカナとひらがなを同じに見る
export const norm = s => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const terms = s => norm(s).split(/\s+/).filter(Boolean);
export const hit = (text, ws) => { const t = norm(text); return ws.length > 0 && ws.every(w => t.includes(w)); };

// AI先生
export const AI_FOLLOW = {
  easy: ["もっと簡単に", "今の説明を、もっと簡単な言葉で、短く言い直してください。200字くらい。"],
  memo: ["覚え方は？", "この問題の要点の覚え方を、場面を思い浮かべる方法や短い語呂で、2〜3個教えてください。"],
  diff: ["まちがえやすい所は？", "まちがえやすい選択肢と正答のちがいを、短く比べて教えてください。"],
};
export function aiFirstPrompt(q, x, chosen, cs, subjName) {
  const lines = [
    "あなたは介護福祉士国家試験の受験生を教える先生です。次の過去問と公式の正答、このアプリの解説を読み、この内容から外れずに、受験生にやさしく説明してください。",
    "正答は変えないでください。ここに書かれていない事を言い切らないでください。法改正などで今と違う可能性がある時は、そう書いてください。",
    "答え方: 日本語の です・ます調。300字くらい。見出し・表・記号の飾り（** や #）は使わず、短い段落で。",
    "",
    `【問題】第${q.exam}回 問題${q.no}（${subjName}）`,
    cs ? `【事例】${cs.text}` : "",
    q.stem,
    ...q.choices.map((c, i) => `${i + 1}. ${c || "（図の選択肢）"}`),
    `【公式の正答】${q.ans.length ? q.ans.join("・") : "全員正解（不成立）"}`,
    chosen != null ? `【受験生が選んだ答え】${chosen}（${isCorrect(q, chosen) ? "正解" : "不正解"}）` : "",
    x ? `【アプリの解説】要点: ${x.point || ""}\n${(Array.isArray(x.why) ? x.why : []).map((w, i) => `選択肢${i + 1}: ${w}`).join("\n")}${x.memo ? `\n覚え方・関連: ${x.memo}` : ""}` : "【アプリの解説】なし",
  ];
  return lines.filter(l => l !== "").join("\n");
}
// sample のことわりの形を、画面のふるまいに分ける
export function aiErrorKind(code) {
  if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(code)) return "hide";
  if (code === "rate_limited") return "wait";
  if (code === "cancelled") return "cancel";
  if (code === "refused") return "refused";
  if (code === "session_expired") return "login";
  return "retry";
}
// 1回たずねる。turns は [{role, content}]（user で始まり user で終わる）。結果は {text} か {error:kind, text}。
export async function askAI(sample, turns, { onText, signal } = {}) {
  const opts = { onText, signal };
  if (turns.length > 1) opts.cache = false;
  try {
    const r = await sample(turns, opts);
    return { text: r.text, truncated: !!r.truncated };
  } catch (e) {
    const kind = aiErrorKind(e?.code);
    return { error: kind, text: kind === "refused" ? "" : (e?.text || "") };
  }
}

// ===================== ここから画面 =====================

// 途中答案は答案IDごと（v3 のキー）。v2 のキー（1つだけ）は、操作できるタブが開いた時に1回だけ移す
const LS = { backupPrev: "kaigo-backup-prev-v1", sess: "kaigo-sess-v3", sessOld: "kaigo-session-v2", exDone: "kaigo-exdone-v1", ui: "kaigo-ui-v1", v2ui: "kaigo-v2-ui-v1", look: "kaigo-look-v1", elim: "kaigo-elim-v1", srcs: uid => `kaigo-srcs-v2:${uid}` };
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
// 書けたかどうかを返す（容量超過などを黙って捨てない）
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const objOf = v => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const sessMap = () => objOf(lsGet(LS.sess));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// 日本語を意味のまとまりで折り返すための切れ目。辞書は使わず、文字の種類だけで決める（ブラウザごとの差を出さない）
const HIRA = "\\u3041-\\u3096", KANJI = "\\u4e00-\\u9fff々", KATA = "\\u30a1-\\u30faー", re = (s, f) => new RegExp(s, f);
const JA_STOP = re(`[、。，．]$`), JA_TAIL = re(`[${HIRA}）」』】]$`), JA_HEAD = re(`^[${KANJI}${KATA}A-Za-zＡ-Ｚａ-ｚ0-9０-９]`), JA_OPEN = /^[（「『【]/, JA_OPENED = /[（「『【\s]$/, JA_CLOSE = /^[、。，．）」』】ー\s]/;
const JA_STEM = re(`[${KANJI}][きしちみりいぎじびけせねめれえげべっ]$`), JA_PRE = re(`(^|[^${HIRA}]|[のにをはがでとやも])[おご]$`); // 受け｜止め を作らない、の｜ご家族 にする
const JA_IN = re(`([${HIRA}${KANJI}][ばをはが]|(?:とき|よう|こと|ため)に)(?=[${HIRA}]{2})(?![っゃゅょ])`, "g"), JA_MIX = re(`([${KATA}]{2})(?=[${KANJI}]{2})|([${KANJI}]{2})(?=[${KATA}]{2})`, "g");
let jaWords; // 漢字だけが長く続く複合語（11字以上）の中は、ブラウザの単語分けも使う。無ければ使わない
const JA_KK = re(`[${KANJI}]{2}$`), JA_KH = re(`^[${KANJI}]{2}`);
const longSplit = c => jaLen(c) < 11 ? [c] : wordSplit(c, (l, w, head) => JA_KK.test(head) && JA_KH.test(w));
export function phrases(text) {
  const out = [];
  let cur = "";
  for (const ch of String(text ?? "")) {
    if (cur && !JA_OPENED.test(cur) && !JA_CLOSE.test(ch) && (JA_STOP.test(cur) || JA_OPEN.test(ch) || (JA_TAIL.test(cur) && JA_HEAD.test(ch) && !JA_STEM.test(cur)))) {
      const cut = JA_PRE.test(cur) && !JA_OPEN.test(ch) ? cur.length - 1 : cur.length;
      if (cut) { out.push(cur.slice(0, cut)); cur = cur.slice(cut); }
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out.flatMap(c => c.length > 8 ? c.replace(JA_IN, "$1\0").replace(JA_MIX, "$&\0").split("\0") : [c]).flatMap(longSplit);
}
// ブラウザは閉じ括弧や％の後と、数の範囲の～では折ってしまうので、（ケアマネジャー）｜の のように助詞だけが次の行へ落ちないよう、そこだけ分けない
// HDS-R のような短い符号と、1：2 のような比も分けない
const NB = /[）」』】％℃][^\s、。，．（「『【）」』】&;]{1,4}(?=[、。，．]|$)|[\d０-９.．]+[％℃]?～[\d０-９.．]+[％℃]?|～[ぁ-ん]{1,3}|(?<![A-Za-z0-9])[A-Za-z0-9]{1,6}-[A-Za-z0-9]{1,4}(?![A-Za-z0-9])|[\d０-９]+(?:[：／－-][\d０-９]+)+/g;
const nb = p => esc(p).replace(NB, '<span class="nb">$&</span>'), jaLen = s => [...s].length;
// 記号の後の切れ目。ブラウザは記号の後ならどこでも折るので、記号の入ったまとまりは短くても .lw で包み、1行に入る時は丸ごと次の行へ送る
const JA_SYM = re(`(?:[・→]|(?<![\\d０-９])[：／－])(?=[^\\s、。，．）」』】])|-(?=[A-Za-z]{5}|[${KATA}]{3})`, "g");
// 1行に入らない長い英語（病名）は、語の成り立ちの切れ目で分ける
const EN_CUT = /[A-Za-z]{4}(?=(?:erol|itis|emia|osis|pathy|trophy|phrenia|cephalus|tension|struction|pression|benzene|roidism|cerebellar|vascular|dibular|temporal|neration|culosis)(?![a-z]))/g;
// 8字を超えるまとまりの中の、次に自然な切れ目。.lw で包み、まとまりが1行に入らない時だけ使う。上から順に、まだ8字を超える所だけを分ける
const JA_FINER = [
  `）(?=[${HIRA}]{3})|(?!^)(?=しなくても|かどうか|かもしれ|はっきり|ですね|かかわり)|か(?=しない)|べき(?=である)|[${KANJI}${KATA}\\d％](?=である|でしょう)|[${HIRA}](?=あります)|\\d[人名歳回個件度分](?=[${KANJI}])(?!.[以間目程未前後])|[${KANJI}]{3}(?=\\d+[人名歳回個件])|\\d(?=[${KATA}]{4})|(?:以[上下]|未満|程度)(?=[でお置に])`,
  `[るたいなのうくすつむ](?=ため|もの|こと|ところ|とき|おそれ|うえで|まま|きっかけ|しぐさ|ふらつき|めまい|ほう|つらさ|くつろぎ)|[るたいなうくすつむ](?=よう[にでなとだ])`,
  `[${KATA}${KANJI}」』）][をがは](?=[${HIRA}]{2})|[${KATA}${KANJI}${HIRA}」』）]に(?=な[っらりるくい]|い[るたてら]|す[るぐ]|まとめ|つなが|わかる|だる|つけ|うが)|[${KATA}${KANJI}]で(?=でき|すく|のんびり|いっぱい)|[${HIRA}][をがは](?=[${HIRA}]{3})|も(?=わから|うれしい|すっきり|いなく|でき)|とても|と(?=つぶや|いわれ|とらえ|おびえ|かかわ|いい|いけ)|じっと|ら(?=どう|だめ)|以上(?=\\d)|く(?=でき|なる|なっ|なか|いか|とれ)|か(?=わから)`,
  `[てで](?=しま[いうっ]|もら[いうえっ]|くださ|おく|おい|あげ|くれ|み[てたま]|ほしい|よい|よか|い[るた][のかな]|いきま|いい|いな|いませ|いまし|きた|とらえ)|[うた](?=ので[、，])|の(?=です|でしょう)|(?:[${KANJI}つ]|こと)(?=として|とされ)|[うる]と(?=して)|し(?=思)|から(?=す)|[${KATA}]{4}(?=など|によ[るっ]|におい|におけ|として|である|では|には)|(?![おご])[${HIRA}](?=[${KANJI}${KATA}]{2})`,
  `[${KATA}]{2}(?=ヘル[パプ]|ホーム(?!クラ)|サービス|ステイ|ペーパー|リズム|シンドローム|タイプ|ケア|インクル|アップ|スタンド|ストア|ドア|コーチ|ベンゼン|ベルガー|[${KANJI}]{2}|[車説後前間])`,
].map(s => re(s, "g")), JA_K = re(`^[${KATA}]+$`), JA_TOP = re(`^[${KANJI}${KATA}]{2}`), JA_END = re(`[${KANJI}${KATA}]{2}$`);
const JA_PART = /^(?:て|で|に|と|が|は|も|の|や|から|ので|たら|ても|でも)$/, JA_LAST = re(`^(?!す[ねよ]|しょ|[はもがをのにとでかねよれらりるっん]|あ[るっり]|から|ので|です)[${HIRA}${KANJI}]`);
const JA_SHON = re(`^[「（]?[${KATA}]{5,}ー(?=ション)`); // コミュニケー｜ション。特大の字で×の列を出した時だけ使う
const cutLong = (a, f) => a.flatMap(c => jaLen(c) > 8 ? f(c) : [c]);
function finer(p) {
  let a = p.replace(JA_SYM, "$&\0").split("\0");
  for (const r of JA_FINER) a = cutLong(a, c => c.replace(r, "$&\0").split("\0"));
  // それでも長い所は単語分けを使う。漢字やカタカナの語の間、次に助詞の後
  a = cutLong(a, c => wordSplit(c, (l, w, head) => JA_END.test(head) && JA_TOP.test(w) && (!JA_K.test(l) || !JA_K.test(w) || (l.length > 1 && w.length > 2 && l.length + w.length > 6))));
  a = cutLong(a, c => wordSplit(c, (l, w, head, rest) => head.length > 2 && rest > 2 && JA_PART.test(l) && JA_LAST.test(w)));
  a = cutLong(a, c => c.replace(JA_SHON, "$&\0").replace(EN_CUT, "$&\0").split("\0"));
  return a.reduce((o, c) => (o.length && /^[ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]/.test(c) ? (o[o.length - 1] += c) : o.push(c), o), []); // つなが｜って のように、小さい字を行の頭に置かない
}
function wordSplit(c, at) {
  jaWords ??= globalThis.Intl?.Segmenter ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
  const out = [""];
  let prev = "";
  for (const { segment: w, index } of jaWords ? jaWords.segment(c) : [{ segment: c }]) {
    if (prev && at(prev, w, out[out.length - 1], c.length - index)) out.push(w); else out[out.length - 1] += w;
    prev = w;
  }
  return out;
}
const chunk = w => jaLen(w) > 8 || w.search(JA_SYM) >= 0 ? `<span class="lw">${finer(w).map(nb).join("<wbr>")}</span>` : nb(w);
const wbr = t => phrases(t).map(p => p.split(/(\s+)/).map(w => /\S/.test(w) ? chunk(w) : w).join("")).join("<wbr>");
export const ja = t => `<span class="ja">${wbr(t)}</span>`; // 包む要素が別にある所は、それに .ja を付けて wbr だけを使う
const pct = r => r == null ? "—" : Math.round(r * 100) + "%";
const tone = r => r == null ? "none" : r >= 0.6 ? "good" : r >= 0.4 ? "warn" : "bad";

const S = {
  tab: "home", solveView: "past", past: null, qById: {}, caseById: {}, ox: {}, oxById: {}, notes: {}, exp: {},
  themes: {}, themeById: {}, tags: {}, themeQs: {}, oxRef: {}, noteRef: {}, gRef: {}, gloss: [], gById: {}, glossView: "card", glossSort: "kana", openG: null,
  counts: {}, latest: null, tt: null, oxDone: {}, notesDone: {},
  prog: emptyProgress(), mine: emptyProgress(), loc: emptyLoc(null), srcs: {}, mode: "pending", uid: null, key: PRE_KEY, dev: null, localOk: true, preHeld: false, genSeen: null, sessOk: true, draft: null, loaded: {}, stack: [], order: "seq", pastView: "exam", openExam: null, openSubj: null, openMock: null, themeSubj: "",
  oxSubj: null, noteSubj: null, noteCard: null, hide: true, shown: {}, whyOpen: {}, confirmReset: false, peek: null,
  exportText: "", msg: "", sync: "local", query: "", dailyOpen: false, ai: null, fresh: null,
  examEditOpen: false, noteReturn: null, elimCol: false, oxState: "smart", oxN: 20, oxLast: null, wrongT: "all",
};

const BASE = globalThis.location?.hash === "#fixture" ? "fixture/" : "data/"; // #fixture は確かめ用の仮データ（公開では使わない）

// 返らない・通信できない・サーバーの一時的な失敗（5xx）の時は undefined（あとでやり直す）。無い・壊れている時は null。
export async function getJSON(url, ms = 20000) {
  let r;
  try { r = await withTimeout(fetch(url), ms); } catch { return undefined; }
  if (!r.ok) return r.status >= 500 ? undefined : null;
  try { return await withTimeout(r.json(), ms); } catch (e) { return e?.message === "timeout" ? undefined : null; }
}

function loadExp(subj) {
  if (!(subj in S.exp)) {
    S.exp[subj] = undefined;
    getJSON(`${BASE}exp/${subj}.json`).then(d => { if (d === undefined) Load.expFailed.add(subj); S.exp[subj] = d && typeof d === "object" ? d : {}; render(); recheckVerdict(subj); }); // 返らなかった時は「読み込めませんでした」と再試行ボタンを出し、online の時にもやり直す（404 は解説なし＝「準備中」）
  }
  return S.exp[subj];
}

const now = () => Date.now();

// ---------- 操作できるタブ（boot で作る。DOM の無いテストでは、いつも操作できる） ----------
let Active = { state: "active", ready: Promise.resolve(), take() {} };
const RO = () => Active.state !== "active";
const RO_MSG = "このタブは見るだけです。上の「このタブで使う」を押すと、このタブで答えられます";
// 前のタブ: 協調して手放す時（save）だけ、まだ操作できる間にメモの下書きと途中答案を保存する。
// 強制で奪われた時は何も保存しない（新しいタブの答えを古い答えに戻さない）。下書きも捨てる。
function handOff(save) {
  S.bkParse = null; S.bkText = ""; S.bkMsg = ""; S.bkRead = null; S.navOpen = false;
  if (save) { commitDraft(); if (S.stack.length) saveSess(); } else { clearTimeout(memoTimer); S.draft = null; }
  S.stack = []; S.peek = null; S.confirmReset = false; S.ai?.ctl?.abort(); S.ai = null;
  sessCache.clear(); // 別のタブが答えを足すので、手元の控えを「進む」で戻して古い答えで上書きしない
  histNav("replace"); // 非同期の道は履歴を動かさず、今の段を書き直すだけ
  S.msg = "別のタブで使い始めたので、このタブは見るだけにしました";
}

// 画面の記録 = 自分の分＋ほかの端末の分（いちばん新しい世代の物だけ）
function recompute() { S.prog = combineSources([S.mine, ...Object.values(S.srcs)]); }
// 端末に保存してある自分の記録を読み直す（鍵の無いブラウザーで別のタブが書いた分も入る。前の保存に失敗していた手元の分も残す）
function reloadLoc() {
  S.loc = pickLoc(lsGet(S.key), { ...S.loc, dev: S.dev });
  S.mine = mineOf(S.loc);
}
const loadSrcs = uid => Object.fromEntries(Object.entries(objOf(lsGet(LS.srcs(uid)))).map(([k, v]) => [k, cleanProgress(v)]).filter(([k, v]) => v && k.startsWith("dev_"))); // 前の版の写しにある progress は使わない
// 世代が進んだら（どの流れで気づいても1回だけ）、古い世代の下書き・答案と書き出し欄を捨てる
function noticeGen(msg) {
  if (genCmp(S.mine, S.genSeen) <= 0) return false;
  S.genSeen = genOf(S.mine); dropAfterReset(msg); return true;
}
// 見るだけのタブは書かない（S.localOk も変えない）
function saveLocal() {
  if (RO()) return S.localOk;
  S.localOk = lsSet(S.key, S.loc);
  if (S.localOk && S.preHeld) S.preHeld = !lsSet(PRE_KEY, null); // 本人確認の間の分は、その人の記録に保存できてから消す
  return S.localOk;
}
const MSG_RESET = "ほかの端末で記録が消されたので、この端末の記録と途中の答えも消しました";
// 自分の記録を変える時は必ずここを通す。読み直す・変える・書くを、await を挟まずに1つの流れでやる（古い値を書き戻さない）。
// g: その操作を始めた時の世代（答案・メモ）。書く先の世代とちがえば書かない（消された後の古い答え・メモを新しい世代に入れない）。
// fn(変更, 自分の記録) の中では S.prog（読み直した後の画面の記録）を見てよい。書いたら true。
function edit(fn, g) {
  if (RO()) { toast(RO_MSG); return false; }
  reloadLoc(); S.loc = alignLoc(S.loc, Object.values(S.srcs)); S.mine = mineOf(S.loc); recompute();
  const dropped = noticeGen(MSG_RESET);
  if (g && g !== genStr(S.prog)) { if (!dropped && S.mode !== "pending") dropAfterReset(MSG_RESET); return false; } // 本人確認中は一時の記録の世代なので、ちがっても消さない
  S.loc = addOp(S.loc, fn, now()); S.mine = mineOf(S.loc); recompute(); saveLocal(); Sync.queue();
  return true;
}
// 途中答案（いちばん上の束）を答案IDごとに保存する。見るだけのタブは書かない。
function saveSess(v = S.stack[0]) {
  if (RO() || !v) return;
  const ok = lsSet(LS.sess, sessPut(sessMap(), v, now()));
  if (!ok && S.sessOk) toast("途中の答えをこの端末に保存できませんでした（容量がいっぱいなど）。閉じると消えるおそれがあります");
  S.sessOk = ok;
}
const dropSess = sid => { if (!RO()) lsSet(LS.sess, sessDrop(sessMap(), sid)); };
function saveUi() { lsSet(LS.ui, { order: S.order, pastView: S.pastView, hide: S.hide, solveView: S.solveView }); }
// 記録が消された時（この端末でも、ほかの端末でも）: 書き出し欄と、古い世代の下書き・途中答案を捨てる（新しい世代の物は残す）
function dropAfterReset(msg) {
  const g = genStr(S.prog);
  clearTimeout(memoTimer); if (S.draft?.g !== g) S.draft = null; S.exportText = ""; S.confirmReset = false;
  S.ai?.ctl?.abort(); S.ai = null; S.peek = null;
  if (S.stack.length && S.stack[0].g !== g) S.stack = [];
  if (!RO()) lsSet(LS.sess, sessAfterReset(sessMap(), g, S.mode === "pending"));
  sessCache.clear(); cacheStack(); // 残した束だけ控え直す
  histNav("replace");
  S.msg = msg; render();
}
// 世代を上げて引き継いだ時（初めての端末・消した世代の確定）: 束・下書き・保存した答案の世代も上げる
function retag(from, to) {
  for (const s of S.stack) if (s.g === from) s.g = to;
  if (S.draft?.g === from) S.draft.g = to;
  if (!RO()) lsSet(LS.sess, sessRetag(sessMap(), from, to));
  S.genSeen = genOf(S.mine);
}

// ---------- 記録をアカウントにも保存（db があれば） ----------
// 端末ごとの文書 data/users/<id>/dev_<端末ID> にだけ書き、ほかの端末の文書は読むだけ。
const newDeviceId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join("");
const Sync = {
  core: null, dbWait: null, timer: 0, inited: false,
  // 起動時: 操作できるタブかが決まってから。本人確認（user.id、最長10秒）と db の読み込みを分ける。
  // ID が分かればその人の端末記録に保存する（db が無くても）。見るだけのタブは読むだけ（端末IDを作らない・書かない）。
  async init() {
    await Active.ready;
    S.key = PRE_KEY; reloadLoc(); // 前に開いた時、確かめ終わる前に閉じた分も
    let uid = null;
    try {
      const c = window.claude;
      if (c?.use) uid = await withTimeout((async () => { const u = await c.use("user"); const id = u ? await u.id() : null; return typeof id === "string" && id ? id : null; })(), 10000);
    } catch { uid = null; } // ID が本当に分からない時だけ :local
    reloadLoc(); // 確かめている間に解いた分
    const pre = S.loc;
    S.mode = uid ? "user" : "local"; S.uid = uid; S.key = MINE_KEY(uid);
    if (uid) S.srcs = loadSrcs(uid);
    this.inited = true;
    if (!RO()) return this.activate(pre);
    S.loc = cleanLoc(lsGet(S.key)) || emptyLoc(null); S.dev = S.loc.dev; S.mine = mineOf(S.loc); S.genSeen = genOf(S.mine);
    recompute(); applyFont(); render();
  },
  // 操作できるタブになった時（起動時・「このタブで使う」）: 手元の値を信用せず、端末に保存してある値から開き直す
  activate(pre = cleanLoc(lsGet(PRE_KEY))) {
    if (!this.inited || RO()) return;
    if (S.uid) S.srcs = loadSrcs(S.uid);
    const o = openMine(lsGet, S.uid, newDeviceId), srcs = Object.values(S.srcs);
    const loc = alignLoc(adoptPre(o.loc, pre, now(), srcs), srcs); // 一時の分は操作IDで1回だけ足す（一時のキーは、その人の記録に保存できたら消す）
    S.dev = o.dev; S.loc = loc; S.mine = mineOf(loc); S.preHeld = true; S.genSeen = genOf(S.mine);
    const old = cleanSess(lsGet(LS.sessOld));
    if (old && !old.done) saveSess(old);
    lsSet(LS.sessOld, null);
    recompute(); saveLocal(); applyFont();
    if (S.draft) S.draft.g = genStr(S.prog);
    render();
    if (S.uid) this.flush();
  },
  // db はあとからでも開く（オフラインで開いた時は、次の保存・online・画面が見えた時にやり直す）
  async open() {
    if (this.core || !S.uid || !window.claude?.use) return this.core;
    this.dbWait ||= withTimeout(Promise.resolve(window.claude.use("db")), 10000).then(db => {
      if (db && !this.core) this.core = createSync({ db, uid: S.uid, getDev: () => S.dev, readLoc: () => { reloadLoc(); return S.loc; }, canWrite: () => !RO(),
        onSlow: () => { S.sync = "slow"; softRender(); }, onDone: (r, err) => this.done(r, err) });
    }, () => {}).finally(() => { this.dbWait = null; });
    await this.dbWait;
    return this.core;
  },
  done(r, err) {
    if (RO()) return; // 手放した後に返った分は、新しく操作するタブが読み直す
    if (err) { const was = S.sync; S.sync = err.message === "timeout" ? "slow" : "error"; if (was !== S.sync) softRender(); return; }
    const viewBefore = stable(S.prog), syncBefore = S.sync;
    reloadLoc();
    S.loc = applyRound(S.loc, r); S.mine = mineOf(S.loc); saveLocal();
    S.srcs = r.srcs;
    lsSet(LS.srcs(S.uid), S.srcs);
    recompute(); applyFont();
    S.sync = r.full ? "full" : "cloud";
    // 新しい世代へ引き継いだだけ（初めての端末・消した世代の確定）なら、答案・下書きの世代も上げる。消されていたら、古い物を捨てる
    if (r.relabel && !r.reset && sameGenStr(S.mine, r.relabel)) retag(genStr(r.from), genStr(r.relabel));
    if (noticeGen(MSG_RESET)) return;
    notePred(); // 合わせた後の記録で、今日の予測点を決め直す
    if (stable(S.prog) !== viewBefore || S.sync !== syncBefore) softRender();
  },
  queue() { if (!S.uid || RO()) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 4000); },
  async flush() {
    clearTimeout(this.timer);
    if (!S.uid || RO()) return;
    const core = await this.open();
    if (RO()) return; // db を待つ間に手放した
    if (!core) { this.done(null, new Error("db")); return; }
    return core.flush();
  },
};
const sameGenStr = (a, b) => genStr(a) === genStr(b);

// ---------- AI先生（sample があるときだけ） ----------
const AI = {
  fn: null, state: "", off: false,
  ensure() { // 押す前に、使えるかだけ確かめる（sample 自体は押した時だけ呼ぶ）
    if (this.state) return;
    this.state = "wait";
    const u = globalThis.window?.claude?.use;
    if (!u) { this.state = "none"; return; }
    try { // 取得の時に例外が出ても、解説の画面を止めない
      Promise.resolve(window.claude.use("sample")).then(f => { this.fn = f || null; this.state = "ok"; if (f) render(); }, () => { this.state = "none"; });
    } catch { this.state = "none"; }
  },
};

// ---------- 出題の束 ----------
const myParts = () => S.prog.settings.parts?.length ? S.prog.settings.parts : ["A", "B", "C"];
const inParts = id => { const s = SUBJ[subjOf(id)]; return !!s && myParts().includes(s.part); };
function allPastIds() { return S.past ? S.past.questions.map(q => q.id) : []; }
function allOxIds() { return Object.values(S.ox).flat().map(o => o.id); }
function allGIds() { return S.gloss.map(g => g.id); }
const myIds = () => [...allPastIds(), ...allOxIds(), ...allGIds()].filter(inParts);
const subjOf = id => id.startsWith("ox-") || id.startsWith("g-") ? id.split("-")[1] : S.qById[id]?.subj;
const byType = t => ({ ox: S.oxById, g: S.gById, q: S.qById })[t];
// 正誤: 一問一答は○×、用語カードは「覚えた」= true
const itemOk = (it, a) => it.t === "ox" ? a === S.oxById[it.id]?.a : it.t === "g" ? a === true : isCorrect(S.qById[it.id], a);

function startSession(title, items, opts = {}) {
  if (RO()) { toast(RO_MSG); return; }
  if (opts.nested && S.stack.length >= MAX_STACK) { toast("これ以上は開けません。前の問題に戻ってください"); return; } // 履歴に残せる段数と合わせる
  items = items.filter(it => byType(it.t)[it.id]);
  if (!items.length) { toast("この条件の問題はありません"); return; }
  const sess = { title, items, i: 0, ans: {}, mode: opts.mode || "practice", start: now(), pass: opts.pass ?? null, done: false,
    limit: opts.limit || 0, need: opts.need ?? 11, line: opts.line ?? null, mini: !!opts.mini, partsOf: opts.partsOf || null, exam: opts.exam ?? null, basePass: opts.basePass ?? null };
  sess.sid = `${S.dev || "p"}-${sess.start}`; // 答案ID（端末ID＋時刻）。途中答案はこのIDごとに保存し、同じ模試を2回数えない
  if (S.mode !== "pending") sess.g = genStr(S.prog); // 記録を消した後は、この束を再開しない
  const depth = S.stack.length + (S.peek ? 1 : 0); // 重なりの段が増える時だけ履歴を積む（覗き見から関連問題へ、結果からの解き直しは同じ段）
  if (opts.nested) S.stack.push(sess); else S.stack = [sess];
  S.ai?.ctl?.abort(); S.ai = null; S.peek = null;
  histNav(S.stack.length > depth ? "push" : "replace");
  saveSess(); render(); scrollSolveTop();
}
// 一問一答。subj が無ければ、受けるパートの全科目から
const oxPool = subj => subj ? S.ox[subj] || [] : SUBJECTS.filter(s => myParts().includes(s.part)).flatMap(s => S.ox[s.id] || []);
function oxStats(list) {
  let done = 0, ok = 0, mastered = 0, wrong = 0;
  for (const o of list) { const e = S.prog.q[o.id]; if (!(e?.n > 0)) continue; done++; if (lastOk(e)) { ok++; if (!e.u) mastered++; } if (isWrong(e)) wrong++; }
  return { total: list.length, done, mastered, wrong, rate: done ? ok / done : null };
}
// n が 0 の時は全問。skip は今終わった束の問題（ほかに残りがある間は続けて出さない）
function startOx({ subj = "", state = "smart", n = 10, skip = [] }) {
  const all = oxFilter(S.prog, oxPool(subj), state), left = all.filter(id => !skip.includes(id)), ids = left.length ? left : all, k = n || ids.length;
  S.oxLast = { subj, state, n };
  startSession(`一問一答 ${subj ? SUBJ[subj].name : "全科目"}`, asItems(state === "smart" ? pick(S.prog, ids, ids, k, now()) : shuffle(ids).slice(0, k)));
}
const asItems = ids => ids.map(id => ({ t: id.startsWith("ox-") ? "ox" : id.startsWith("g-") ? "g" : "q", id }));

function quick(n) {
  const all = myIds(), past = allPastIds().filter(inParts);
  const ids = pick(S.prog, all, past, n, now());
  startSession(`まぜて出題 ${n}問`, asItems(ids));
}

// ---------- 小さな通知 ----------
let toastTimer = 0;
function toast(t, ms = 2600) {
  const el = document.getElementById("toast");
  el.textContent = t; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { document.getElementById("toast").hidden = true; }

function applyFont() { document.documentElement.dataset.font = S.prog.settings.font ?? 1; }
// 画面の明るさは端末ごと。auto は端末（と claude.ai）の設定に任せ、light・dark はこちらで data-theme を付ける
const LOOKS = [["auto", "自動"], ["light", "明るい"], ["dark", "暗い"]];
let look = "auto", hostTheme = null;
export const cleanLook = v => LOOKS.some(([k]) => k === v) ? v : "auto";
export const lookTheme = (pick, host) => pick === "auto" ? host : pick;
const lookWant = () => lookTheme(look, hostTheme);
function applyLook() {
  const r = document.documentElement, want = lookWant();
  if (r.getAttribute("data-theme") !== want) want ? r.setAttribute("data-theme", want) : r.removeAttribute("data-theme");
}
function initLook() {
  const r = document.documentElement, saved = lsGet(LS.look);
  look = cleanLook(saved);
  hostTheme = "__hostTheme" in window ? window.__hostTheme : r.getAttribute("data-theme");
  // claude.ai が後から付け直した時は、その値を覚えておき、選んだ明るさに戻す
  new MutationObserver(() => { const v = r.getAttribute("data-theme"); if (v !== lookWant()) { hostTheme = v; applyLook(); } }).observe(r, { attributes: true, attributeFilter: ["data-theme"] });
  applyLook();
}

// ===================== 描画 =====================
const TABS = [["home", "ホーム"], ["solve", "解く"], ["notes", "まとめ表"], ["stats", "分析"], ["search", "検索"]];
const ICON = {
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  solve: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 12 2 2 4-4"/>',
  notes: '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M10 10v9"/>',
  stats: '<path d="M6 20v-7M10 20V6M14 20v-9M18 20v-4"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
};
const ICO = {
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  wrong: '<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>',
  star: '<path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>',
  done: '<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.3 2.6 2.6 4.9-5.4"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13"/>',
  cards: '<rect x="4" y="7" width="12" height="13" rx="2"/><path d="M8 4h10a2 2 0 0 1 2 2v11"/>',
  again: '<path d="M4.5 12a7.5 7.5 0 1 1 2.4 5.5M4.5 18v-4h4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  x: '<path d="M7 7l10 10M17 7 7 17"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
};
const svg = (d, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const CHEV = svg('<path d="m10 6 6 6-6 6"/>', "ico chev");
const kbd = k => `<span class="kbd" aria-hidden="true">${k}</span>`; // キーの記号は幅の広い画面だけに出す（index.html の .kbd）

// 同期の後の描き直し: 文字を入力している途中なら、入力欄を離れた時まで待つ（変換中の文字を守る）
let renderLater = false;
function softRender() {
  if (document.activeElement?.matches?.("textarea,input")) { renderLater = true; return; }
  render();
}
let lastTabs = "";
// 画面に入る動き。クラスを付け直して、動きを最初から流す
function enter(el, cls) {
  if (!el) return;
  el.classList.remove("pg-f", "pg-b", "pg-t", "pg-up");
  void el.offsetWidth;
  el.classList.add(cls);
  clearTimeout(el._pg); el._pg = setTimeout(() => el.classList.remove(cls), 700); // 描き直しで入場の動きがもう一度出ないように
}
function render() {
  renderLater = false;
  // 無い表への直リンク: 科目の読み込みが済んでも見つからなければ一覧にする（＜ が1回空振りしないように）
  if (S.tab === "notes" && S.noteCard && S.notesDone[S.noteSubj] && !S.notes[S.noteSubj]?.cards.some(c => c.id === S.noteCard)) { S.noteCard = null; histNav("replace"); }
  const main = document.getElementById("main");
  main.classList.toggle("home-view", S.tab === "home"); // ホームだけの見た目
  if (S.tab === "search" && document.getElementById("q")) updateSearch(); // 入力欄は作り直さない（変換中の文字を守る）
  else main.innerHTML = roBanner() + ({ home: viewHome, solve: viewSolveTab, notes: viewNotes, stats: viewStats, search: viewSearch })[S.tab]();
  const tabsHtml = TABS.map(([id, label]) =>
    `<button class="tab" data-act="tab" data-v="${id}" ${S.tab === id ? 'aria-current="page"' : ""}>${svg(ICON[id])}<span>${label}</span></button>`).join("");
  if (tabsHtml !== lastTabs) { document.getElementById("tabs").innerHTML = lastTabs = tabsHtml; } // 同じなら作り直さない（選んだ印の動きを毎回出さない）
  const solve = document.getElementById("solve");
  const sess = S.stack[S.stack.length - 1], wasHidden = solve.hidden;
  solve.hidden = !sess && !S.peek;
  if (wasHidden && !solve.hidden) enter(solve, "pg-up");
  document.body.classList.toggle("solving", !solve.hidden);
  // 書いている途中のメモ: 描き直しでは保存しない（下書きを出し、フォーカスとカーソルだけ戻す）
  const memo = document.getElementById("memo"), typing = memo && document.activeElement === memo, caret = typing ? memo.selectionStart : 0;
  if (S.peek) solve.innerHTML = viewPeek();
  else if (sess) solve.innerHTML = viewSession(sess);
  else solve.innerHTML = ""; // 隠れた画面に古い入力欄を残さない
  if (typing) { const m = document.getElementById("memo"); if (m) { m.focus({ preventScroll: true }); m.setSelectionRange(caret, caret); } }
  S.fresh = null;
  if (S.msg) { toast(S.msg); S.msg = ""; }
}

// 見るだけのタブの知らせ（どの画面でもいちばん上）
// 鍵を最初から取れなかった時（failed）は、その理由と「もう一度試す」
const roBanner = () => !RO() || Active.state === "wait" ? "" : `<section class="card ro-card"><p class="warnbox">${svg('<path d="M12 4 2 20h20z"/><path d="M12 10v4M12 17v.5"/>')}<span>${Active.failed
    ? `このブラウザーが、このタブで記録を書くことを許しませんでした（${esc(Active.failed)}）。このタブは見るだけです（まとめ表・用語・検索は使えます）。`
    : "別のタブで開いています。このタブは見るだけです（答える・☆の印・メモ・記録を消す・模試は使えません。まとめ表・用語・検索は使えます）。"}</span></p>
  <button class="btn primary" data-act="takeTab" ${Active.taking ? "disabled" : ""}>${Active.taking ? "切りかえています…" : Active.failed ? "もう一度試す" : "このタブで使う"}</button></section>`;

function bar(rate, cls = "") {
  return `<span class="bar ${cls || tone(rate)}" role="img" aria-label="正答率 ${pct(rate)}"><span style="width:${rate == null ? 0 : Math.round(rate * 100)}%"></span></span>`;
}

// 半円のメーター。0〜total、合格ラインに目盛り。
function gauge(pr, opts = {}) {
  const { score, total, pass } = pr, ready = (opts.ready ?? pr.ready) && total > 0; // 本番の出題数が分からなければ出さない（NaN にしない）
  const v = ready ? Math.max(0, Math.min(1, score / total)) : 0, l = pass == null ? null : pass / total;
  const ang = t => Math.PI * (1 - t), R = 80, cx = 100, cy = 96;
  const pt = (t, r) => [cx + r * Math.cos(ang(t)), cy - r * Math.sin(ang(t))].map(n => n.toFixed(1));
  const arc = "M20 96 A80 80 0 0 1 180 96";
  const cls = !ready ? "none" : pass == null ? "good" : score >= pass ? "good" : score >= pass * 0.9 ? "warn" : "bad";
  const [x1, y1] = l == null ? [0, 0] : pt(l, 68), [x2, y2] = l == null ? [0, 0] : pt(l, 94), [tx, ty] = l == null ? [0, 0] : pt(l, 106);
  return `<svg class="gauge" viewBox="0 0 200 116" role="img" aria-label="${ready ? `予測 ${score}点、合格ライン ${pass ?? "—"}点` : "予測はまだ出ていません"}">
    <path d="${arc}" class="g-track" pathLength="100"/>
    ${ready ? `<path d="${arc}" class="g-val ${cls}" pathLength="100" stroke-dasharray="${(v * 100).toFixed(1)} 100"/>` : ""}
    ${l != null ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="g-pass"/><text x="${tx}" y="${ty}" class="g-passt" text-anchor="middle">${pass}</text>` : ""}
    <text x="100" y="86" class="g-num" text-anchor="middle">${ready ? score : "?"}</text>
    <text x="100" y="108" class="g-sub" text-anchor="middle">/ ${total}点</text>
  </svg>`;
}

const pred = () => S.past ? predict(S.prog, S.past.questions, S.counts, S.latest?.pass ?? null, S.latest?.exam ?? 38) : null;
// 予測のパート欄の点と基準。出題数が分からない時（ch）は「0/0点・基準12点〜」を出さない
const partNum = (x, ready, ch) => ch ? `<b class="num">—</b><span class="pp-line">本番の出題数が分からない</span>`
  : `<b class="num">${ready && x.done ? x.score : "—"}<small>/${x.total}</small></b><span class="pp-line">基準 ${x.line == null ? "—" : `${Math.ceil(x.line)}点〜`}</span>`;
const mark = (v, yes, no) => v == null ? "—" : v ? `<span class="ok-t">${yes}</span>` : `<span class="ng-t">${no}</span>`;

// ホームの「試験まで」の下に出す、日替わりの一言（押しつけない言い方で）
const CHEER = ["今日は1問だけでも大丈夫です", "すきま時間に5問ずつ進めましょう", "迷った問題は解説を読むと覚えやすくなります",
  "休んだ日のあとは今日の分から再開できます", "解説を読むだけの日があっても大丈夫です", "昨日より1つ分かれば十分です", "自分のペースで続けましょう"];

// 過去問を読み込み中の表示。通信で取れなかった時は、その場でやり直せるボタンを出す
const loadingPast = () => Load.failed.has("past")
  ? `<p class="empty">過去問を読み込めませんでした。電波の良い所で、もう一度読み込んでください。</p><button class="btn" data-act="retryLoad">もう一度読み込む</button>`
  : `<p class="empty">過去問を読み込み中…</p>`;

// ---------- 続きから（ホームと解くタブ） ----------
// ホームでは画面の主役の面（.lead）にする。最新の1件を大きく出し、ほかの途中の問題は折りたたみから選べる。本人確認中は出すが押せない
function openSess() {
  if (S.stack.length || RO()) return null;
  const map = sessMap(), can = x => !x.done && canResume(x) && sessGenOk(x), top = sessLatest(map, can);
  return top ? { top, more: Object.values(map).map(cleanSess).filter(s => s && s.sid !== top.sid && can(s)).sort((a, b) => (b.at || 0) - (a.at || 0)) } : null;
}
function viewResume(home) {
  const r = openSess();
  if (!r) return "";
  const s = r.top, wait = S.mode === "pending", rest = s.mode === "exam" && s.limit ? s.limit - (now() - s.start) : null;
  return `<section class="resume-box"><button class="resume ${home ? "lead" : ""}" data-act="resume" ${wait ? "disabled" : ""}>
      <span class="resume-t">${home ? "" : "<small>続きから</small>"}<b>${ja(s.title)}</b><small class="num">${wait ? "記録を読み込んでいます" : `${home ? "続きから　" : ""}${s.i + 1} / ${s.items.length}問${rest == null ? "" : rest > 0 ? `・残り ${Math.ceil(rest / 60e3)}分` : "・時間切れ"}`}</small></span>
      <span class="btn primary">再開する</span></button>
    ${r.more.length ? `<details class="note-fold" data-fold="sess" ${S.foldOpen?.sess ? "open" : ""}><summary>ほかの途中の問題 ${r.more.length}件</summary><div class="list">${r.more.map(x => `<button class="row" data-act="resume" data-v="${esc(x.sid)}" ${wait ? "disabled" : ""}><span class="row-main"><b>${esc(x.title)}</b><small class="num">${x.i + 1} / ${x.items.length}問</small></span>${CHEV}</button>`).join("")}</div></details>` : ""}</section>`;
}

// ---------- ほかの始め方（すきま・おすすめ・じっくり） ----------
function viewHub(due, soon) {
  const hub = S.v2ui?.hub || "smart", dis = S.past ? "" : "disabled";
  const read = S.prog.read || {}, list = orderedNoteCards(S.notes, myParts()), unread = list.filter(x => read[x.card.id]?.r !== 1).length;
  const tabs = [["quick", "すきま", "1分"], ["smart", "おすすめ", "3〜5分"], ["deep", "じっくり", "15分〜"]];
  const body = hub === "quick" ? `
    <p class="fine">事例文のない短い問題だけを出します。</p>
    <div class="quick quick-v2">
      <button class="qbtn" data-act="quickShort" data-n="5" ${dis}><b>短文</b><span>過去問 5問</span></button>
      <button class="qbtn" data-act="quickOx" data-n="5" ${allOxIds().length ? "" : "disabled"}><b>○×</b><span>一問一答 5問</span></button>
      <button class="qbtn" data-act="gStart" data-n="5" ${S.gloss.length ? "" : "disabled"}><b>用語</b><span>カード 5枚</span></button>
    </div>
    <p class="label">まぜて出題</p>
    <div class="quick">${[5, 10, 20].map(n => `<button class="qbtn slim" data-act="quick" data-v="${n}" ${dis}><b class="num">${n}問</b></button>`).join("")}</div>
    <button class="btn" data-act="nextUnreadNote" ${list.length && unread ? "" : "disabled"}>まとめ表を1枚読む<small class="btn-sub">まだ読んでいない表 ${unread}枚</small></button>`
  : hub === "deep" ? `
    <p class="fine">時間を計る模試と、まとめ表の通読を始めます。</p>
    <div class="hub-grid">
      <button class="tile" data-act="goMock" ${dis}><b>模試・ミニ模試</b><small>本番と同じ時間で採点</small></button>
      <button class="tile" data-act="zeroGuard" ${dis}><b>0点の科目群をなくす</b><small>得点の少ない科目群から10問</small></button>
      <button class="tile" data-act="nextUnreadNote" ${list.length && unread ? "" : "disabled"}><b>まとめ表の通読</b><small>読んだ ${list.length - unread} / ${list.length}枚</small></button>
      <button class="tile" data-act="goWrong"><b>間違いノート</b><small>間違えた問題と自信のない問題</small></button>
      <button class="tile" data-act="goCustom" ${dis}><b>絞り込み</b><small>回と科目と状態で選ぶ</small></button>
      <button class="tile" data-act="goMyNotes"><b>マイノート</b><small>書いたメモ ${memoList(S.prog.memos).length}件</small></button>
    </div>`
  : `
    <p class="fine">点が取れていない科目群と、復習の時期が来た問題から選びます。</p>
    <button class="btn" data-act="smartStart" data-n="10" ${dis}>おすすめの10問を始める</button>`;
  return `<section class="card style-hub" aria-label="ほかの始め方">
    <h2 class="card-h">ほかの始め方</h2>
    <div class="seg hub-seg" role="tablist">${tabs.map(([v, n, m]) => `<button role="tab" aria-selected="${hub === v}" class="${hub === v ? "on" : ""}" data-act="hubMode" data-v="${v}">${n}<small>${m}</small></button>`).join("")}</div>
    ${body}
    <div class="lrows">
      ${S.gloss.length ? `<button class="lrow" data-act="gStart" data-n="10">${svg(ICO.cards)}<span class="lrow-t">用語カード</span><b class="num">10枚</b>${CHEV}</button>` : ""}
      <button class="lrow" data-act="review" ${due ? "" : "disabled"}>${svg(ICO.again)}<span class="lrow-t">復習の時期が来た問題${due ? "" : `<small>${soon ? `${soon}分後から出ます` : "いまはありません"}</small>`}</span>${due ? `<b class="num">${due}問</b>${CHEV}` : ""}</button>
      <button class="lrow" data-act="goReview">${svg(ICON.solve)}<span class="lrow-t">復習の一覧</span>${CHEV}</button>
    </div>
  </section>`;
}

function viewWeaknessItems(items, from) {
  if (!items.length) return `<p class="empty">教材を読み込んでいます…</p>`;
  return `<div class="weak-list">${items.map(u => `<article class="weak-item">
      <button class="weak-go" data-act="weakRetry" data-v="${esc(u.themeId)}">
        <span class="weak-main"><span class="weak-head"><span class="weak-subj">${esc(u.subjName)}</span><span class="weak-note">過去問 <span class="num">${u.total}</span>問</span></span>
        <b class="weak-title ja">${wbr(u.themeName)}</b>
        ${u.recommended ? "" : `<span class="weak-metric num ${tone(u.rate)}">正答率 ${pct(u.rate)}（${u.ok}/${u.done}問）</span>`}</span>
        <span class="sr">${u.recommended ? "この単元を解く" : "この単元を解き直す"}</span>${CHEV}</button>
      ${u.note ? `<button class="weak-table" data-act="weakNote" data-subj="${esc(u.note.subj)}" data-v="${esc(u.note.id)}" data-theme="${esc(u.themeId)}" data-from="${esc(from)}">まとめ表${u.note.title === u.themeName ? "" : `<small class="ja">${wbr(u.note.title)}</small>`}</button>` : ""}
    </article>`).join("")}</div>`;
}

// 罫で分けた3つの数字
const figs = items => `<dl class="figs">${items.map(([k, v, sub]) => `<div><dt>${k}</dt><dd class="num">${v}</dd><dd class="figs-sub num">${sub}</dd></div>`).join("")}</dl>`;

function viewSubjectProgress(subjects) {
  return `<div class="subj-list">${subjects.map(s => {
    const attPct = Math.round(s.attemptRate * 100), tn = tone(s.accuracyRate);
    return `<button class="subj-row ${s.inParts ? "" : "is-off"}" data-act="startSubj" data-v="${esc(s.id)}" ${s.total ? "" : "disabled"}>
      <div class="subj-top">
        <b>${esc(s.name)}</b>
        <span class="subj-nums num">解いた ${attPct}%（${s.answered}/${s.total}）${s.answered ? `　<span class="${tn === "bad" ? "ng-t" : tn === "warn" ? "warn-t" : ""}">正答率 ${pct(s.accuracyRate)}</span>` : ""}</span>
      </div>
      <span class="bar" role="img" aria-label="${esc(s.name)} 解いた割合 ${attPct}% 正答率 ${pct(s.accuracyRate)}"><span style="width:${attPct}%"></span></span>
    </button>`;
  }).join("")}</div>`;
}

// 今日の学習。途中の問題が無い時のホームでは画面の主役の面（lead）。ホームは始めるボタンだけ、復習タブは残りの内訳と出題の決まりを添える
function viewFocusReview(sum, home, lead) {
  const p = S.prog, qs = S.past?.questions || [], mp = myParts(), dis = S.past ? "" : "disabled";
  const f = buildFocusedReview(p, qs, 10, now(), mp, () => 0.5), c = f.counts;
  const mix = [["間違えた問題", c.wrong], ["復習待ち", c.review], ["新しい問題", c.fresh]].filter(x => x[1]).map(x => `${x[0]} ${x[1]}問`).join("、");
  const from = !mix ? "" : c.wrong || c.review ? `${mix}を出します` : `まだ解いていない問題から${c.fresh}問出します`;
  const today = sum.todayDone, goal = sum.dailyTarget, reached = today >= goal;
  const goalLine = `<p class="fr-goal num ${reached ? "ok-t" : ""}">${reached ? `${svg(ICO.done)}<span class="sr">今日の目安に届きました</span>` : ""}${sum.manual ? "自分の目標" : "目安"}<b>${today}</b>/ ${goal}問</p>`;
  const meter = `<div class="meter" role="img" aria-label="今日の目安 ${today} / ${goal}問"><span style="width:${Math.round(sum.todayRate * 100)}%"></span></div>`;
  const start = (n, cls) => `<button class="${cls}" data-act="focusReview" data-n="${n}" aria-label="${n}問で始める" ${dis}>${n === 10 ? "10問で始める" : `${n}問`}</button>`;
  // ホーム: 塗ったボタンは主役の1本だけ。5問と20問（途中の問題がある時は10問も）は文字の操作にする
  if (home) return `<section class="focus-review ${lead ? "lead" : "side"}" aria-label="今日の学習">
    <div class="fr-head"><h2 class="card-h">今日の学習</h2>${goalLine}</div>
    ${meter}
    ${lead && from ? `<p class="fine ja">${wbr(from)}</p>` : ""}
    ${lead ? start(10, "btn primary") : ""}
    <div class="fr-more">${lead ? "" : start(10, "fr-n")}${start(5, "fr-n")}${start(20, "fr-n")}</div>
  </section>`;
  return `<section class="card focus-review" aria-label="今日の学習">
    <div class="fr-head"><h2 class="card-h">今日の学習 <small>過去問から</small></h2>${goalLine}</div>
    ${meter}
    <p class="fr-pool"><span>間違い <b class="num ng-t">${f.pool.wrong}</b>問</span><span>復習待ち <b class="num">${f.pool.review}</b>問</span><span>まだ解いていない <b class="num">${f.pool.fresh}</b>問</span></p>
    <div class="fr-cta">${start(10, "btn primary")}${start(5, "btn")}${start(20, "btn")}</div>
    <details class="note-fold" data-fold="focusRule" ${S.foldOpen?.focusRule ? "open" : ""}><summary>出題の決まり</summary><p class="fine">過去問の中から、間違い、復習待ち、まだ解いていない問題の順に出します。復習待ちは、☆を付けた問題と、復習の時期が来た問題の合計です。</p></details>
  </section>`;
}
// ホームの一問一答。主役の下に置き、塗らないボタンですぐ始める
function viewOxHome() {
  if (Load.failed.has("ox") && !allOxIds().length) return "";
  const st = oxStats(oxPool()), dis = st.total ? "" : "disabled";
  return `<section class="ox-home" aria-label="一問一答">
    <div class="sec-head"><h2 class="card-h ja">${wbr("一問一答で知識を固める")}</h2><button class="textlink" data-act="goOx">条件を選ぶ${CHEV}</button></div>
    <p class="fine num">${st.total ? `習得 <b>${st.mastered}</b> / ${st.total}問・未解答 <b>${st.total - st.done}</b>問` : "一問一答を読み込み中…"}</p>
    <div class="ox-quick">
      <button class="qbtn" data-act="quickOx" data-n="10" ${dis}><b class="num">10問</b><span class="ja">${wbr("弱点・未解答から")}</span></button>
      <button class="qbtn" data-act="quickOx" data-n="20" data-state="all" ${dis}><b class="num">20問</b><span class="ja">${wbr("全科目まとめて")}</span></button>
    </div>
  </section>`;
}
// 間違い・あとで見直すの行。0問の行は、復習の画面では何が集まる所かを書いて残し、ホームでは下の1行（emptyFilters）にまとめる
// 数えるのも出すのも同じ reviewIds を使う。t = all（過去問と一問一答）・q（過去問）・ox（一問一答）
const reviewQs = t => [...(t === "ox" ? [] : S.past?.questions || []), ...(t === "q" ? [] : Object.entries(S.ox).flatMap(([subj, l]) => l.map(o => ({ id: o.id, subj }))))];
const reviewIds = (kind, t) => (kind === "wrong" ? wrongOnlyIds : flaggedReviewIds)(S.prog, reviewQs(t), myParts());
const filterDefs = t => [["wrongOnlyReview", ICO.wrong, "間違えた問題だけ", "間違えた問題", reviewIds("wrong", t).length, t],
  ["flagOnlyReview", ICO.star, "あとで見直す問題", "あとで見直す問題", reviewIds("flag", t).length, t]];
const filterRows = (defs, notes = []) => defs
  .map(([act, ico, label, name, n, t], i) => `<button class="lrow" data-act="${act}" data-t="${t}" ${n ? "" : "disabled"}>${svg(ico)}<span class="lrow-t ja">${wbr(n ? label : `${name}はまだありません`)}${n && notes[i] ? `<small class="ja">${wbr(notes[i])}</small>` : ""}</span>${n ? `<b class="num">${n}問</b>${CHEV}` : ""}</button>`).join("");
const emptyFilters = defs => { const z = defs.filter(d => !d[4]).map(d => d[3]); return z.length ? `<p class="fine pick-empty ja">${wbr(`${z.length > 1 ? `${z.join("と、")}は、` : `${z[0]}は`}まだありません`)}</p>` : ""; };

function viewHome() {
  const t = now(), p = S.prog;
  const all = myIds(), mp = myParts();
  const due = all.filter(id => isDue(p.q[id], t)).length;
  const soon = all.map(id => p.q[id]).filter(e => e?.n > 0 && dueAt(e) > t && dueAt(e) <= t + 3600e3).sort((a, b) => dueAt(a) - dueAt(b)); // 判定（isDue）と同じ時刻
  const qs = S.past?.questions || [];
  const sum = studySummary(p, qs, t, mp);
  const left = sum.daysLeft;
  const days = streak(p.days, t);
  const wk = S.past && Object.keys(S.themes).length ? extractWeaknesses(p, qs, S.themes, S.tags, S.notes, mp, 3) : null;
  const quietLocal = S.localOk && S.mode === "local" && standalone(); // 端末に保存できている時の知らせは、画面のいちばん下に小さく出す
  const isDefaultDate = sum.examDate === DEFAULT_EXAM_DATE;
  const examHeading = isDefaultDate ? `第39回 筆記試験 ${formatExamDateJa(sum.examDate)}` : `設定した試験日 ${formatExamDateJa(sum.examDate)}`;
  const countLine = left > 0
    ? `<span>あと</span><strong class="num">${left}</strong><span>日</span>`
    : left === 0
      ? `<strong>試験当日</strong>`
      : `<span>試験から</span><strong class="num">${Math.abs(left)}</strong><span>日経過</span>`;
  const resume = viewResume(true), picks = filterDefs("all");
  return `
  <section class="hero">
    <div class="hero-main">
      <div class="hero-eyebrow-row">
        <button class="exam-edit" data-act="toggleExamEdit" aria-expanded="${!!S.examEditOpen}"><span class="eyebrow">${esc(examHeading)}</span>${svg(ICO.cal)}<span class="sr">試験日を変更</span></button>
      </div>
      <p class="count">${countLine}</p>
    </div>
    ${S.examEditOpen ? `<div class="exam-editor">
      <label class="label" for="home-exam-date">試験日</label>
      <div class="exam-editor-row">
        <input id="home-exam-date" class="select" type="date" value="${esc(sum.examDate)}" min="2025-01-01" max="2099-12-31">
        <button class="btn small primary" data-act="saveExamDate" data-src="home-exam-date">保存</button>
        ${isDefaultDate ? "" : `<button class="btn small" data-act="resetExamDate">第39回に戻す</button>`}
      </div>
    </div>` : ""}
  </section>
  ${S.mode === "pending" ? `<p class="sync">記録を読み込んでいます…</p>` : ""}
  ${!quietLocal && (!S.localOk || S.mode === "local") ? `<p class="warnbox">${svg('<path d="M12 4 2 20h20z"/><path d="M12 10v4M12 17v.5"/>')}<span>${esc(syncMessage({ localOk: S.localOk, mode: S.mode, sync: S.sync }))}</span></p>` : ""}
  ${S.sessOk ? "" : `<p class="warnbox">${svg('<path d="M12 4 2 20h20z"/><path d="M12 10v4M12 17v.5"/>')}<span>途中の答えをこの端末に保存できませんでした（容量がいっぱいなど）。解いている束を閉じると、途中から再開できないおそれがあります。</span></p>`}
  ${resume}${viewFocusReview(sum, true, !resume)}${viewOxHome()}
  <div class="home-l">
  <section class="card pick" aria-label="自分で選ぶ">
    <button class="lrow" data-act="goSubjects">${svg(ICO.book)}<span class="lrow-t">科目から選ぶ</span>${CHEV}</button>
    ${filterRows(picks.filter(d => d[4]))}
  </section>
  ${viewHub(due, soon.length ? Math.max(1, Math.ceil((dueAt(soon[0]) - t) / 60e3)) : 0)}
  ${emptyFilters(picks)}
  </div>
  <div class="home-r">
  ${wk ? `<section class="weakness-card" id="home-weakness">
    <div class="sec-head"><h2 class="card-h">${wk.mode === "history" ? "弱点の単元" : "おすすめの単元"}</h2><button class="textlink" data-act="goWeakness">すべて見る${CHEV}</button></div>
    <p class="fine ja">${wbr(`${wk.mode === "history" ? "" : "過去の試験でよく出た単元です。"}押すと問題を始めます`)}</p>
    ${viewWeaknessItems(wk.items, "home")}
  </section>` : ""}
  ${S.past ? `<section class="subj-overview">
    <div class="sec-head"><h2 class="card-h">全体の進み具合</h2><button class="textlink" data-act="tab" data-v="stats">分析で見る${CHEV}</button></div>
    ${figs([["解いた割合", pct(sum.attemptRate), `${sum.answered} / ${sum.total}問`], ["正答率", pct(sum.accuracyRate), `${sum.ok} / ${sum.answered}問`], ["残りの問題", sum.unmastered, "正解で減る"]])}
    ${sum.manual ? `<p class="fine num">残り${sum.leftForPace}日で終えるなら1日 ${sum.autoDaily}問が目安です</p>` : ""}
    <details class="note-fold" data-fold="homeSubj" ${S.foldOpen?.homeSubj ? "open" : ""}><summary>科目ごとの進み具合</summary>
      <p class="fine">科目を押すと、その科目の問題を始めます</p>${viewSubjectProgress(sum.subjects)}</details>
  </section>` : loadingPast()}
  <section class="grass-card">
    <div class="sec-head"><h2 class="card-h">学習カレンダー</h2><span class="fine">${days ? `<b class="num">${days}</b>日連続` : "直近12週"}</span></div>
    ${viewGrass()}
    <p class="fine cheer">${CHEER[dayNo(t) % CHEER.length]}</p>
  </section>
  </div>
  ${quietLocal ? `<p class="fine">${esc(syncMessage({ localOk: true, mode: "local", standalone: true }))}</p>` : ""}
  ${mp.length < 3 ? `<p class="fine">受けるパート: ${mp.join("・")}（分析の設定で変えられます）。問題と目安はこのパートから出します。</p>` : ""}`;
}

function viewPredict(pr) {
  const parts = ["A", "B", "C"].map(pt => {
    const x = pr.parts[pt], mine = myParts().includes(pt), ch = countHold(pr, pt);
    return `<div class="pp ${mine ? "" : "off"} ${pr.ready && mine && x.ok != null ? (x.ok ? "ok" : "ng") : ""}">
      <span class="pp-name">パート${pt}</span>
      ${partNum(x, pr.ready, ch)}
      ${!mine ? `<span class="pp-v">受けない</span>` : ch ? `<span class="pp-v">判定保留</span>` : pr.ready ? `<span class="pp-s">点数 ${mark(x.reach, "届く", "届かない")}</span>
      <span class="pp-s">全群 ${x.zero.length ? '<span class="ng-t">0点の群</span>' : x.untouched.length ? '<span class="warn-t">未着手</span>' : '<span class="ok-t">得点あり</span>'}</span>` : ""}
    </div>`;
  }).join("");
  // 一部のパートだけ受ける人は、受けるパートの点数と科目群で見出しを決める（メーターも受けるパートの合計、線は引かない）
  const mp = myParts(), some = mp.length < 3, v = verdict(pr, mp);
  const badge = !v ? "" : v.kind === "hold" ? `<p class="badge ng"><span aria-hidden="true">△ </span>判定保留（${HOLD_WHY[v.why] || "合格点が不明"}）</p>` : v.kind === "ok" ? `<p class="badge ok"><span aria-hidden="true">○ </span>${some ? "受けるパートの基準に届く" : "合格ラインに届く"}</p>`
    : v.kind === "groups" ? `<p class="badge ng"><span aria-hidden="true">△ </span>点は届く・0点の群に注意</p>` : `<p class="badge ng"><span aria-hidden="true">△ </span>${gapText(v.gap, some)}</p>`;
  const sum = k => mp.reduce((a, pt) => a + pr.parts[pt][k], 0);
  const noNum = v?.kind === "hold" && v.why !== "pass"; // 解いていないパート・出題数が分からない時は、点を出さない
  const gp = some ? { score: sum("score"), total: sum("total"), pass: null, ready: pr.ready && !noNum } : { ...pr, ready: pr.ready && !noNum };
  const zs = some ? { zero: mp.flatMap(pt => pr.parts[pt].zero), untouched: mp.flatMap(pt => pr.parts[pt].untouched) } : pr;
  return `<section class="card predict">
    <div class="predict-head"><p class="label">合格予測（第39回の目安）</p>${badge}</div>
    ${gauge(gp)}
    ${pr.ready ? `<p class="fine center">${some ? `受けるパート ${mp.join("・")} の合計` : `合格ライン ${pr.pass ?? "—"}点（第${S.latest?.exam ?? "—"}回）`}・答えた過去問 ${pr.done}問の正答率 ${pct(pr.rate)} から計算</p>
      ${zs.zero.length || zs.untouched.length ? `<p class="warnbox">${svg('<path d="M12 4 2 20h20z"/><path d="M12 10v4M12 17v.5"/>')}<span>${zs.zero.length ? `正答0の群: ${zs.zero.map(esc).join("、")}。` : ""}${zs.untouched.length ? `まだ解いていない群: ${zs.untouched.map(esc).join("、")}。` : ""}1群でも0点だと、点が届いても不合格です。</span></p>` : ""}`
      : `<p class="need">あと <b class="num">${pr.need}</b> 問で予測が出ます</p><p class="fine center">過去問を${PRED_MIN}問答えると、科目群ごとの正答率と本番の出題数から点を出します。</p>`}
    <div class="parts3">${parts}</div>
    <details class="note-fold" data-fold="predNote" ${S.predNoteOpen ? "open" : ""}><summary>基準点の見方</summary><p class="fine">第39回の基準点は試験のあとに決まるので、これは目安です。パートの基準点は第38回の公式（A 32.23・B 20.43・C 11.33点）を使っています。パート合格は、総合で届かなかった時に、そのパートの基準点以上で、かつそのパートの科目群すべてで得点があれば認められます。</p></details>
  </section>`;
}

function viewSignals(pr) {
  const order = { A: [1, 2, 3, 4], B: [6, 7, 8, 9, 10], C: [5, 11] };
  const risky = pr.groups.filter(g => myParts().includes(g.part) && (g.rate == null || g.rate < 0.4));
  return `<h2 class="h">科目群ごとの正答率</h2>
  ${risky.length ? `<p class="warnbox">${svg('<path d="M12 4 2 20h20z"/><path d="M12 10v4M12 17v.5"/>')}<span>1群でも0点だと不合格です。${risky.slice(0, 4).map(g => `「${esc(g.short)}」`).join("")}${risky.length > 4 ? `ほか${risky.length - 4}群` : ""}が${risky.some(g => g.rate != null) ? "4割未満か、まだ解いていない科目群" : "まだ解いていない科目群"}です。</span></p>` : ""}
  ${["A", "B", "C"].map(pt => `<p class="label part-l">パート${pt}${myParts().includes(pt) ? "" : "（受けない）"}</p><div class="sig">${order[pt].map(gn => {
    const g = pr.groups.find(x => x.group === gn), tn = tone(g.rate);
    return `<button class="sigt ${tn}" data-act="group" data-v="${gn}"><b>${esc(g.short)}</b><span class="num"><span class="sym" aria-hidden="true">${({ good: "○", warn: "△", bad: "×", none: "−" })[tn]}</span>${g.rate == null ? "まだ" : pct(g.rate)}</span><small>${g.done}問</small></button>`;
  }).join("")}</div>`).join("")}
  <p class="fine">○ 6割以上、△ 4〜6割、× 4割未満、− まだ解いていない。押すとその科目群を解きます。</p>`;
}

function dailyPick() {
  const d = dayNo(now()), cards = Object.values(S.notes).flatMap(n => n.cards.map(c => ({ c, subj: n.subj }))), oxs = allOxIds();
  if (d % 2 && oxs.length) return { ox: S.oxById[oxs[(d * 7919) % oxs.length]] };
  if (cards.length) return { note: cards[(d * 104729) % cards.length] };
  return oxs.length ? { ox: S.oxById[oxs[d % oxs.length]] } : null;
}

function viewDaily() {
  const dp = dailyPick();
  if (!dp) return "";
  if (dp.ox) {
    const o = dp.ox;
    return `<h2 class="h">今日の1枚 <small>一問一答</small></h2><section class="card daily">
      <p class="src">${esc(SUBJ[o.id.split("-")[1]]?.name || "")}${o.tag ? `<span>${esc(o.tag)}</span>` : ""}</p>
      <p class="oxq">${ja(o.q)}</p>
      ${S.dailyOpen ? `<p class="daily-a ${o.a ? "ok" : "ng"}"><b>${o.a ? "○ 正しい" : "× 間違い"}</b></p><p class="fine">${ja(o.exp || "")}</p>`
        : `<button class="btn" data-act="dailyOpen">答えを見る</button>`}
    </section>`;
  }
  const { c, subj } = dp.note;
  return `<h2 class="h">今日の1枚 <small>まとめ表</small></h2><section class="card daily">
    <p class="src">${esc(SUBJ[subj]?.name || "")}</p><p class="point">${esc(c.title)}</p>
    <div class="tablewrap mini"><table><thead><tr>${c.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${c.rows.slice(0, 3).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <button class="btn" data-act="openNote" data-subj="${esc(subj)}" data-v="${esc(c.id)}">表をぜんぶ見る（${c.rows.length}行）</button>
  </section>`;
}

function viewGrass() {
  const t = new Date(now()); t.setHours(0, 0, 0, 0);
  const start = new Date(t); start.setDate(start.getDate() - start.getDay() - 7 * 11); // 11週前の日曜から
  const cells = [];
  let total = 0, active = 0;
  for (let d = new Date(start); d <= t; d.setDate(d.getDate() + 1)) {
    const n = S.prog.days[dayKey(+d)] || 0; total += n; if (n) active++;
    const lv = n === 0 ? 0 : n < 10 ? 1 : n < 20 ? 2 : n < 40 ? 3 : 4;
    cells.push(`<span class="gc l${lv} ${+d === +t ? "today" : ""}" title="${d.getMonth() + 1}/${d.getDate()} ${n}問"></span>`);
  }
  if (!total) return `<p class="fine">まだ記録がありません</p>`; // 空のマスは出さない
  return `<div class="grass" role="img" aria-label="直近12週で${active}日、合計${total}問">${cells.join("")}</div>
    <div class="grass-legend"><span class="fine">${active}日・合計 <span class="num">${total}</span>問</span><span class="lg">少<span class="gc l1"></span><span class="gc l2"></span><span class="gc l3"></span><span class="gc l4"></span>多</span></div>`;
}

// ---------- 解く（入口） ----------
const ORDERS = [["seq", "順番"], ["rand", "ランダム"], ["wrong", "間違えた問題"], ["new", "未回答"]];
const SOLVE_VIEWS = [["past", "過去問"], ["ox", "一問一答"], ["gloss", "用語"], ["mock", "模試"], ["wrong", "復習"], ["custom", "絞り込み"]];

function viewSolveTab() {
  const seg = `<div class="seg solve-seg" role="tablist">${SOLVE_VIEWS.map(([v, l]) =>
    `<button role="tab" data-act="solveView" data-v="${v}" aria-selected="${S.solveView === v}">${l}</button>`).join("")}</div>`;
  const body = ({ past: viewPast, ox: viewOx, gloss: viewGloss, mock: viewMock, wrong: viewWrong, custom: viewCustom })[S.solveView]();
  return `${S.solveFrom ? `<button class="back" data-act="solveBack">${svg(ICO.back)}ホーム</button>` : ""}<h1 class="title">解く</h1>${viewResume()}${seg}${body}`;
}

// ---------- V2: カスタム演習（年度×科目×状態×形式） ----------
const CF_STATES = [["unanswered", "未回答"], ["wrong", "間違えた"], ["unsure", "自信なし"], ["due", "復習期限"], ["ok", "正解済み"], ["flag", "あとで見直す"], ["memo", "メモあり"]];
const CF_FORMS = [["all", "すべて"], ["short", "短文"], ["case", "事例"], ["fig", "図あり"]];
const CF_N = [5, 10, 20, 50, 125];
const LS_PRESETS = "kaigo-presets-v1";
const cfNow = () => (S.cf ||= { exams: [], subjs: [], parts: [], states: [], form: "all", n: 20 });
const loadPresets = () => cleanPresets(lsGet(LS_PRESETS));
function viewCustom() {
  if (!S.past) return loadingPast();
  const f = cfNow(), ids = filterCustomQuestions(S.prog, S.past.questions, { ...f, parts: f.parts.length ? f.parts : myParts() }, now());
  const exams = [...new Set(S.past.questions.map(q => q.exam))].sort((a, b) => b - a);
  const chip = (k, v, l) => `<button class="chip" data-act="cfToggle" data-k="${k}" data-v="${esc(String(v))}" aria-pressed="${f[k].includes(v)}">${esc(l)}</button>`;
  const presets = loadPresets();
  return `<p class="lead">回、科目、状態、形式で問題を絞り込みます。選ばない項目は「すべて」になります。</p>
  <div class="cf-grid">
    <section class="cf-box"><p class="label">回</p><div class="chips">${exams.map(e => chip("exams", e, `第${e}回`)).join("")}</div></section>
    <section class="cf-box"><p class="label">パート</p><div class="chips">${["A", "B", "C"].map(p => chip("parts", p, `パート${p}`)).join("")}</div></section>
    <section class="cf-box cf-wide"><p class="label">科目</p><div class="chips">${SUBJECTS.filter(s => !f.parts.length || f.parts.includes(s.part)).map(s => chip("subjs", s.id, s.name)).join("")}</div></section>
    <section class="cf-box"><p class="label">状態</p><div class="chips">${CF_STATES.map(([v, l]) => chip("states", v, l)).join("")}</div></section>
    <section class="cf-box"><p class="label">形式</p><div class="chips">${CF_FORMS.map(([v, l]) => `<button class="chip" data-act="cfForm" data-v="${v}" aria-pressed="${f.form === v}">${l}</button>`).join("")}</div></section>
    <section class="cf-box"><p class="label">問題数</p><div class="chips">${CF_N.map(n => `<button class="chip" data-act="cfN" data-v="${n}" aria-pressed="${f.n === n}">${n}問</button>`).join("")}</div></section>
  </div>
  <section class="card cf-run" aria-live="polite"><p class="label">該当する問題</p><p class="big num" id="cf-count">${ids.length}<small>問</small></p>
    <button class="btn primary" data-act="cfStart" ${ids.length ? "" : "disabled"}>${ids.length ? `${Math.min(f.n, ids.length)}問を解く` : "該当する問題がありません"}</button>
    <button class="btn small" data-act="cfClear">条件をすべて外す</button></section>
  <h2 class="h">保存した条件 <small class="num">${presets.length} / ${PRESET_MAX}</small></h2>
  <div class="cf-save"><input id="cf-name" class="select" maxlength="24" placeholder="例　苦手な第36回" aria-label="保存する条件の名前"><button class="btn small" data-act="cfSave">今の条件を保存</button></div>
  ${presets.length ? `<div class="list">${presets.map(p => `<div class="row slim cf-preset"><button class="row-main linkish" data-act="cfLoad" data-v="${esc(p.id)}"><b>${esc(p.name)}</b><small>${p.exams.length ? p.exams.map(e => `第${e}回`).join("・") : "全部の回"}・${p.subjs.length ? `${p.subjs.length}科目` : "全科目"}・${p.n}問</small></button><button class="btn small" data-act="cfDel" data-v="${esc(p.id)}" aria-label="${esc(p.name)}を消す">消す</button></div>`).join("")}</div>` : `<p class="empty">よく使う条件に名前を付けて、この端末に保存できます。</p>`}`;
}

// ---------- V2: 模試の履歴 ----------
function viewExamHist(limit = 30) {
  const eh = (S.prog.eh || []).slice().reverse().slice(0, limit);
  if (!eh.length) return `<p class="empty">模試を採点すると、点数が30回分まで残ります。</p>`;
  const d = ms => { const x = new Date(ms); return `${x.getMonth() + 1}/${x.getDate()}`; };
  return `<div class="list ehist">${eh.map(e => `<div class="row slim"><div class="row-main"><b>${esc(e.title)}</b><small>${d(e.at)}・${Math.round(e.dur / 60e3)}分${e.zero ? `・0点の群 ${e.zero}` : ""}</small></div>
    <div class="row-side"><span class="num">${e.score}<small>/${e.total}</small></span>${e.passed == null ? "" : `<span class="ehv ${e.passed ? "ok-t" : "ng-t"}">${e.passed ? "合格圏" : "あと" + Math.max(0, Math.ceil((e.line || 0) - e.score)) + "点"}</span>`}</div></div>`).join("")}</div>`;
}

// ---------- V2: マイノート（書いたメモ） ----------
const memoLabel = id => { const q = S.qById[id]; if (q) return `第${q.exam}回 問題${q.no}`; const o = S.oxById[id]; if (o) return "一問一答"; const g = S.gById[id]; return g ? `用語 ${g.term}` : id; };
const memoSubj = id => S.qById[id]?.subj || S.oxById[id]?.subj || S.gById[id]?.subj || subjOf?.(id) || "";
function myNoteRows(list) {
  return list.map(m => `<button class="row slim" data-act="refs" data-v="${esc(m.id)}" data-title="マイノート"><div class="row-main"><small>${esc(memoLabel(m.id))}</small><b class="mn-t">${esc(m.t.slice(0, 80))}${m.t.length > 80 ? "…" : ""}</b></div>${CHEV}</button>`).join("");
}
function viewMyNotes() {
  const all = memoList(S.prog.memos, S.mnQ || "").filter(m => !S.mnSubj || memoSubj(m.id) === S.mnSubj);
  const can = all.filter(m => S.qById[m.id] || S.oxById[m.id] || S.gById[m.id]);
  return `<section class="card mynotes" id="mynotes"><p class="label">マイノート <small class="num">${all.length}件</small></p>
    <div class="mn-tools"><select class="select" data-change="mnSubj" aria-label="科目で絞る"><option value="">すべての科目</option>${SUBJECTS.map(s => `<option value="${s.id}" ${S.mnSubj === s.id ? "selected" : ""}>${s.name}</option>`).join("")}</select>
    <input id="mn-q" class="select" type="search" placeholder="メモの中を探す" value="${esc(S.mnQ || "")}" aria-label="メモの中を探す"></div>
    ${all.length ? `<button class="btn primary" data-act="refs" data-v="${esc(can.map(m => m.id).join(","))}" data-title="マイノートをまとめて解く" ${can.length ? "" : "disabled"}>メモした問題をまとめて解く（${can.length}問）</button><div class="list">${myNoteRows(all.slice(0, 50))}</div>` : `<p class="empty">問題の解説の下にメモを書くと、ここに集まります。</p>`}</section>`;
}
function myNoteHits() {
  if (!S.query?.trim()) return "";
  const hits = memoList(S.prog.memos, S.query);
  return hits.length ? `<h2 class="h">マイノート <small class="num">${hits.length}</small></h2><div class="list">${myNoteRows(hits.slice(0, 10))}</div>` : "";
}
const retryBox = what => `<p class="empty">${what}を読み込めませんでした。電波の良い所で、もう一度読み込んでください。</p><button class="btn" data-act="retryLoad">もう一度読み込む</button>`;

function themeRows(list, withSubj) {
  return list.map(({ id, name, subj, n }) => {
    const r = nowRate(S.prog, S.themeQs[id] || []);
    return `<button class="row slim" data-act="theme" data-v="${esc(id)}">
      <div class="row-main"><b>${ja(name)}</b><small>${withSubj ? `${esc(SUBJ[subj]?.name || "")}・` : ""}${doneText(r, n)}</small>${doneBar(r.done, n)}</div>${CHEV}</button>`;
  }).join("");
}
// 解いた割合の細いバー。まだ解いていない時は出さない
const doneBar = (done, total) => done ? `<span class="bar" role="img" aria-label="解いた割合 ${Math.round(done / total * 100)}%"><span style="width:${Math.max(2, Math.round(done / total * 100))}%"></span></span>` : "";
// 科目の一覧。パートごとに1枚の面にまとめ、行の間を線で区切る
const subjSecs = row => ["A", "B", "C"].map(pt => `<section class="part-sec"><h2 class="part-h">パート${pt}</h2><div class="list">${SUBJECTS.filter(s => s.part === pt).map(row).join("")}</div></section>`).join("");
const doneText = (st, total) => st.done ? `${st.done} / ${total}問・正答率 ${pct(st.rate)}` : `全 ${total}問`;
const themeList = subj => Object.entries(S.themes).filter(([s]) => !subj || s === subj)
  .flatMap(([s, arr]) => arr.map(t => ({ ...t, subj: s, n: (S.themeQs[t.id] || []).length }))).filter(t => t.n);

function viewPast() {
  if (!S.past) return loadingPast();
  const p = S.prog;
  const hasThemes = Object.keys(S.themes).length > 0;
  const seg = `<div class="past-head"><div class="chips" role="tablist">${[["subj", "科目"], ["exam", "回ごと"], ...(hasThemes ? [["theme", "テーマ"]] : [])].map(([v, l]) =>
    `<button class="chip" role="tab" data-act="pastView" data-v="${v}" aria-pressed="${S.pastView === v}">${l}</button>`).join("")}</div>
    <label class="ordersel">並び<select data-change="order">${ORDERS.map(([v, l]) => `<option value="${v}" ${S.order === v ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>`;
  let body;
  if (S.pastView === "theme" && hasThemes) {
    const list = themeList(S.themeSubj).sort((a, b) => b.n - a.n);
    body = `<label class="label" for="tsubj">科目で絞る</label>
      <select id="tsubj" class="select" data-change="themeSubj"><option value="">すべての科目</option>${SUBJECTS.map(s => `<option value="${s.id}" ${S.themeSubj === s.id ? "selected" : ""}>${s.name}</option>`).join("")}</select>
      <ol class="rank">${list.slice(0, 40).map((t, i) => `<li><span class="rk num ${i < 3 ? "top" : ""}">${i + 1}</span>${themeRows([t], !S.themeSubj)}</li>`).join("")}</ol>
      <p class="fine">第29〜38回でよく出た順です。押すとそのテーマを解きます。</p>`;
  } else if (S.pastView === "exam") {
    const allExams = [];
    for (let e = 38; e >= 29; e--) allExams.push(S.past.exams.find(x => x.exam === e) || { exam: e, missing: true });
    body = allExams.map(ex => {
      const ids = S.past.questions.filter(q => q.exam === ex.exam).map(q => q.id);
      if (!ids.length) return `<div class="row is-off"><div class="row-main"><b>第${ex.exam}回</b><small>準備中</small></div></div>`;
      const st = nowRate(p, ids);
      return `<button class="row" data-act="startExam" data-v="${ex.exam}">
          <div class="row-main"><b>第${ex.exam}回 <small>${esc(ex.year || "")}</small></b>
            <small>全 ${ids.length}問${ids.length < 125 ? "（一部欠け）" : ""}・合格点 ${ex.pass ?? "—"}点</small>${st.done ? `<small>解いた ${st.done}問・正答率 ${pct(st.rate)}</small>` : ""}${doneBar(st.done, ids.length)}</div>${CHEV}</button>`;
    }).join("");
  } else {
    // 名前の側を押すとテーマの一覧が開き、右の「解く」ですぐ始まる
    const item = s => {
      const ids = S.past.questions.filter(q => q.subj === s.id).map(q => q.id), st = nowRate(p, ids), open = S.openSubj === s.id;
      const th = open && hasThemes ? themeList(s.id).sort((a, b) => b.n - a.n) : [];
      return `<div class="row-wrap subj-item ${open ? "open" : ""}"><div class="row">
        <button class="row-open" data-act="openSubj" data-v="${s.id}" aria-expanded="${open}" ${ids.length ? "" : "disabled"}><span class="row-main"><b>${ja(s.name)}</b><small>${doneText(st, ids.length)}</small>${doneBar(st.done, ids.length)}</span>${CHEV}</button>
        <button class="btn small tonal" data-act="startSubj" data-v="${s.id}" aria-label="${s.name}を解く" ${ids.length ? "" : "disabled"}>解く</button></div>
        ${open ? `<div class="row-panel">${th.length ? `<p class="label">テーマを選ぶ（よく出る順）</p><div class="list">${themeRows(th, false)}</div>` : `<p class="fine">テーマはまだありません。</p>`}</div>` : ""}
      </div>`;
    };
    return `${seg}${!hasThemes && Load.failed.has("themes") ? retryBox("よく出るテーマ") : ""}
      ${subjSecs(item)}`;
  }
  return `${seg}${!hasThemes && Load.failed.has("themes") ? retryBox("よく出るテーマ") : ""}${S.pastView === "exam" ? `<p class="fine">時間を計って採点するには「模試」を使います。</p>` : ""}${S.pastView === "theme" ? body : `<div class="list">${body}</div>`}`;
}

const OX_N = [[10, "10問"], [20, "20問"], [30, "30問"], [0, "全問"]];
function viewOx() {
  const has = Object.keys(S.ox).length, mp = myParts(), pool = oxPool();
  const load = Load.failed.has("ox") ? retryBox(has ? "一部の科目の一問一答" : "一問一答") : Load.loading.has("ox") && !has ? `<p class="empty">一問一答を読み込み中…</p>` : has ? "" : `<p class="empty">一問一答は準備中です。できた科目から使えるようになります。</p>`;
  if (!has) return load;
  const n = oxFilter(S.prog, pool, S.oxState).length, k = S.oxN ? Math.min(S.oxN, n) : n;
  return `<section class="card ox-run" aria-label="出題の条件">
    <h2 class="card-h">全科目まとめて出題</h2>
    <p class="fine ja">${wbr(`受けるパート ${mp.join("・")}の${SUBJECTS.filter(s => mp.includes(s.part) && S.ox[s.id]?.length).length}科目、${pool.length}問から出します。`)}</p>
    <div class="ox-cond"><p class="label">出す問題</p><div class="chips">${OX_STATES.map(([v, l]) => `<button class="chip" data-act="oxState" data-v="${v}" aria-pressed="${S.oxState === v}">${l}${v === "smart" ? "" : `<small class="num">${oxFilter(S.prog, pool, v).length}</small>`}</button>`).join("")}</div></div>
    <div class="ox-cond"><p class="label">問題数</p><div class="chips">${OX_N.map(([v, l]) => `<button class="chip" data-act="oxN" data-v="${v}" aria-pressed="${S.oxN === v}">${l}</button>`).join("")}</div></div>
    <button class="btn primary" data-act="oxStart" ${n ? "" : "disabled"}>${n ? `<span class="num">${k}問を始める</span>` : "この条件の問題はありません"}</button>
    <p class="fine ja">${wbr("○か×で答えます。カードを右にスワイプすると○、左で×です。")}</p>
  </section>
  <h2 class="h">科目を選んで出題</h2>
  <p class="fine ja">${wbr("上の「出す問題」と「問題数」のまま、その科目だけを出します。")}</p>
  ${subjSecs(s => {
    const list = S.ox[s.id] || [], st = oxStats(list), hit = oxFilter(S.prog, list, S.oxState).length, off = !mp.includes(s.part);
    return `<button class="row ${off ? "is-off" : ""}" data-act="oxStart" data-v="${s.id}" ${hit ? "" : "disabled"}>
      <span class="row-main"><b>${ja(s.name)}</b><small class="ja">${!list.length ? "準備中" : `${off ? "受けないパート・<wbr>" : ""}<span class="nb">解答済み ${st.done} / ${st.total}問${st.done ? `・</span><wbr><span class="nb">正答率 ${pct(st.rate)}・</span><wbr><span class="nb ${st.wrong ? "ng-t" : ""}">間違い ${st.wrong}問` : ""}</span>${hit ? "" : "・<wbr>この条件の問題はありません"}`}</small>${doneBar(st.done, list.length)}</span>${hit ? CHEV : ""}</button>`;
  })}
  ${load}`;
}

function mockButtons(exam) {
  const mine = myParts(), b = [];
  const n = pt => S.past.questions.filter(q => q.exam === exam && pt.includes(SUBJ[q.subj].part)).length;
  if (mine.includes("A")) b.push(["A", `午前 Aパート`, PART_CLOCK.A, PART_TIME.A, n("A")]);
  const pm = ["B", "C"].filter(x => mine.includes(x)).join("");
  if (pm) { const k = pm === "BC" ? "BC" : pm; b.push([pm, `午後 ${pm === "BC" ? "B・C" : pm}パート`, PART_CLOCK[k], PART_TIME[k], n(pm)]); }
  if (mine.length === 3) b.push(["ABC", "通し 全パート", "午前＋午後", PART_TIME.A + PART_TIME.BC, n("ABC")]);
  return b.map(([v, l, clock, min, cnt]) => `<button class="btn ${v === "ABC" ? "" : "tonal"}" data-act="mock" data-v="${exam}" data-part="${v}">${l}　${cnt}問<small class="btn-sub">${clock}・${min}分</small></button>`).join("");
}

function viewMock() {
  if (!S.past) return loadingPast();
  const exams = S.past.exams.slice().sort((a, b) => b.exam - a.exam);
  return `<section class="card mini-card">
    <p class="label">ミニ模試</p><p class="big">${MINI.n}問<small>・${MINI.min}分</small></p>
    <p class="fine">本番と同じ科目群の割合で、全部の回から選びます${myParts().length < 3 ? `（パート${myParts().join("・")}だけ）` : ""}。</p>
    <button class="btn primary" data-act="mini">ミニ模試を始める</button>
  </section>
  <h2 class="h">1回分を通して解く <small>第39回の時間割</small></h2>
  <p class="fine">午前 Aパート ${PART_CLOCK.A}（${PART_TIME.A}分）、午後 B・Cパート ${PART_CLOCK.BC}（${PART_TIME.BC}分）。中断しても時間は進みます。答えと解説は採点のあとで見られます。</p>
  <div class="list">${exams.map(ex => {
    const open = S.openMock === ex.exam;
    return `<div class="row-wrap ${open ? "open" : ""}"><button class="row" data-act="openMock" data-v="${ex.exam}" aria-expanded="${open}">
      <div class="row-main"><b>第${ex.exam}回 <small>${esc(ex.year || "")}</small></b><small>合格点 ${ex.pass ?? "—"}点${ex.exam < 37 ? "・パート分けは第37回からの形で" : ""}</small></div>${CHEV}</button>
      ${open ? `<div class="row-panel">${mockButtons(ex.exam)}</div>` : ""}</div>`;
  }).join("")}</div>
  <h2 class="h">模試の点数の履歴 <small class="num">${(S.prog.eh || []).length}回</small></h2>${viewExamHist(30)}`;
}

function wrongIdsBy(t) {
  const out = {}, put = (k, id) => (out[subjOf(id)] ||= { w: [], u: [] })[k].push(id);
  for (const q of reviewQs(t)) { const e = S.prog.q[q.id]; if (!inParts(q.id)) continue; if (isWrong(e)) put("w", q.id); else if (e?.u) put("u", q.id); }
  return out;
}

const WRONG_T = [["all", "すべて"], ["q", "過去問"], ["ox", "一問一答"]];
function viewWrong() {
  const t = S.wrongT, by = wrongIdsBy(t), all = Object.values(by).flatMap(x => [...x.w, ...x.u]);
  const nw = Object.values(by).reduce((a, x) => a + x.w.length, 0), nu = all.length - nw;
  const mix = k => t === "all" ? `過去問 ${reviewIds(k, "q").length}問、一問一答 ${reviewIds(k, "ox").length}問。` : "";
  return `${viewFocusReview(studySummary(S.prog, S.past?.questions || [], now(), myParts()))}
  <h2 class="h">くり返し解く</h2>
  <div class="seg" role="tablist" aria-label="復習する問題の種類">${WRONG_T.map(([v, l]) => `<button role="tab" data-act="wrongT" data-v="${v}" aria-selected="${t === v}">${l}</button>`).join("")}</div>
  <section class="card repeat-grid">${filterRows(filterDefs(t), [`${mix("wrong")}正解すると一覧から外れます`, `${mix("flag")}☆と「自信なし」を付けた問題です`])}</section>
  <h2 class="h">科目ごとの間違いと自信なし</h2>
  ${all.length ? `<section class="card wrong-sum"><div class="today-row"><div><p class="label">間違えた</p><p class="big num ng-t">${nw}<small>問</small></p></div>
    <div><p class="label">自信なし</p><p class="big num warn-t">${nu}<small>問</small></p></div></div>
    <button class="btn" data-act="refs" data-v="${esc(all.join(","))}" data-title="間違いノート">全部解く（${all.length}問）</button></section>
  <div class="list">${SUBJECTS.filter(s => by[s.id]).map(s => {
    const x = by[s.id], ids = [...x.w, ...x.u];
    return `<button class="row" data-act="refs" data-v="${esc(ids.join(","))}" data-title="間違いノート ${esc(s.name)}">
      <div class="row-main"><b>${ja(s.name)}</b><small>間違えた ${x.w.length}問・自信なし ${x.u.length}問</small></div>
      <div class="row-side"><span class="go">解き直す</span>${CHEV}</div></button>`;
  }).join("")}</div>` : `<p class="empty">間違えた問題と、自信なしで答えた問題が科目ごとに集まります。正解すると一覧から外れます。</p>`}`;
}

// ---------- 用語 ----------
const KANA = { あ: "あいうえおぁぃぅぇぉゔ", か: "かきくけこ", さ: "さしすせそ", た: "たちつてとっ", な: "なにぬねの", は: "はひふへほ", ま: "まみむめも", や: "やゆよゃゅょ", ら: "らりるれろ", わ: "わをん" };
const kanaRow = y => { const c = (norm(y)[0] || "").normalize("NFD")[0]; return Object.keys(KANA).find(k => KANA[k].includes(c)) || "他"; };

function gRow(g) {
  const open = S.openG === g.id, refs = (g.refs || []).filter(id => S.qById[id]);
  return `<div class="row-wrap ${open ? "open" : ""}"><button class="row slim" data-act="openG" data-v="${esc(g.id)}" aria-expanded="${open}">
    <div class="row-main"><b>${esc(g.term)}</b><small>${esc(g.yomi)}・${esc(SUBJ[g.subj]?.name || "")}</small></div>${CHEV}</button>
    ${open ? `<div class="row-panel"><p class="gdef">${esc(g.def)}</p>${g.hint ? `<p class="ghint">${esc(g.hint)}</p>` : ""}
      ${refs.length ? `<button class="btn small" data-act="refs" data-v="${esc(refs.join(","))}" data-title="${esc(g.term)}が出た過去問">この用語が出た過去問 ${refs.length}問</button>` : ""}
      <button class="btn small" data-act="refs" data-v="${esc(g.id)}" data-title="用語カード">カードで覚える</button></div>` : ""}</div>`;
}

function viewGloss() {
  if (!S.gloss.length) return Load.failed.has("gloss") ? retryBox("用語カード") : Load.loading.has("gloss") || !Load.done.has("gloss") ? `<p class="empty">用語カードを読み込み中…</p>` : `<p class="empty">用語カードは準備中です。</p>`;
  const seg = `<div class="chips">${[["card", "カードで覚える"], ["list", "用語集"]].map(([v, l]) => `<button class="chip" data-act="glossView" data-v="${v}" aria-pressed="${S.glossView === v}">${l}</button>`).join("")}</div>`;
  if (S.glossView === "card") {
    const st = nowRate(S.prog, allGIds());
    return `${seg}<section class="card mini-card"><p class="label">すべての科目から</p><p class="big num">${st.done}<small> / ${S.gloss.length}語 めくった</small></p>
      <p class="fine">用語を押すと意味が出ます。「覚えた」は日をあけて、「まだ」は10分後にもう一度出します。</p>
      <button class="btn primary" data-act="gStart" data-n="10">10枚めくる</button></section>
      ${subjSecs(s => { const ids = S.gloss.filter(g => g.subj === s.id).map(g => g.id), r = nowRate(S.prog, ids);
        return `<button class="row" data-act="gStart" data-v="${s.id}" data-n="20" ${ids.length ? "" : "disabled"}><span class="row-main"><b>${ja(s.name)}</b><small>全 ${ids.length}語${r.done ? `・覚えた ${pct(r.rate)}` : ""}</small>${doneBar(r.done, ids.length)}</span>${CHEV}</button>`; })}`;
  }
  const sortSeg = `<div class="seg">${[["kana", "あいうえお順"], ["subj", "科目別"]].map(([v, l]) => `<button data-act="glossSort" data-v="${v}" aria-selected="${S.glossSort === v}">${l}</button>`).join("")}</div>`;
  let body = "";
  if (S.glossSort === "kana") {
    const list = S.gloss.slice().sort((a, b) => norm(a.yomi).localeCompare(norm(b.yomi), "ja"));
    let row = "";
    for (const g of list) { const r = kanaRow(g.yomi); if (r !== row) { row = r; body += `<p class="label kana-h">${r === "他" ? "英数ほか" : r + "行"}</p>`; } body += gRow(g); }
  } else {
    for (const s of SUBJECTS) { const gs = S.gloss.filter(g => g.subj === s.id); if (gs.length) body += `<p class="label kana-h">${s.name}（${gs.length}語）</p>` + gs.map(gRow).join(""); }
  }
  return `${seg}${sortSeg}<p class="fine">全 ${S.gloss.length}語。押すと意味と、その用語が出た過去問が出ます。</p><div class="list">${body}</div>`;
}

function viewGItem(s, it) {
  const g = S.gById[it.id], flip = !!s.flip?.[it.id], answered = s.ans[it.id] != null;
  const refs = (g.refs || []).filter(id => S.qById[id]);
  const last = s.i === s.items.length - 1, nested = S.stack.length > 1;
  const prev = s.i > 0 ? `<button class="btn prev" data-act="prev" aria-label="前のカードへ">${svg('<path d="m14 6-6 6 6 6"/>')}</button>` : "";
  const foot = !flip ? `<footer class="sfoot">${prev}<button class="btn primary next" data-act="flip">裏返す</button></footer>`
    : !answered ? `<footer class="sfoot oxbtns"><button class="btn gm ng" data-act="gmark" data-v="0"><span aria-hidden="true">△</span>まだ</button><button class="btn gm ok" data-act="gmark" data-v="1"><span aria-hidden="true">○</span>覚えた</button></footer>`
    : `<footer class="sfoot">${prev}<span class="fverdict ${s.ans[it.id] ? "ok" : "ng"}">${s.ans[it.id] ? "○ 覚えた" : "△ まだ"}</span><button class="btn primary next" data-act="next">${!last ? "次へ" : nested ? "もとの画面にもどる" : "結果を見る"}</button></footer>`;
  return `<div class="sbody" id="sbody"><p class="src">用語カード<span>${esc(SUBJ[g.subj]?.name || "")}</span></p>
    <button class="gcard ${flip ? "flip" : ""}" data-act="flip" aria-label="${flip ? "表にもどす" : "裏返して意味を見る"}">
      <span class="gterm">${esc(g.term)}</span><span class="gyomi">${esc(g.yomi)}</span>
      ${flip ? `<span class="gdef">${esc(g.def)}</span>${g.hint ? `<span class="ghint">${esc(g.hint)}</span>` : ""}` : `<span class="fine">タップで裏返す</span>`}
    </button>
    ${flip && refs.length ? `<button class="chip ref" data-act="refs" data-v="${esc(refs.join(","))}" data-title="${esc(g.term)}が出た過去問" data-nested="1">過去問で${refs.length}回出題　問題を見る</button>` : ""}
  </div>${foot}`;
}

// ---------- まとめ表 ----------
// 科目のまとめ表を、一覧に出す順のまとまりに分ける（前後の表もこの順でたどる）
function noteGroups(subj) {
  const nt = S.notes[subj], cards = nt?.cards || [];
  const byId = Object.fromEntries(cards.map(c => [c.id, c])), used = new Set();
  const groups = (nt?.map || []).map(g => ({ ...g, cs: g.cards.map(id => byId[id]).filter(c => c && !used.has(c.id) && used.add(c.id)) })).filter(g => g.cs.length);
  const rest = cards.filter(c => !used.has(c.id));
  if (rest.length && groups.length) groups.push({ name: "そのほか", cs: rest });
  return { cards, groups };
}

function viewNotes() {
  if (S.noteCard) {
    const card = (S.notes[S.noteSubj]?.cards || []).find(c => c.id === S.noteCard);
    if (card) return viewCard(card, S.noteSubj, "noteBack");
  }
  if (S.noteSubj) {
    const { cards, groups } = noteGroups(S.noteSubj);
    const row = c => `<button class="row" data-act="noteCard" data-v="${esc(c.id)}">
        <div class="row-main"><b>${ja(c.title)}</b><small>${esc(c.lead || "")}</small></div><div class="row-side">${c.ill ? `<span class="figtag">絵</span>` : c.fig ? `<span class="figtag">図</span>` : ""}<span class="num">${c.rows.length}行</span><span class="readmk">${S.prog.read?.[c.id]?.r ? `✓<span class="sr">読んだ</span>` : ""}</span></div></button>`;
    const body = groups.length
      ? `<nav class="smap" aria-label="この科目の全体図">${groups.map((g, i) => `<button class="smap-i" data-act="secJump" data-v="sec-${i}"><span class="num">${i + 1}</span><b>${esc(g.name)}</b><small>${g.cs.length}枚</small></button>`).join("")}</nav>
        ${groups.map((g, i) => `<section class="ssec" id="sec-${i}"><h2 class="ssec-h"><span class="num">${i + 1}</span>${esc(g.name)}</h2>${g.lead ? `<p class="fine">${esc(g.lead)}</p>` : ""}<div class="list">${g.cs.map(row).join("")}</div></section>`).join("")}`
      : `<div class="list">${cards.map(row).join("")}</div>`;
    return `<button class="back" data-act="noteBack">${svg('<path d="m14 6-6 6 6 6"/>')}科目の一覧</button>
      <h1 class="title">${SUBJ[S.noteSubj]?.name || ""}</h1>${groups.length ? `<p class="fine">この科目は${groups.length}つのまとまりに分かれます。上から順に見ると、全体のつながりがつかめます。</p>` : ""}${body}`;
  }
  const allC = orderedNoteCards(S.notes, myParts()), readN = allC.filter(x => S.prog.read?.[x.card.id]?.r === 1).length;
  if (!allC.length && Load.failed.has("notes")) return `<h1 class="title">まとめ表</h1>${retryBox("まとめ表")}`;
  const hubC = allC.length ? `<section class="card note-hub"><p class="label num">読んだ表 <b>${readN}</b> / ${allC.length}枚</p>
    <span class="bar good" role="img" aria-label="読んだ ${readN} / ${allC.length}枚"><span style="width:${Math.round(readN / allC.length * 100)}%"></span></span>
    <button class="btn primary" data-act="nextUnreadNote" ${readN < allC.length ? "" : "disabled"}>${readN < allC.length ? `続きを読む<small class="btn-sub">残り ${allC.length - readN}枚</small>` : "すべて読みました"}</button></section>` : "";
  return `<h1 class="title">まとめ表</h1><p class="fine">表の右の列をかくして、1つずつ思い出せます。</p>${hubC}
  ${Load.failed.has("notes") ? retryBox("一部の科目のまとめ表") : ""}
  ${subjSecs(s => {
    const cs = S.notes[s.id]?.cards || [], n = cs.length, k = cs.filter(c => S.prog.read?.[c.id]?.r).length;
    return `<button class="row" data-act="noteSubj" data-v="${s.id}" ${n ? "" : "disabled"}><span class="row-main"><b>${ja(s.name)}</b>${k ? `<small>読んだ ${k}枚</small><span class="bar good" role="img" aria-label="読んだ ${k} / ${n}枚"><span style="width:${Math.round(k / n * 100)}%"></span></span>` : ""}</span><span class="row-side"><span class="num">${n ? `${n}枚` : "準備中"}</span>${CHEV}</span></button>`;
  })}
  ${viewDaily()}`;
}

function viewCard(c, subj, backAct) {
  const last = c.head.length - 1;
  const refs = (c.refs || []).filter(id => S.qById[id]);
  const cell = (r, j, v) => {
    if (j !== last || !S.hide) return `<td>${esc(v)}</td>`;
    const k = `${c.id}:${r}`, on = S.shown[k];
    return `<td class="mask ${on ? "on" : ""}"><button data-act="cell" data-v="${esc(k)}" aria-label="${on ? esc(v) : "かくした答え。タップで見る"}">${on ? esc(v) : "タップで表示"}</button></td>`;
  };
  const ret = backAct === "noteBack" && S.noteReturn && S.noteReturn.cardId === c.id ? S.noteReturn : null;
  const tried = ret?.themeId && nowRate(S.prog, S.themeQs[ret.themeId] || []).done > 0; // 解いていない単元に「弱点」「解き直す」と書かない
  const retry = ret?.themeId ? `data-act="weakRetry" data-v="${esc(ret.themeId)}">${tried ? "この単元を解き直す" : "この単元を解く"}</button>` : "";
  const retBar = ret ? `<section class="note-return" aria-label="弱点単元からの移動">
    <p class="label">${tried ? "弱点の単元" : "おすすめの単元"}　${esc(ret.themeName || c.title)}</p>
    <div class="note-return-actions">
      ${retry ? `<button class="btn small primary" ${retry}` : refs.length ? `<button class="btn small primary" data-act="refs" data-v="${esc(refs.join(","))}" data-title="${esc(c.title)}">関連過去問を解く（${refs.length}問）</button>` : ""}
      <button class="btn small" data-act="returnFromNote">${ret.from === "home" ? "ホームへ戻る" : ret.from === "result" ? "復習の一覧へ" : "単元の一覧へ戻る"}</button>
    </div>
  </section>` : "";
  return `${backAct === "peekBack" ? "" : `<button class="back" data-act="${backAct}">${svg('<path d="m14 6-6 6 6 6"/>')}${SUBJ[subj]?.name || "科目の一覧"}</button>`}
  ${retBar}
  <h1 class="title">${esc(c.title)}</h1>${c.lead ? `<p class="lead">${esc(c.lead)}</p>` : ""}
  ${c.point.length ? `<section class="nsec"><h2>単元の要点</h2>${c.point.map(t => `<p>${esc(t)}</p>`).join("")}</section>` : ""}
  <div class="seg"><button data-act="hide" data-v="0" aria-selected="${!S.hide}">ぜんぶ見る</button><button data-act="hide" data-v="1" aria-selected="${S.hide}">右の列をかくす</button></div>
  ${viewIll(c)}${viewFig(c)}${c.fig || c.ill ? `<p class="label">表で確認</p>` : ""}<div class="tablewrap"><table><thead><tr>${c.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
  <tbody>${c.rows.map((row, r) => `<tr>${row.map((v, j) => cell(r, j, v)).join("")}</tr>`).join("")}</tbody></table></div>
  ${S.hide ? `<button class="btn small" data-act="revealAll" data-subj="${esc(subj)}" data-v="${esc(c.id)}">かくした所をすべて開く・閉じる</button>` : ""}
  ${c.exam.length ? `<section class="nsec"><h2>試験対策の要点</h2><ul>${c.exam.map(t => `<li>${esc(t)}</li>`).join("")}</ul></section>` : ""}
  ${c.tips?.length ? `<section class="nsec quiet"><h2>覚え方</h2><ul>${c.tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul></section>` : ""}
  ${retry ? `<button class="btn primary" ${retry}` : ""}
  ${refs.length ? `<button class="btn ${retry ? "" : "primary"}" data-act="refs" data-v="${esc(refs.join(","))}" data-title="${esc(c.title)}">この表で解ける過去問 ${refs.length}問</button>` : ""}
  ${S.prog.read?.[c.id]?.r ? `<button class="readbtn" data-act="noteRead" data-v="${esc(c.id)}" aria-pressed="true">✓ 読んだ</button>` : `<button class="readbtn" data-act="noteRead" data-v="${esc(c.id)}" aria-pressed="false">読んだ印をつける</button>`}
  ${backAct === "noteBack" ? `<button class="btn ${retry ? "" : "primary"} readnext" data-act="readNext" data-v="${esc(c.id)}">読んだ印をつけて次の表へ</button>` : ""}
  ${backAct === "noteBack" ? cardNav(c, subj) : ""}`;
}
// 同じ科目の前の表・次の表（一覧と同じ順）
function cardNav(c, subj) {
  const { cards, groups } = noteGroups(subj), list = groups.length ? groups.flatMap(g => g.cs) : cards, i = list.findIndex(x => x.id === c.id);
  if (i < 0 || list.length < 2) return "";
  const go = (x, label) => x ? `<button class="btn" data-act="noteCard" data-v="${esc(x.id)}">${label}<small class="btn-sub">${esc(x.title)}</small></button>` : "<span></span>";
  return `<nav class="cardnav" aria-label="同じ科目の表">${go(list[i - 1], "← 前の表")}${go(list[i + 1], "次の表 →")}</nav>`;
}

// 図の説明（s）は、表の右の列と同じく「かくす」の時にタップで見る形にする
function figKeys(c) {
  const f = c.fig;
  return [...(f?.kind === "arch" ? [] : f?.items || []).flatMap((it, i) => [...(it.s || it.big ? [`${c.id}:f${i}`] : []), ...it.kids.filter(k => k.s).map(k => `${c.id}:f${i}.${it.kids.indexOf(k)}`)]),
    ...(f?.edges?.length && !sameT(f) ? f.edges : []).map((_, k) => `${c.id}:e${k}`), ...(c.ill?.labels || []).map((_, k) => `${c.id}:i${k}`)];
}
// 矢印の説明がみな同じ（ICF の「相互作用」など）なら、番号と一覧を出さず、1回だけ書く
const sameT = f => f.edges.length > 1 && f.edges.every(e => e.t === f.edges[0].t);
// 図の中の小さな絵（線の絵）。名前は check_figs.py の ICONS と同じにする
const FICON = {
  person: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  elder: '<circle cx="10" cy="4.5" r="2.5"/><path d="M10 8c-2.2 0-3.5 1.8-3.5 4.5V16h2l.8 6M10 8c1.8 0 3 1.4 3.4 3.4L15 13M10.5 16l2 6M18 12.5V22M18 12.5c0-1.4 1.4-2 2.4-1.2"/>',
  family: '<circle cx="9" cy="7" r="3.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M2 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16.5 14.5h1.5a4 4 0 0 1 4 4V21"/>',
  baby: '<circle cx="12" cy="8.5" r="5"/><path d="M10 8h.01M14 8h.01M10.5 10.5c.8.6 2.2.6 3 0M6.5 21a5.5 5.5 0 0 1 11 0"/>',
  team: '<circle cx="5.5" cy="9" r="2.5"/><circle cx="18.5" cy="9" r="2.5"/><circle cx="12" cy="6.5" r="3"/><path d="M1.5 20v-1.5A3.5 3.5 0 0 1 5 15h1.5M22.5 20v-1.5A3.5 3.5 0 0 0 19 15h-1.5M7 21v-2a5 5 0 0 1 10 0v2"/>',
  doctor: '<path d="M6 3H5v6a5 5 0 0 0 10 0V3h-1M10 14v1.5a5 5 0 0 0 10 0V13"/><circle cx="20" cy="11" r="2"/>',
  nurse: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
  carer: '<path d="M12 20.5s-7.5-4.6-7.5-10.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.5c0 5.8-7.5 10.4-7.5 10.4z"/>',
  city: '<path d="M2.5 21h19M5 21V10.5L12 5l7 5.5V21M9.5 21v-5h5v5M12 2v3"/>',
  pref: '<path d="M2.5 21h19M5.5 21V8h13v13M9 11.5h2M13 11.5h2M9 15.5h2M13 15.5h2M9.5 8V4h5v4"/>',
  nation: '<path d="M2.5 21h19M4 18h16M3 9.5h18L12 3.5zM6 9.5V18M10 9.5V18M14 9.5V18M18 9.5V18"/>',
  court: '<path d="M12 3v18M7.5 21h9M4.5 6.5h15M4.5 6.5 2 12.5a2.6 2.6 0 0 0 5 0zM19.5 6.5 17 12.5a2.6 2.6 0 0 0 5 0z"/>',
  hospital: '<path d="M2.5 21h19M4.5 21V5.5h15V21M12 8.5v6M9 11.5h6M10 21v-3.5h4V21"/>',
  home: '<path d="M3 11.5 12 4l9 7.5M5.5 9.5V21h13V9.5M10 21v-5.5h4V21"/>',
  facility: '<path d="M2 21h20M3.5 21V9.5L12 4l8.5 5.5V21M7.5 12.5h2M14.5 12.5h2M7.5 16.5h2M14.5 16.5h2M11 21v-3.5h2V21"/>',
  yen: '<circle cx="12" cy="12" r="9.5"/><path d="M8 6.5l4 5 4-5M12 11.5V18M8.5 12.5h7M8.5 15.5h7"/>',
  doc: '<path d="M14 2.5H6a1.5 1.5 0 0 0-1.5 1.5v16A1.5 1.5 0 0 0 6 21.5h12a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 2.5V8h5.5M8.5 12.5h7M8.5 16.5h7"/>',
  check: '<circle cx="12" cy="12" r="9.5"/><path d="m7.5 12.5 3 3 6-7"/>',
  ng: '<circle cx="12" cy="12" r="9.5"/><path d="m8.5 8.5 7 7M15.5 8.5l-7 7"/>',
  shield: '<path d="M12 2.5 20 5.5v6.2c0 5-3.4 8.3-8 9.8-4.6-1.5-8-4.8-8-9.8V5.5z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  phone: '<rect x="6.5" y="2" width="11" height="20" rx="2.5"/><path d="M10.5 18h3"/>',
  chat: '<path d="M4 4.5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9.5L4 20.5v-15a1 1 0 0 1 0 0z"/><path d="M8 9h8M8 12.5h5"/>',
  brain: '<path d="M9 3.5a3 3 0 0 0-3 3 3 3 0 0 0-2.2 5 3 3 0 0 0 2.2 5 3 3 0 0 0 5.5 2V5.5A2.2 2.2 0 0 0 9 3.5zM15 3.5a3 3 0 0 1 3 3 3 3 0 0 1 2.2 5 3 3 0 0 1-2.2 5 3 3 0 0 1-5.5 2"/>',
  food: '<path d="M3 11.5h18a9 9 0 0 1-18 0zM8.5 8c0-2 1.5-2 1.5-4M13.5 8c0-2 1.5-2 1.5-4"/>',
  bath: '<path d="M2.5 12h19v2.5a5.5 5.5 0 0 1-5.5 5.5H8a5.5 5.5 0 0 1-5.5-5.5zM5.5 12V5.5a2.5 2.5 0 0 1 5 0M7 20l-1 2M17 20l1 2"/>',
  bed: '<path d="M2.5 6v15M2.5 16.5h19V21M21.5 16.5v-4a3 3 0 0 0-3-3H11v7"/><circle cx="6.5" cy="12" r="2"/>',
  toilet: '<path d="M6 2.5h5v8.5H6zM4 11h15a6.5 6.5 0 0 1-6.5 6.5H8.5L9.5 21.5h6"/>',
  wheelchair: '<circle cx="9" cy="3.8" r="2"/><path d="M9 7v6h6.5l2.5 5.5h2M9 10h5"/><path d="M14 17.5a5 5 0 1 1-6.8-5.3"/>',
  cane: '<circle cx="10" cy="4" r="2.2"/><path d="M10 7.5v6.5l-2.2 7.5M10 14l2.8 7.5M10 9.5l4 3M17.5 11v10.5M17.5 11a2 2 0 0 0-3 0"/>',
  eye: '<path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/>',
  ear: '<path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 3.5-3.5 4.5-3.5 7.5a3 3 0 0 1-6 0M9.5 9.5a2.5 2.5 0 0 1 5 0"/>',
  pill: '<path d="m10.5 20.5 10-10a4.95 4.95 0 0 0-7-7l-10 10a4.95 4.95 0 0 0 7 7zM8.5 8.5l7 7"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4.5M12 17.5h.01"/>',
  link: '<path d="M10 13.5a4.5 4.5 0 0 0 6.5.5l3-3a4.6 4.6 0 0 0-6.5-6.5l-1.5 1.5M14 10.5a4.5 4.5 0 0 0-6.5-.5l-3 3a4.6 4.6 0 0 0 6.5 6.5l1.5-1.5"/>',
  chart: '<path d="M3 21h18M6 17v-6M11 17V5M16 17v-9M21 17v-3"/>',
  law: '<path d="M3 4.5h6a3 3 0 0 1 3 3v14a2.2 2.2 0 0 0-2.2-2.2H3zM21 4.5h-6a3 3 0 0 0-3 3v14a2.2 2.2 0 0 1 2.2-2.2H21z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.5-4.5"/>',
  target: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.5"/>',
  cycle: '<path d="M20.5 12a8.5 8.5 0 0 1-15 5.5M3.5 12a8.5 8.5 0 0 1 15-5.5M18.5 2.5v4h-4M5.5 21.5v-4h4"/>',
  thermo: '<path d="M10 14.5V4.5a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0z"/>',
  moon: '<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.5 6.5 0 0 0 11 11z"/>',
  idea: '<path d="M9 18h6M10 21.5h4M12 2.5a6.5 6.5 0 0 0-4 11.6c.7.6 1 1.4 1 2.4h6c0-1 .3-1.8 1-2.4A6.5 6.5 0 0 0 12 2.5z"/>',
  flag: '<path d="M5 21.5V3.5h12l-2.5 4.5L17 12.5H5"/>',
  car: '<path d="M3.5 16.5v-5l2-5h13l2 5v5zM3.5 11.5h17"/><circle cx="7.5" cy="16.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  heart: '<path d="M3.5 12h4l2-4 3 8 2-4h6"/>',
  walk: '<circle cx="13" cy="4" r="2.2"/><path d="m9 21 2.5-6.5L14 17v4.5M11.5 14.5l1-5.5-3 1.5-1.5 3M12.5 9l2.5 3 3 1"/>',
  hand: '<path d="M18 11V6.5a1.5 1.5 0 0 0-3 0V11M15 10V4.5a1.5 1.5 0 0 0-3 0V10M12 10V5.5a1.5 1.5 0 0 0-3 0V14l-1.8-1.8a1.6 1.6 0 0 0-2.3 2.3L8.5 18a6 6 0 0 0 4.3 1.8h.7A5.5 5.5 0 0 0 19 14.3V11a1.5 1.5 0 0 0-3 0"/>',
};
export const FICON_NAMES = Object.keys(FICON);
const fic = (name, cls = "fic") => FICON[name] ? `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${FICON[name]}</svg>` : "";
// 構成図の文字を、1行7字までで2行に分ける（3行目は出さない。字数は check_figs.py で見る）
const wrap7 = t => t.length <= 6 ? [t] : [t.slice(0, Math.ceil(t.length / 2)), t.slice(Math.ceil(t.length / 2))];
function archSvg(f, id) {
  const W = 384, cw = W / 3, nw = 94, nh = 84, rh = 116, top = 6;
  const rows = Math.max(...f.items.map(n => n.r)) + 1, H = top * 2 + (rows - 1) * rh + nh;
  const P = Object.fromEntries(f.items.map(n => [n.id, { x: cw * n.c + cw / 2, y: top + n.r * rh + nh / 2 }]));
  const pair = e => [e.f, e.to].sort().join("|"), cnt = {};
  f.edges.forEach(e => (cnt[pair(e)] = (cnt[pair(e)] || 0) + 1));
  const lines = f.edges.map((e, k) => {
    const a = P[e.f], b = P[e.to], L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
    const off = cnt[pair(e)] > 1 ? 10 : 0, px = -uy * off, py = ux * off;
    const s = Math.min(Math.abs(ux) > 1e-6 ? (nw / 2 + 3) / Math.abs(ux) : 1e9, Math.abs(uy) > 1e-6 ? (nh / 2 + 3) / Math.abs(uy) : 1e9);
    const x1 = a.x + ux * s + px, y1 = a.y + uy * s + py, x2 = b.x - ux * (s + 3) + px, y2 = b.y - uy * (s + 3) + py;
    const mx = (x1 + x2) / 2 + px * .9, my = (y1 + y2) / 2 + py * .9;
    return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}" marker-end="url(#fa-${id})"${e.both ? ` marker-start="url(#fa-${id})"` : ""}/>
      ${sameT(f) ? "" : `<g class="fbadge"><circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="11"/><text x="${mx.toFixed(1)}" y="${(my + 4.5).toFixed(1)}">${k + 1}</text></g>`}`;
  }).join("");
  const nodes = f.items.map((n, i) => {
    const { x, y } = P[n.id], tl = wrap7(n.t), y0 = y - nh / 2;
    return `<g class="fanode t${i % 3}"><rect x="${(x - nw / 2).toFixed(1)}" y="${y0}" width="${nw}" height="${nh}" rx="14"/>
      ${n.icon ? `<svg x="${x - 11}" y="${y0 + 7}" width="22" height="22" viewBox="0 0 24 24" class="faic">${FICON[n.icon] || ""}</svg>` : ""}
      ${tl.map((l, j) => `<text class="fat" x="${x}" y="${y0 + (n.icon ? 44 : 30) + j * 16}">${esc(l)}</text>`).join("")}
      ${n.s ? `<text class="fas" x="${x}" y="${y0 + nh - 8}">${esc(n.s)}</text>` : ""}</g>`;
  }).join("");
  return `<svg class="farch" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(f.edges.map(e => `${f.items.find(n => n.id === e.f).t}から${f.items.find(n => n.id === e.to).t}へ：${e.t}`).join("。"))}">
    <defs><marker id="fa-${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
    <g class="faedge">${lines}</g>${nodes}</svg>`;
}
function figText(k, v) {
  if (!v) return "";
  if (!S.hide) return `<span class="fs">${esc(v)}</span>`;
  const on = S.shown[k];
  return `<button class="fmask ${on ? "on" : ""}" data-act="cell" data-v="${esc(k)}" aria-label="${on ? esc(v) : "かくした説明。タップで見る"}">${on ? esc(v) : "タップで表示"}</button>`;
}
const FIG = {
  pyramid: (f, id) => { const n = f.items.length; return `<div class="fpyr">${f.items.map((it, i) => ({ it, i })).reverse().map(({ it, i }, r) =>
    `<div class="fpyr-lv" style="--w:${Math.round(42 + 58 * r / (n - 1))}%;--o:${(0.35 + 0.65 * i / (n - 1)).toFixed(2)}"><b>${esc(it.t)}</b>${figText(`${id}:f${i}`, it.s)}</div>`).join("")}</div>`; },
  steps: (f, id) => `<ol class="fsteps">${f.items.map((it, i) => `<li><span class="fno num">${i + 1}</span><div><b>${fic(it.icon, "fic in")}${esc(it.t)}</b>${figText(`${id}:f${i}`, it.s)}</div></li>`).join("")}</ol>`,
  timeline: (f, id) => `<ol class="ftime">${f.items.map((it, i) => `<li><span class="fwhen">${esc(it.t)}</span><span class="fdot" aria-hidden="true"></span><div>${figText(`${id}:f${i}`, it.s) || ""}</div></li>`).join("")}</ol>`,
  cycle: (f, id) => {
    const n = f.items.length, R = 92, C = 130, pos = i => { const a = -Math.PI / 2 + 2 * Math.PI * i / n; return [C + R * Math.cos(a), C + R * Math.sin(a)]; };
    const arcs = f.items.map((_, i) => { const [x1, y1] = pos(i + 0.22), [x2, y2] = pos(i + 0.78); return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" marker-end="url(#fa)"/>`; }).join("");
    const nodes = f.items.map((it, i) => { const [x, y] = pos(i); return `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="30"/><text x="${x.toFixed(1)}" y="${(y + 5).toFixed(1)}">${esc(it.t)}</text></g>`; }).join("");
    return `<div class="fcyc"><svg viewBox="0 0 260 260" role="img" aria-label="${esc(f.items.map(i => i.t).join("→"))}→最初にもどる">
      <defs><marker id="fa" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
      <g class="farc">${arcs}</g><g class="fnode">${nodes}</g>${f.center ? `<text class="fcenter" x="${C}" y="${C + 5}">${esc(f.center)}</text>` : ""}</svg>
      <ol class="fsteps small">${f.items.map((it, i) => it.s ? `<li><span class="fno num">${i + 1}</span><div><b>${esc(it.t)}</b>${figText(`${id}:f${i}`, it.s)}</div></li>` : "").join("")}</ol></div>`;
  },
  hub: (f, id) => `<div class="fhub">${f.center ? `<div class="fhub-c">${fic(f.icon, "fic in")}${esc(f.center)}</div>` : ""}<div class="fhub-g">${f.items.map((it, i) =>
    `<div class="fbox">${fic(it.icon)}<b>${esc(it.t)}</b>${figText(`${id}:f${i}`, it.s)}</div>`).join("")}</div></div>`,
  groups: (f, id) => `<div class="fgroups">${f.items.map((it, i) => `<div class="fgrp t${i % 3}"><div class="fgrp-h">${fic(it.icon)}<div><b>${esc(it.t)}</b>${figText(`${id}:f${i}`, it.s)}</div></div>
    ${it.kids.length ? `<ul>${it.kids.map((k, j) => `<li>${fic(k.icon, "fic sm")}<div><b>${esc(k.t)}</b>${figText(`${id}:f${i}.${j}`, k.s)}</div></li>`).join("")}</ul>` : ""}</div>`).join("")}</div>`,
  ratio: (f, id) => `<div class="fratio"><div class="fbar" role="img" aria-label="${esc(f.items.map(i => `${i.t} ${i.v}％`).join("、"))}">${f.items.map((it, i) =>
    `<span style="flex:${it.v};--o:${(1 - 0.6 * i / Math.max(1, f.items.length - 1)).toFixed(2)}"></span>`).join("")}</div>
    <ul class="flegend">${f.items.map((it, i) => `<li><i style="--o:${(1 - 0.6 * i / Math.max(1, f.items.length - 1)).toFixed(2)}"></i><b>${esc(it.t)}</b><span class="num">${it.v}%</span>${figText(`${id}:f${i}`, it.s)}</li>`).join("")}</ul></div>`,
  arch: (f, id) => sameT(f) ? `<div class="farchw">${archSvg(f, id)}</div><p class="fnote">矢印はすべて「${esc(f.edges[0].t)}」を表す。</p>` : `<div class="farchw">${archSvg(f, id)}</div><ol class="fedges">${f.edges.map((e, k) => {
    const nm = x => esc(f.items.find(n => n.id === x).t);
    return `<li><span class="fbn num">${k + 1}</span><div><span class="fft">${nm(e.f)}<span aria-hidden="true">${e.both ? " ⇄ " : " → "}</span><span class="sr">${e.both ? "と" : "から"}</span>${nm(e.to)}</span>${figText(`${id}:e${k}`, e.t)}</div></li>`; }).join("")}</ol>`,
  stats: (f, id) => `<div class="fstats">${f.items.map((it, i) => {
    const k = `${id}:f${i}`, on = !S.hide || S.shown[k];
    const body = `<span class="fbig num">${esc(it.big)}</span>${it.s ? `<span class="fs">${esc(it.s)}</span>` : ""}`;
    return `<div class="fstat t${i % 3}">${fic(it.icon, "fic lg")}<b>${esc(it.t)}</b>${!S.hide ? body
      : `<button class="fmask ${on ? "on" : ""}" data-act="cell" data-v="${esc(k)}" aria-label="${on ? esc(`${it.big} ${it.s}`) : "かくした数字。タップで見る"}">${on ? body : "タップで表示"}</button>`}</div>`; }).join("")}</div>`,
};
// イラストと、その上に重ねる名前。かくす時は番号だけ出して、タップで名前を見る
function viewIll(c) {
  const l = c.ill;
  if (!l) return "";
  const lab = l.labels.map((b, k) => {
    const key = `${c.id}:i${k}`, on = !S.hide || S.shown[key], side = b.lx < 30 ? "l" : b.lx > 70 ? "r" : "c";
    const inner = on ? esc(b.t) : `${k + 1}`;
    return S.hide ? `<button class="illlab ${side} ${on ? "" : "q"}" style="left:${b.lx}%;top:clamp(14px, ${b.ly}%, 100% - 14px)" data-act="cell" data-v="${esc(key)}" aria-label="${on ? esc(b.t) : `名前${k + 1}。タップで見る`}">${inner}</button>`
      : `<span class="illlab ${side}" style="left:${b.lx}%;top:clamp(14px, ${b.ly}%, 100% - 14px)">${inner}</span>`;
  }).join("");
  const lines = l.labels.map(b => `<line x1="${b.x}" y1="${b.y}" x2="${b.lx}" y2="${b.ly}"/><circle cx="${b.x}" cy="${b.y}" r=".9"/>`).join("");
  return `<figure class="nill"><div class="illbox"><img src="${esc(l.src)}" alt="${esc(l.alt)}">${l.labels.length ? `<svg class="illln" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${lab}` : ""}</div>${l.cap ? `<figcaption>${esc(l.cap)}</figcaption>` : ""}</figure>`;
}
function viewFig(c) {
  const f = c.fig;
  if (!f) return "";
  const inner = `${FIG[f.kind](f, c.id)}${f.note ? `<p class="fnote">${esc(f.note)}</p>` : ""}`;
  // 箱や中心の名前が答えの列になる図は、かくす時に答えが見えないよう、閉じて出す
  if (S.hide && (f.kind === "groups" || f.kind === "hub"))
    return `<details class="nfig" data-fold="nf:${esc(c.id)}" ${S.foldOpen?.["nf:" + c.id] ? "open" : ""}><summary>${esc(f.title || "図で見る")}<small>開くと答えも表示されます</small>${CHEV}</summary>${inner}</details>`;
  return `<figure class="nfig"><figcaption>${esc(f.title || "図で見る")}</figcaption>${inner}</figure>`;
}

function viewPeek() {
  const c = (S.notes[S.peek.subj]?.cards || []).find(x => x.id === S.peek.id);
  return `<header class="sbar"><button class="iconbtn" data-act="peekBack" aria-label="問題にもどる">${svg('<path d="m14 6-6 6 6 6"/>')}</button><div class="sprog"><b>まとめ表</b></div><span></span></header>
    <div class="sbody">${c ? viewCard(c, S.peek.subj, "peekBack") : `<p class="empty">この表は見つかりませんでした。</p>`}</div>
    <footer class="sfoot"><button class="btn next" data-act="peekBack">${svg('<path d="m14 6-6 6 6 6"/>')}問題にもどる</button></footer>`; // 本文の「この表で解ける過去問」と同じ色の大きなボタンが並ばないよう、白地にする
}

// ---------- 検索 ----------
function viewSearch() {
  return `<h1 class="title">検索</h1>
  <div class="searchbox">${svg(ICON.search)}<input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="例　ノーマライゼーション 褥瘡" value="${esc(S.query)}" aria-label="ことばで探す"><button class="sclear" data-act="clearQ" aria-label="検索のことばを消す">${svg('<path d="M7 7l10 10M17 7 7 17"/>')}</button></div>
  <p class="fine">用語、過去問、一問一答、まとめ表を探します。ひらがなでも探せます。</p>
  <div id="sres">${myNoteHits()}${searchResults()}</div>`;
}
function updateSearch() { const el = document.getElementById("sres"); if (el) el.innerHTML = myNoteHits() + searchResults(); }

function snippet(text, ws, len = 60) {
  const t = String(text), n = norm(t), i = Math.max(0, n.indexOf(ws[0]));
  const s = Math.max(0, i - 16), part = t.slice(s, s + len);
  return (s > 0 ? "…" : "") + esc(part) + (s + len < t.length ? "…" : "");
}

const WORDS = ["認知症", "褥瘡", "ICF", "成年後見", "誤嚥"]; // 何も入れていない時に出す言葉
function searchResults() {
  const ws = terms(S.query);
  if (!ws.length) return `<h2 class="h">言葉の例</h2><div class="chips words">${WORDS.map(w => `<button class="chip" data-act="word" data-v="${w}">${w}</button>`).join("")}</div>`;
  const past = S.past ? S.past.questions.filter(q => hit(q.stem + " " + q.choices.join(" ") + " " + (S.caseById[q.case]?.text || ""), ws)) : [];
  const ox = Object.values(S.oxById).filter(o => hit(`${o.q} ${o.exp} ${o.tip} ${o.tag}`, ws));
  const notes = Object.values(S.notes).flatMap(n => n.cards.map(c => ({ c, subj: n.subj }))).filter(({ c }) => hit([c.title, c.lead, ...c.point, ...c.exam, ...c.head, ...c.rows.flat(), ...(c.tips || [])].join(" "), ws));
  const gl = S.gloss.filter(g => hit(g.term + " " + g.yomi + " " + g.def + " " + (g.hint || ""), ws));
  if (!past.length && !ox.length && !notes.length && !gl.length) return `<p class="empty">「${esc(S.query)}」は見つかりませんでした。言葉を短くするか、ひらがなで試してください。空白で区切ると、すべてを含む物を探します。</p>`;
  const sec = (title, n, inner, all) => n ? `<h2 class="h">${title} <small class="num">${n}件</small></h2>${all || ""}<div class="list">${inner}</div>` : "";
  return sec("用語", gl.length, gl.slice(0, 20).map(g => `<button class="row slim" data-act="refs" data-v="${esc(g.id)}" data-title="用語カード"><div class="row-main"><b>${esc(g.term)} <small>${esc(g.yomi)}</small></b><small>${esc(g.def)}</small></div>${CHEV}</button>`).join(""))
    + sec("まとめ表", notes.length, notes.slice(0, 20).map(({ c, subj }) => `<button class="row slim" data-act="openNote" data-subj="${esc(subj)}" data-v="${esc(c.id)}"><div class="row-main"><b>${esc(c.title)}</b><small>${esc(SUBJ[subj]?.name || "")}・${c.rows.length}行</small></div>${CHEV}</button>`).join(""))
    + sec("過去問", past.length, past.slice(0, 30).map(q => `<button class="row slim" data-act="refs" data-v="${esc(q.id)}" data-title="検索: ${esc(S.query)}"><div class="row-main"><b>第${q.exam}回 問題${q.no} <small>${esc(SUBJ[q.subj]?.name || "")}</small></b><small>${snippet(q.stem + " " + q.choices.join("／"), ws)}</small></div>${CHEV}</button>`).join(""),
      past.length > 1 ? `<button class="btn" data-act="refs" data-v="${esc(past.map(q => q.id).join(","))}" data-title="検索: ${esc(S.query)}">見つかった過去問 ${past.length}問をまとめて解く</button>` : "")
    + sec("一問一答", ox.length, ox.slice(0, 30).map(o => `<button class="row slim" data-act="refs" data-v="${esc(o.id)}" data-title="検索: ${esc(S.query)}"><div class="row-main"><small>${esc(SUBJ[o.id.split("-")[1]]?.name || "")}</small><span>${snippet(o.q, ws, 80)}</span></div>${CHEV}</button>`).join(""),
      ox.length > 1 ? `<button class="btn" data-act="refs" data-v="${esc(ox.map(o => o.id).join(","))}" data-title="検索: ${esc(S.query)}">見つかった一問一答 ${ox.length}問をまとめて解く</button>` : "");
}

// ---------- 分析 ----------
function predLine() {
  const data = { ...S.prog.pred }, live = pred();
  if (live?.ready && !countHold(live)) data[dayKey(now())] = [live.score, now()]; // 今日は今の予測を出す（出題数が分からない時は出さない）
  const ks = Object.keys(data).sort().slice(-30);
  if (ks.length < 2) return `<p class="empty">2日分の予測点がたまるとグラフが出ます。</p>`;
  const vs = ks.map(k => data[k][0]), pass = S.latest?.pass ?? null, total = 125; // 合格点が分からなければ線を引かない
  const ref = pass == null ? vs : [...vs, pass];
  const lo = Math.max(0, Math.min(...ref) - 10), hi = Math.min(total, Math.max(...ref) + 10);
  const W = 320, H = 150, x = i => 28 + i * (W - 40) / (ks.length - 1), y = v => 10 + (hi - v) * (H - 34) / (hi - lo);
  const pts = vs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const md = k => `${+k.slice(5, 7)}/${+k.slice(8)}`;
  return `<svg class="linechart" viewBox="0 0 ${W} ${H}" role="img" aria-label="予測点の移り変わり。最新 ${vs.at(-1)}点">
    ${pass == null ? "" : `<line x1="28" x2="${W - 12}" y1="${y(pass)}" y2="${y(pass)}" class="lc-pass"/><text x="${W - 12}" y="${y(pass) + 13}" class="lc-t" text-anchor="end">合格ライン ${pass}</text>`}
    <polyline points="${pts}" class="lc-line"/>
    ${vs.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${i === vs.length - 1 ? 4 : 2.5}" class="lc-dot"/>`).join("")}
    <text x="${x(vs.length - 1)}" y="${y(vs.at(-1)) - 9}" class="lc-v" text-anchor="end">${vs.at(-1)}点</text>
    <text x="28" y="${H - 4}" class="lc-t">${md(ks[0])}</text><text x="${W - 12}" y="${H - 4}" class="lc-t" text-anchor="end">${md(ks.at(-1))}</text>
    <text x="4" y="${y(hi) + 4}" class="lc-t">${hi}</text><text x="4" y="${y(lo) + 4}" class="lc-t">${lo}</text>
  </svg>`;
}

function viewBackup() {
  const r = S.bkParse, sa = standalone();
  return `<details class="note-fold bkbox" data-fold="bk" ${S.foldOpen?.bk ? "open" : ""}><summary>書き出しと読み込み</summary>
    <p class="fine">${esc(backupNote(sa))}</p>
    <div class="btnrow"><button class="btn small" data-act="bkDownload">ファイルに書き出す（.json）</button><button class="btn small" data-act="bkCopy">文字でコピー</button></div>
    <label class="label" for="bk-in">控えの読み込み</label><p class="fine">ファイルを選ぶか、控えの文字を貼り付けます。</p>
    <input type="file" id="bk-file" accept=".json,application/json,text/plain">
    <textarea id="bk-in" class="memo-in" rows="3" placeholder="控えの文字を貼り付け">${esc(S.bkText || "")}</textarea>
    <button class="btn small" data-act="bkPreview">中身を確認する</button>
    ${r ? r.ok ? `<p class="band note" id="bk-prev">問題 ${r.stats.q}件・学習日 ${r.stats.days}日・メモ ${r.stats.memos}件の控えです。</p>
      <div class="btnrow"><button class="btn small primary" data-act="bkApply" data-v="merge">今の記録に合わせる（おすすめ）</button><button class="btn small" data-act="bkApply" data-v="over">控えで上書きする</button></div>` : `<p class="band old" id="bk-prev">${esc(r.why)}</p>` : ""}
    ${lsGet(LS.backupPrev) ? `<button class="btn small" data-act="bkRollback">読み込む前の記録に戻す</button>` : ""}
    ${S.bkMsg ? `<p class="fine" role="status" id="bk-msg">${esc(S.bkMsg)}</p>` : ""}</details>`;
}
function viewStats() {
  const p = S.prog, t = now(), mp = myParts(), qs = S.past?.questions || [];
  const sum = studySummary(p, qs, t, mp);
  const wk = S.past && Object.keys(S.themes).length ? extractWeaknesses(p, qs, S.themes, S.tags, S.notes, mp, 6) : null;
  const days = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(t); d.setDate(d.getDate() - i); days.push([d, p.days[dayKey(+d)] || 0]); }
  const goal = sum.dailyTarget;
  const max = Math.max(goal, ...days.map(d => d[1]));
  const total = days.reduce((a, d) => a + d[1], 0);
  const flags = Object.entries(p.q).filter(([, e]) => e.flag).map(([id]) => id);
  const flagLabel = id => {
    const q = S.qById[id]; if (q) return `第${q.exam}回 問題${q.no}　${esc(q.stem.slice(0, 40))}…`;
    const o = S.oxById[id]; if (o) return `一問一答　${esc(o.q.slice(0, 40))}…`;
    const g = S.gById[id]; return g ? `用語　${esc(g.term)}` : esc(id);
  };
  const pr = pred();
  const syncText = syncMessage({ localOk: S.localOk, mode: S.mode, sync: S.sync, standalone: standalone() });
  const isDefaultDate = sum.examDate === DEFAULT_EXAM_DATE;
  const syncCls = !S.localOk ? "error" : S.mode === "user" ? S.sync : "local", syncWarn = ["error", "full", "slow"].includes(syncCls); // 困った時だけ上に出し、ふだんは控えの所に出す
  const syncLine = `<p class="sync ${syncCls}">${syncText}</p>`;
  return `<h1 class="title">分析</h1>
  ${syncWarn ? syncLine : ""}
  ${S.past ? viewPredict(pr) + viewSignals(pr) : ""}
  <section class="weakness-card" id="weakness-section">
    <div class="sec-head"><h2 class="card-h">${wk?.mode === "history" ? "弱点の単元" : "おすすめの単元"}</h2>${wk?.mode === "history" ? `<span class="badge plain num">${wk.historyCount}単元</span>` : ""}</div>
    <p class="fine">${wk?.mode === "history" ? "正答率が低い単元と、不正解が多い単元です" : "過去の試験でよく出た単元です"}</p>
    ${wk?.weakSubjects?.length ? `<div class="weak-subjs"><p class="label">正答率が低い科目</p><div class="chips">${wk.weakSubjects.slice(0, 4).map(s => `<button class="chip" data-act="startSubjWeak" data-v="${esc(s.id)}">${esc(s.name)} ${pct(s.accuracyRate)}</button>`).join("")}</div></div>` : ""}
    ${wk ? viewWeaknessItems(wk.items, "stats") : loadingPast()}
  </section>
  <h2 class="h" id="subject-progress">科目ごとの進み具合</h2>
  <div class="card subj-stats">
    ${figs([["解いた割合", pct(sum.attemptRate), `${sum.answered} / ${sum.total}問`], ["正答率", pct(sum.accuracyRate), `${sum.ok} / ${sum.answered}問`], ["今日の目安", `${sum.dailyTarget}問`, `残り${sum.leftForPace}日`]])}
    ${viewSubjectProgress(sum.subjects)}
    <p class="fine">バーは解いた問題の割合です。正答率が6割未満の科目は数字に色が付きます。科目を押すと、その科目の問題を始めます。</p>
  </div>
  <h2 class="h">予測点の移り変わり</h2>
  <div class="card">${predLine()}</div>
  <h2 class="h">模試の点数の履歴</h2>${viewExamHist(5)}
  ${viewMyNotes()}
  <h2 class="h">最近30日の解いた数 <small class="num">合計 ${total}問</small></h2>
  <div class="days" role="img" aria-label="最近30日の解いた数。合計${total}問">
    <div class="goal-line" style="bottom:${goal / max * 100}%"><span>目安 ${goal}</span></div>
    ${days.map(([d, n], i) => `<div class="day ${i === 29 ? "is-today" : ""}" title="${d.getMonth() + 1}/${d.getDate()} ${n}問"><span style="height:${n / max * 100}%"></span></div>`).join("")}
  </div>
  <div class="days-axis num"><span>${days[0][0].getMonth() + 1}/${days[0][0].getDate()}</span><span>今日</span></div>
  <h2 class="h">あとで見直す問題 <small class="num">${flags.length}</small></h2>
  ${flags.length ? `<button class="btn" data-act="refs" data-v="${esc(flags.join(","))}" data-title="あとで見直す問題">まとめて解く</button><ul class="flags">${flags.map(id => `<li><button data-act="refs" data-v="${esc(id)}" data-title="あとで見直す問題">${flagLabel(id)}</button></li>`).join("")}</ul>` : `<p class="empty">問題の画面の ☆ を押すと、ここに集まります。</p>`}
  <h2 class="h">設定</h2>
  <div class="setting"><span>試験日</span><div class="exam-editor-row"><input id="set-exam-date" class="select" type="date" value="${esc(sum.examDate)}" min="2025-01-01" max="2099-12-31"><button class="btn small primary" data-act="saveExamDate" data-src="set-exam-date">保存</button>${isDefaultDate ? "" : `<button class="btn small" data-act="resetExamDate">第39回に戻す</button>`}</div></div>
  <p class="fine">試験日はこの端末に保存され、記録の控えにも入ります。</p>
  <div class="setting"><span>受けるパート</span><div class="chips">${["A", "B", "C"].map(pt => `<button class="chip" data-act="part" data-v="${pt}" aria-pressed="${mp.includes(pt)}">パート${pt}</button>`).join("")}</div></div>
  <p class="fine">去年までにパート合格した人は、受けるパートだけを選ぶと、問題、今日の目安、模試がそのパートだけになります。</p>
  <div class="setting"><span>文字の大きさ</span><div class="seg">${["小", "中", "大", "特大"].map((l, i) => `<button data-act="font" data-v="${i}" aria-selected="${(p.settings.font ?? 1) === i}">${l}</button>`).join("")}</div></div>
  <div class="setting"><span>画面の明るさ</span><div class="seg">${LOOKS.map(([v, l]) => `<button data-act="look" data-v="${v}" aria-selected="${look === v}">${l}</button>`).join("")}</div></div>
  <p class="fine">「自動」は、スマホやパソコンのダークモードの設定に合わせます。選んだ明るさは、この端末だけに覚えます。</p>
  <div class="setting"><span>1日の目標</span><div class="seg"><button data-act="goalMode" data-v="auto" aria-selected="${!sum.manual}">自動 ${sum.autoDaily}問</button><button data-act="goalMode" data-v="manual" aria-selected="${sum.manual}">自分で決める</button></div></div>
  ${sum.manual ? `<div class="setting"><span></span><div class="stepper"><button data-act="goal" data-v="-5" aria-label="目標を5問減らす">−</button><b class="num">${p.settings.goal || 20}問</b><button data-act="goal" data-v="5" aria-label="目標を5問増やす">＋</button></div></div>` : ""}
  <h2 class="h">記録の控え</h2>
  ${syncWarn ? "" : syncLine}
  ${viewBackup()}
  <p class="fine">今の記録を文字で出して、コピーすることもできます。</p>
  <div class="io">
    <button class="btn" data-act="export">書き出す</button>
    ${S.exportText ? `<button class="btn" data-act="copy">コピーする</button>` : ""}
  </div>
  ${S.exportText ? `<label class="label" for="io-text">記録の文字</label><textarea id="io-text" rows="4" spellcheck="false" readonly>${esc(S.exportText)}</textarea>` : ""}
  <h2 class="h">記録を消す</h2>
  ${RO() ? `<p class="fine">このタブは見るだけなので消せません。</p><button class="btn" disabled>記録をすべて消す…</button>`
    : S.mode === "pending" ? `<p class="fine">記録を読み込んでいる間（最長10秒）は消せません。読み込みが終わると押せます。</p><button class="btn" disabled>記録をすべて消す…</button>`
    : S.confirmReset ? `<div class="confirm"><p>解いた回数・復習の予定・☆の印・メモ・読んだ印・予測点・日ごとの数・途中の答えを、すべての端末で消します。元に戻せません。</p><p class="fine">ほかの端末で、消したことがまだ届いていない間に答えた分も、届いた時に消えます。</p><div class="io"><button class="btn danger" data-act="reset">消す</button><button class="btn" data-act="resetCancel">やめる</button></div></div>`
    : `<button class="btn" data-act="resetAsk">記録をすべて消す…</button>`}
  <p class="fine">過去問は公益財団法人 社会福祉振興・試験センターが公表した問題です（第31回の一部は公開サイトの写し）。解説・一問一答・まとめ表・テーマ分けはこのアプリ独自のもので、試験センターとは関係ありません。</p>`;
}

// ---------- 解く画面 ----------
// 全員正解の問題は答えなくても正解（模試の未回答に数えない）
const allRight = it => it.t === "q" && S.qById[it.id]?.ans.length === 0;
function viewSession(s) {
  if (s.done) return viewResult(s);
  const it = s.items[s.i], e = S.prog.q[it.id];
  let timer = "";
  if (s.mode === "exam") {
    const rest = s.limit ? s.limit - (now() - s.start) : null;
    timer = `<span class="timer num ${rest != null && rest < 0 ? "over" : ""}" id="timer">${rest != null ? (rest < 0 ? "時間切れ" : "残り " + fmtTime(rest)) : fmtTime(now() - s.start)}</span>`;
  }
  const head = `<header class="sbar">
    <button class="sclose" data-act="close" aria-label="${S.stack.length > 1 ? "前の画面にもどる" : "中断する。途中まで保存します"}">${S.stack.length > 1 ? "もどる" : "中断"}</button>
    <div class="sprog"><span class="stitle">${esc(s.title)}</span><span class="sprog-n num"><b>${s.i + 1}</b> / ${s.items.length}</span>${timer}<span class="track"><span style="width:${(s.i + 1) / s.items.length * 100}%"></span></span></div>
    <span class="sbar-r"><button class="iconbtn" data-act="navSheet" aria-expanded="${!!S.navOpen}" aria-label="問題一覧" title="問題一覧（G）">${svg(ICO.list)}</button><button class="iconbtn star ${e?.flag ? "on" : ""}" data-act="flag" aria-pressed="${!!e?.flag}" aria-label="あとで見直す（☆）" title="あとで見直す（☆）">${svg('<path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>')}</button></span>
  </header>`;
  const sheet = S.navOpen ? `<div class="sheet-back" data-act="navSheet"></div><div class="sheet" role="dialog" aria-label="問題一覧">${navGrid(s)}<button class="btn" data-act="navSheet">閉じる${kbd("Esc")}</button></div>` : "";
  if (it.t === "g") return head + viewGItem(s, it) + sheet;
  const body = it.t === "ox" ? viewOxItem(s, it) : viewQ(s, it);
  const answered = s.ans[it.id] != null;
  const last = s.i === s.items.length - 1;
  const nested = S.stack.length > 1;
  const nextLabel = s.mode === "exam" ? (last ? "採点する" : "次へ") : !last ? "次へ" : nested ? "もとの画面にもどる" : "結果を見る";
  const canNext = answered || s.mode === "exam";
  const fresh = S.fresh === it.id ? "fresh" : "";
  const blankN = s.mode === "exam" && last ? s.items.filter(x => s.ans[x.id] == null && !allRight(x)).length : 0; // 結果の画面の「答えなかった問題」と同じ数え方
  const prev = s.i > 0 ? `<button class="btn prev" data-act="prev" aria-label="前の問題へ">${svg('<path d="m14 6-6 6 6 6"/>')}</button>` : "";
  // 一問一答の答える前は、カードの外に控えめな「前の問題へ」（カードの上はスワイプで答えるので置かない）
  if (it.t === "ox" && !answered) return head + `<div class="sbody ${fresh}" id="sbody">${body}<div class="qtools">${preUnsureBtn(it.id)}${s.i > 0 ? `<button class="toggle oxprev" data-act="prev">${svg(ICO.back)}前の問題へ</button>` : ""}</div></div><footer class="sfoot oxbtns">
      <button class="oxbtn x" data-act="ox" data-v="0" aria-label="×（間違い）">${svg('<path d="M6 6l12 12M18 6 6 18"/>', "oxi")}</button>
      <button class="oxbtn o" data-act="ox" data-v="1" aria-label="○（正しい）">${svg('<circle cx="12" cy="12" r="7.5"/>', "oxi")}</button></footer>${sheet}`;
  const foot = `<footer class="sfoot">
    ${prev}${canNext ? `<button class="btn primary next" data-act="next">${nextLabel}${blankN ? `<small class="btn-sub">未回答 ${blankN}問</small>` : ""}</button>` : `<p class="foot-hint">選択肢を押すと答え合わせをします</p>`}</footer>`;
  return head + `<div class="sbody ${fresh}" id="sbody">${body}</div>` + foot + sheet;
}

// 答えたあとの道具: 自信なし・メモ・履歴
function afterTools(s, id) {
  const e = S.prog.q[id], m = S.draft?.id === id ? S.draft.text : S.prog.memos?.[id]?.t || "";
  const hist = (e?.h || []).slice().reverse().map(v => { const d = new Date(histMs(v)); return `<li class="${v % 2 ? "ok" : "ng"}"><span>${v % 2 ? "○" : "×"}</span>${d.getMonth() + 1}/${d.getDate()}</li>`; }).join("");
  return `<div class="tools">
    <button class="toggle unsure" data-act="unsure" aria-pressed="${!!e?.u}"><span class="tick" aria-hidden="true"></span>自信がなかった${e?.u ? "<small>10分後に復習へ出します</small>" : ""}</button>
    <div class="hist"><p class="label">この問題の記録　${e?.n || 0}回中 ${e?.c || 0}回正解</p>${hist ? `<ol class="hlist">${hist}</ol>` : ""}</div>
    <label class="label" for="memo">自分のメモ</label>
    <textarea id="memo" class="memo-in" rows="2" maxlength="${MEMO_MAX}" placeholder="覚え方や、間違えた理由を自分の言葉で" data-id="${esc(id)}">${esc(m)}</textarea>
  </div>`;
}

function viewAI(q) {
  AI.ensure();
  if (!AI.fn || AI.off) return "";
  const a = S.ai?.qid === q.id ? S.ai : null;
  if (!a) return `<button class="btn ai-btn" data-act="ai" data-v="first">${svg('<path d="M12 3v3M5 8l2 2M19 8l-2 2"/><rect x="5" y="10" width="14" height="10" rx="4"/><path d="M9.5 15h.01M14.5 15h.01"/>')}AI先生に聞く</button>`;
  return `<section class="ai" aria-live="polite"><p class="ai-note">AIの説明です。内容は確認していません。公式の正答と解説を優先してください。</p>
    ${a.log.map((x, i) => `<div class="ai-turn"><p class="label">${esc(x.label)}</p><p class="ai-out" ${i === a.log.length - 1 ? 'id="ai-cur"' : ""}>${esc(x.text) || (a.busy && i === a.log.length - 1 ? "考え中…" : "")}</p></div>`).join("")}
    ${a.err ? `<p class="band old">${esc(a.err)}</p>` : ""}
    ${a.busy ? `<button class="btn small" data-act="aiStop">止める</button>`
      : !a.turns.length ? `<button class="btn small" data-act="ai" data-v="first">もう一度聞く</button>`
      : `<div class="chips">${Object.entries(AI_FOLLOW).map(([k, [l]]) => `<button class="chip" data-act="ai" data-v="${k}">${l}</button>`).join("")}</div>`}
  </section>`;
}

// 答える前に「自信なし」を付けておくボタン（過去問と一問一答で共用）
const preUnsureBtn = id => `<button class="toggle unsure-pre" data-act="preUnsure" aria-pressed="${S.preUnsure === id}"><span class="tick" aria-hidden="true"></span>自信なしで答える${kbd("U")}</button>`;
// 関連の行（過去問と一問一答で共用）。表は覗き見で開いて問題に戻れる。用語はその場で開く
const noteRow = n => `<button class="row slim" data-act="peek" data-subj="${esc(n.subj)}" data-v="${esc(n.id)}"><div class="row-main"><small>まとめ表</small><b class="ja">${wbr(n.title)}</b></div>${CHEV}</button>`;
const termRow = g => `<details class="gpeek" data-fold="g:${esc(g.id)}" ${S.foldOpen?.["g:" + g.id] ? "open" : ""}><summary><div class="row-main"><small>用語</small><b class="ja">${wbr(g.term)}</b></div>${CHEV}</summary><div class="gpeek-body"><p>${ja(g.def)}</p>${g.hint ? `<p class="fine">${ja(g.hint)}</p>` : ""}</div></details>`;
function viewRelated(q) {
  const ox = (S.oxRef[q.id] || []).filter(id => S.oxById[id]);
  const notes = S.noteRef[q.id] || [];
  const th = (S.tags[q.id] || [])[0], same = th ? (S.themeQs[th] || []).filter(id => id !== q.id) : [];
  const pickSame = same.slice().sort((a, b) => S.qById[b].exam - S.qById[a].exam).slice(0, 3);
  const terms = (S.gRef[q.id] || []).map(id => S.gById[id]).filter(Boolean).slice(0, 5);
  if (!ox.length && !notes.length && !same.length && !terms.length) return "";
  const kinds = [notes.length && "まとめ表", terms.length && "用語", ox.length && "一問一答", same.length && "同じテーマの過去問"].filter(Boolean).join("、");
  return `<details class="more" data-fold="rel" ${S.foldOpen?.rel ? "open" : ""}><summary><span class="row-main"><b>関連</b><small>${kinds}</small></span>${CHEV}</summary><div class="related">
    ${notes.map(noteRow).join("")}
    ${terms.map(termRow).join("")}
    ${ox.length ? `<button class="row slim" data-act="refs" data-v="${esc(ox.join(","))}" data-title="関係する一問一答" data-nested="1"><div class="row-main"><small>一問一答</small><b>${ox.length}問を解く</b></div>${CHEV}</button>` : ""}
    ${same.length ? `<p class="label">同じテーマの過去問「${esc(S.themeById[th]?.name || "")}」</p>
      ${pickSame.map(id => { const x = S.qById[id], e = S.prog.q[id]; return `<button class="row slim" data-act="refs" data-v="${esc(id)}" data-title="同じテーマの過去問" data-nested="1"><div class="row-main"><small>第${x.exam}回 問題${x.no}${e?.n ? (lastOk(e) ? "・前回○" : "・前回×") : ""}</small><span>${esc(x.stem.slice(0, 44))}${x.stem.length > 44 ? "…" : ""}</span></div>${CHEV}</button>`; }).join("")}
      ${same.length > 3 ? `<button class="btn small" data-act="refs" data-v="${esc(same.join(","))}" data-title="${esc(S.themeById[th]?.name || "同じテーマ")}" data-nested="1">同じテーマをまとめて解く（${same.length}問）</button>` : ""}` : ""}
  </div></details>`;
}

function viewQ(s, it) {
  const q = S.qById[it.id];
  if (!q) return `<p class="empty">この問題は見つかりませんでした（${esc(it.id)}）。</p>`;
  const ex = S.past.exams.find(x => x.exam === q.exam);
  const chosen = s.ans[q.id];
  const reveal = s.mode !== "exam" && chosen != null;
  const exp = reveal ? loadExp(q.subj) : null;
  const x = exp ? exp[q.id] : null;
  const cs = q.case ? S.caseById[q.case] : null;
  const choices = q.choices.map((c, i) => {
    const no = i + 1, right = q.ans.length === 0 || q.ans.includes(no), mine = chosen === no;
    const cls = reveal ? (right ? "right" : mine ? "wrong" : "") : mine ? "picked" : "";
    const mark = reveal ? (right ? '<span class="mk ok">○ 正答</span>' : mine ? '<span class="mk ng">× 選んだ答え</span>' : "") : "";
    const w = reveal && Array.isArray(x?.why) && typeof x.why[i] === "string" && x.why[i] ? `<span class="why">${ja(x.why[i])}</span>` : "", k = `${q.id}:${no}`; // why が配列でない解説は出さない
    // 正答と選んだ答えの解説は開いたまま。ほかはたたんで、タップで開く（開いた物は描き直しても閉じない）
    const why = !w || right || mine ? w : `<details class="note-fold why-fold" data-why="${esc(k)}" ${S.whyOpen[k] ? "open" : ""}><summary>解説を見る</summary>${w}</details>`;
    const t = reveal ? "div" : "span", inner = `<span class="cno num">${no}</span><${t} class="ctext">${c ? ja(c) : `図の ${no}`}${mark}${why}</${t}>`; // details は span の中にも入れられない
    // 答えた後は押せないので div（button の中に details は入れられない）
    const el = !reveal && (s.elim?.[q.id] || []).includes(no);
    return reveal ? `<li><div class="choice ${cls} ${mine ? "mine" : ""}">${inner}</div></li>`
      : `<li class="choice-row ${cls} ${el ? "elim" : ""}"><button class="choice ${cls} ${mine ? "mine" : ""}" data-act="choose" data-v="${no}" aria-pressed="${mine}">
      ${inner}</button><button class="elim-btn" data-act="elim" data-v="${no}" aria-pressed="${el}" aria-label="選択肢${no}を${el ? "戻す" : "消す"}" title="選択肢${no}を${el ? "戻す" : "消す"}（Shift+${no}）">${svg(el ? ICO.again : ICO.x)}</button></li>`;
  }).join("");
  let fb = "";
  if (reveal) {
    const ok = isCorrect(q, chosen);
    // 正誤 → 正しい答え → 要点を、1つの面にこの順で出す
    const ans = q.ans.length ? `<div class="ans"><p class="label">正しい答え${q.ans.length > 1 ? "（どちらも正解）" : ""}</p>${q.ans.map(n => `<p class="ans-t"><span class="cno num">${n}</span><b>${q.choices[n - 1] ? ja(q.choices[n - 1]) : `図の ${n}`}</b></p>`).join("")}</div>` : "";
    fb = `<section class="judge" aria-label="答え合わせ"><div class="verdict ${ok ? "ok" : "ng"}" role="status"><span class="sym" aria-hidden="true">${ok ? "○" : "×"}</span><b>${ok ? "正解" : "不正解"}</b>${!q.ans.length ? "<span>全員正解の問題です</span>" : ok ? "" : `<span class="picked-no">選んだ答え ${chosen}</span>`}</div>
      ${ans}${exp === undefined ? `<p class="fine core">解説を読み込み中…</p>` : x ? (x.point ? `<div class="exp core"><p class="point"><span class="label">要点</span>${ja(x.point)}</p></div>` : "")
        : Load.expFailed.has(q.subj) ? `<div class="core"><p class="fine">解説を読み込めませんでした。電波の良い所で、もう一度読み込んでください。</p><button class="btn small" data-act="retryLoad">もう一度読み込む</button></div>` : `<p class="fine core">この問題の解説は準備中です。</p>`}</section>
      ${q.note ? `<p class="band note">${esc(q.note)}</p>` : ""}
      ${x?.outdated ? `<p class="band old">法改正などで、今は扱いが変わっています。</p>` : ""}
      ${x?.memo ? `<div class="exp"><p class="memo"><span class="label">覚え方と関連</span>${ja(x.memo)}</p></div>` : ""}
      ${viewAI(q)}${viewRelated(q)}${afterTools(s, q.id)}
      <p class="fine">解説はこのアプリ独自のもので、試験センターとは関係ありません。</p>`;
  }
  // 消すボタンの列は、スマホでは切りかえを入れた時だけ出す（本文を広く使う）。幅の広い画面では常に出す
  const struck = s.elim?.[q.id]?.length && !S.elimCol;
  const tools = reveal ? "" : `${struck ? `<button class="toggle elim-back" data-act="elimClear">${svg(ICO.again)}消した選択肢を戻す</button>` : ""}<div class="qtools">${s.mode === "exam" ? "" : preUnsureBtn(q.id)}<button class="toggle elim-mode" data-act="elimMode" aria-pressed="${S.elimCol}">${svg(ICO.x)}選択肢を消す</button></div>`;
  return `<div class="qpane ${reveal ? "revealed" : ""} ${S.elimCol ? "elim-on" : ""}"><div class="qleft"><p class="src">第${q.exam}回 問題${q.no}（${esc(ex?.year || "")}）<span>${SUBJ[q.subj]?.name || ""}</span></p>
    ${q.src === "unofficial" ? `<p class="fine">この問題は試験センターの資料が見つからず、公開サイト2か所の写しを照らし合わせて収録しました。原文と細かな違いがあるかもしれません。</p>` : ""}
    ${cs ? `<details class="case" ${S.qById[s.items[s.i - 1]?.id]?.case === q.case ? "" : "open"}><summary>事例を読む</summary><div class="case-text">${ja(cs.text)}</div>${cs.fig ? `<img src="${esc(cs.fig)}" alt="事例の図">` : ""}<button class="textlink case-close" data-act="caseClose">事例をたたむ</button></details>` : ""}
    <p class="stem">${ja(q.stem)}</p>
    ${q.fig ? `<img class="fig" src="${esc(q.fig)}" alt="問題${q.no}の図">` : ""}
    ${reveal ? `<p class="label why-h">選択肢ごとの解説</p>` : ""}<ol class="choices">${choices}</ol>${tools}</div>${fb ? `<div class="qright">${fb}</div>` : `<div class="qright qright-empty">${navGrid(s)}</div>`}</div>`;
}
// 問題番号ナビ（右ペインとボトムシートで共用）
function navGrid(s) {
  const f = S.navFilter || "all", list = navItems(s, S.prog, f);
  return `<section class="qnav" aria-label="問題一覧"><p class="card-h">問題一覧 <small class="num">${s.items.length}問</small></p>
    <div class="chips">${[["all", "すべて"], ["blank", "未回答"], ["flag", "見直す"], ["wrong", "不正解"]].map(([v, l]) => `<button class="chip" data-act="navFilter" data-v="${v}" aria-pressed="${f === v}">${l}</button>`).join("")}</div>
    <div class="qgrid">${list.map(x => `<button class="qcell ${x.i === s.i ? "cur" : ""} ${x.blank ? "blank" : "done"} ${x.flag ? "flag" : ""} ${x.wrong ? "wrong" : ""}" data-act="jump" data-v="${x.i}" aria-label="${x.i + 1}問目${x.blank ? "（未回答）" : ""}">${x.i + 1}</button>`).join("") || `<p class="fine">該当する問題はありません。</p>`}</div>
    <form class="qjump" data-act-form="jump"><label class="label">番号へ移動 <input class="input" type="number" min="1" max="${s.items.length}" inputmode="numeric"></label><button type="button" class="btn small" data-act="jumpTo">移動</button></form></section>`;
}

function viewOxItem(s, it) {
  const o = S.oxById[it.id];
  if (!o) return `<p class="empty">この問題は見つかりませんでした。</p>`;
  const chosen = s.ans[o.id], reveal = chosen != null, ok = reveal && chosen === o.a;
  const head = `<p class="src">一問一答<span>${SUBJ[subjOf(o.id)]?.name || ""}${o.tag ? `・${esc(o.tag)}` : ""}</span></p>
    <div class="oxcard ${reveal ? (ok ? "ok" : "ng") : ""}" id="oxcard"><p class="oxq">${ja(o.q)}</p>${o.refs.length ? `<span class="freq">過去${o.refs.length}回出題</span>` : ""}</div>`;
  if (!reveal) return `${head}<p class="fine oxhint ja">${wbr("下のボタンか、左右のスワイプで答えます。")}</p>`;
  // 正誤 → 解説 → 試験のコツ を1つの面に、その下に関連。カードは答える前と同じ形と位置のまま
  const refs = o.refs.filter(id => S.qById[id]), rel = oxRelated(o, S.noteRef, S.gRef, S.gById);
  const rows = rel.notes.map(noteRow).join("") + rel.terms.map(termRow).join("")
    + (refs.length ? `<button class="row slim" data-act="refs" data-v="${esc(refs.join(","))}" data-title="一問一答の元の過去問" data-nested="1"><div class="row-main"><small>元の過去問</small><b>${refs.length}問を解く</b></div>${CHEV}</button>` : "");
  return `${head}<section class="judge oxjudge" aria-label="答え合わせ"><div class="verdict ${ok ? "ok" : "ng"}" role="status"><span class="sym" aria-hidden="true">${ok ? "○" : "×"}</span><b>${ok ? "正解" : "不正解"}</b><span>答えは ${o.a ? "○" : "×"}</span></div>
      ${o.exp ? `<div class="oxsec"><h2>解説</h2><p>${ja(o.exp)}</p></div>` : ""}
      ${o.tip ? `<div class="oxsec oxtip"><h2>試験のコツ・ひっかけ</h2><p>${ja(o.tip)}</p></div>` : ""}</section>
    ${rows ? `<section class="card oxrel" aria-label="関連"><h2>関連</h2><div class="related">${rows}</div></section>` : ""}${afterTools(s, o.id)}`;
}

function partBlocks(parts, mini) {
  return `<div class="parts3">${Object.entries(parts).map(([pt, r]) => `<div class="pp ${mini || r.passed == null ? "" : r.passed ? "ok" : "ng"}">
    <span class="pp-name">パート${pt}</span><b class="num">${r.score}<small>/${r.total}</small></b>
    <span class="pp-line">${r.official ? "基準" : "目安"} ${r.line == null ? "—" : `${Math.ceil(r.line)}点〜`}</span>
    <span class="pp-s">点数 ${mark(r.reach, "届いた", "届かない")}</span>
    <span class="pp-s">全群 ${r.allGroups ? '<span class="ok-t">得点あり</span>' : `<span class="ng-t">0点の群 ${r.zero.length || "欠け"}</span>`}</span>
    ${mini ? "" : `<span class="pp-v">${r.passed == null ? "判定保留" : r.passed ? "○ パート合格の水準" : "× パート合格に届かない"}</span>`}</div>`).join("")}</div>`;
}

function viewResult(s) {
  const qs = s.items.filter(it => it.t === "q").map(it => S.qById[it.id]).filter(Boolean);
  let right = 0;
  for (const it of s.items) {
    const a = s.ans[it.id];
    if (a == null) continue;
    if (itemOk(it, a)) right++;
  }
  const wrongIds = s.items.filter(it => s.ans[it.id] != null && !itemOk(it, s.ans[it.id])).map(it => it.id);
  const blank = s.mode === "exam" ? s.items.filter(it => s.ans[it.id] == null && !allRight(it)).map(it => it.id) : [];
  let examBlock = "";
  if (s.mode === "exam" && s.lost) examBlock = `<div class="exam-result"><p class="label">${esc(s.title)}</p><p class="verdict-line"><b>結果を復元できません</b></p>
      <p class="fine">この答案はもう採点してあります。最初の結果の控えをこの端末から読めなかったので、点は出しません。解いた回数は1回だけ数えています。</p></div>`;
  else if (s.mode === "exam") {
    const exam = s.exam ?? S.qById[s.items[0]?.id]?.exam ?? S.latest?.exam ?? 38; // 前の版の束には exam が無い
    const full = !s.mini && (s.partsOf === "ABC" || (!s.partsOf && qs.length >= EXPECTED.ABC - 2)), base = s.basePass ?? S.past?.exams.find(e => e.exam === exam)?.pass ?? s.pass;
    const r = scoreExam(qs, s.ans, full ? s.pass : null, full ? 11 : s.need, full ? EXPECTED.ABC : qs.length); // ミニ模試とパートだけの束は全体の合否を出さない
    const parts = scoreParts(qs, s.ans, exam, base, s.mini);
    const line = full ? s.pass : s.mini ? s.line : null;
    const v = Math.min(1, r.score / r.total), l = line == null ? null : line / r.total;
    const missing = full ? EXPECTED.ABC - qs.length : 0;
    examBlock = `<div class="exam-result ${r.passed === true ? "ok" : r.passed === false ? "ng" : ""}">
      ${full && r.passed != null ? `<div class="verdict ${r.passed ? "ok" : "ng"}"><span class="sym" aria-hidden="true">${r.passed ? "○" : "×"}</span><b>${r.passed ? "合格の水準です" : "合格の水準に届いていません"}</b></div>` : ""}
      <p class="label">${esc(s.title)}・かかった時間 <span class="num">${fmtTime(s.end - s.start)}</span>${s.limit ? `（制限 ${Math.round(s.limit / 60e3)}分）` : ""}</p>
      <p class="big num">${r.score}<small> / ${r.total}点</small></p>
      ${line != null ? `<div class="scorebar"><span class="sv ${r.score < line ? "ng" : "ok"}" style="width:${(v * 100).toFixed(1)}%"></span><span class="sl" style="left:${(l * 100).toFixed(1)}%"><i>${s.mini ? "目安" : "合格点"} ${line}</i></span></div>` : ""}
      ${full ? (r.passed == null ? `<p class="verdict-line"><b>判定保留</b></p><p class="fine">${r.hold ? `この回は収録が${missing}問欠けているので` : "この回の合格点が分からないので"}、合否は出しません（収録分 ${r.total}問で ${r.score}点）。</p>`
          : `<p class="fine">点数ライン ${mark(r.reach, "届いた", "届かない")}・11科目群すべてで得点 ${mark(r.allGroups, "あり", "0点の群あり")}</p>
`)
        : s.mini ? `<p class="fine">ミニ模試は問題が少ないので合否は出しません。基準点を出題数で縮めた目安 ${line ?? "—"}点と比べてください。</p>`
        : `<p class="fine">パートごとに判定します（B と C は別々）。</p>`}
      ${r.zero.length ? `<p class="warnbox">${svg('<path d="M12 4 2 20h20z"/><path d="M12 10v4M12 17v.5"/>')}<span>得点0の科目群: ${r.zero.map(esc).join("、")}。本番では1群でも0点だと不合格です。</span></p>` : ""}
      ${full && r.passed === false ? `<p class="label">総合で届かない時のパート合格</p>` : ""}
      ${(full && r.passed !== true) || !full ? partBlocks(parts, s.mini) : ""}
      <p class="fine">${OFFICIAL_PART_LINES[exam] && !s.mini ? `パートの基準点は第${exam}回の公式（A ${OFFICIAL_PART_LINES[exam].A}・B ${OFFICIAL_PART_LINES[exam].B}・C ${OFFICIAL_PART_LINES[exam].C}点）。` : "パートの線は、第38回の公式の基準点の比で、この回の合格点を分けた目安です。"}</p>
      <table class="gtable"><tbody>${r.groups.map(g => `<tr class="${g.score === 0 ? "zero" : ""}"><td>${esc(GSHORT[g.group])}<small> パート${g.part}</small></td><td class="gbar">${bar(g.score / g.total)}</td><td class="num">${g.score}/${g.total}</td></tr>`).join("")}</tbody></table>
      ${blank.length ? `<p class="fine">答えなかった問題 ${blank.length}問は0点として数えました。</p>` : ""}
    </div>`;
  }
  // 復習完了時のおすすめまとめ表（今回間違えた問題に関係する表を優先し、無ければ全体の最弱点単元の表）
  let recNote = null, recThemeId = "", recThemeName = "";
  const noteCount = new Map();
  for (const id of wrongIds.flatMap(id => S.oxById[id]?.refs || [id])) { // 一問一答は、元の過去問から表をたどる
    for (const nr of S.noteRef[id] || []) {
      const k = `${nr.subj}:${nr.id}`;
      const curN = noteCount.get(k) || { ...nr, hits: 0, qid: id };
      curN.hits++; noteCount.set(k, curN);
    }
  }
  if (noteCount.size) {
    recNote = [...noteCount.values()].sort((a, b) => b.hits - a.hits)[0];
    recThemeId = (S.tags[recNote.qid] || [])[0] || "";
    recThemeName = S.themeById[recThemeId]?.name || recNote.title;
  } else if (S.past && Object.keys(S.themes).length) {
    const topW = extractWeaknesses(S.prog, S.past.questions, S.themes, S.tags, S.notes, myParts(), 1).items[0];
    if (topW?.note) { recNote = topW.note; recThemeId = topW.themeId; recThemeName = topW.themeName; }
  }
  const sum = studySummary(S.prog, S.past?.questions || [], now(), myParts());
  const again = s.lost ? [] : [...wrongIds, ...blank], reached = sum.todayDone >= sum.dailyTarget;
  const isOx = s.items.every(it => it.t === "ox"), ol = S.oxLast || { subj: "", state: "smart" };
  const oxNext = isOx ? `<button class="btn ${again.length ? "tonal" : "primary"}" data-act="oxNext">次の一問一答を続ける<small class="btn-sub">${ol.subj ? esc(SUBJ[ol.subj].name) : "全科目"}・${OX_STATES.find(x => x[0] === ol.state)[1]}</small></button>` : "";
  const noteAct = recNote && `data-act="resultOpenNote" data-subj="${esc(recNote.subj)}" data-v="${esc(recNote.id)}" data-theme="${esc(recThemeId)}"`;
  const noteName = recNote && `${esc(recNote.title)}（${esc(SUBJ[recNote.subj]?.name || "")}）`;
  return `<header class="sbar"><span></span><div class="sprog"><b class="stitle">${esc(s.title)}</b></div><span></span></header>
  <div class="sbody ${S.fresh === "result" ? "fresh" : ""}">
    ${examBlock || `<section class="result">
      <p class="result-score num"><b>${right}</b>/ ${s.items.length}問 正解</p>${s.items.length && right === s.items.length ? `<p class="ok-note">全問正解です</p>` : ""}
      <div class="fr-head"><p class="label">今日の目安</p><p class="fr-goal num"><b>${sum.todayDone}</b>/ ${sum.dailyTarget}問</p></div>
      <div class="meter" role="img" aria-label="今日の目安 ${sum.todayDone} / ${sum.dailyTarget}問"><span style="width:${Math.round(sum.todayRate * 100)}%"></span></div>
      ${reached ? `<p class="ok-note">${svg(ICO.done)}今日の目安に届きました</p>` : ""}</section>`}
    <section class="next-actions">
      <h2 class="card-h">このあと</h2>
      ${again.length ? `<button class="btn primary" data-act="retryWrong" data-v="${esc(again.join(","))}"><span class="num">間違えた${again.length}問を解き直す</span><small class="btn-sub">解説つき</small></button>` : ""}
      ${oxNext}
      ${recNote && !again.length && !isOx ? `<button class="btn primary" ${noteAct}>弱点のまとめ表を見る<small class="btn-sub">${noteName}</small></button>` : ""}
      <div class="lrows">
        ${recNote && (again.length || isOx) ? `<button class="lrow" ${noteAct}><span class="lrow-t">弱点のまとめ表を見る<small>${noteName}</small></span>${CHEV}</button>` : ""}
        ${S.past ? `<button class="lrow" data-act="nextFocusReview" data-n="10"><span class="lrow-t">${isOx ? "過去問を10問解く<small>今日の学習へ進む</small>" : "次の10問へ<small>今日の学習を続ける</small>"}</span>${CHEV}</button>` : ""}
        <button class="lrow" data-act="again"><span class="lrow-t">同じ問題をもう一度</span>${CHEV}</button>
      </div>
    </section>
  </div>
  <footer class="sfoot"><button class="btn ${again.length || recNote || isOx ? "" : "primary"} next" data-act="close">${S.stack.length > 1 ? "もとの画面にもどる" : "とじる"}</button></footer>`;
}

const fmtTime = ms => { const t = Math.floor(Math.abs(ms) / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
function scrollSolveTop() { const el = document.getElementById("solve"); if (el) el.scrollTop = 0; }

// ===================== 操作 =====================
const cur = () => S.stack[S.stack.length - 1];

// 今日の予測点: 合わせた後の記録で決める（変わった時だけ書く。当日の表示と翌日以降の線で同じ値になる）
function notePred() {
  if (RO()) return;
  const k = dayKey(now()), v = predEntry(S.prog.pred[k], pred(), now());
  if (v) edit(m => { m.pred[k] = v; });
}
// メモの下書き: 入力の時だけ更新し、離れる時・隠れる時・0.5秒止まった時に確定する
let memoTimer = 0;
function commitDraft() {
  clearTimeout(memoTimer);
  const d = S.draft;
  if (!d) return;
  S.draft = null;
  const t = memoToCommit(d, S.prog.memos?.[d.id]?.t);
  if (t != null) edit(m => setMemo(m, d.id, t, now(), S.prog.memos?.[d.id]?.at), d.g); // 消された前の世代の下書きは書かない
}

function answer(value) {
  const s = cur();
  if (!s || s.done) return; // スワイプの途中に答案が閉じた時など
  if (RO()) { toast(RO_MSG); return; }
  const it = s.items[s.i];
  if (s.mode === "exam") { s.ans[it.id] = value; saveSess(); render(); return; }
  if (s.ans[it.id] != null) return;
  const ok = itemOk(it, value);
  const pre = S.preUnsure === it.id; S.preUnsure = null;
  if (!edit(m => recordAnswer(m, it.id, ok, now(), S.prog.q[it.id], pre ? { unsure: true } : null), s.g)) return; // 答案の世代と書く先の世代がちがえば受け付けない
  s.ans[it.id] = value; S.whyOpen = {};
  if (it.t === "g") { answeredAt = 0; saveSess(); next(); return; } // 用語カードはすぐ次へ
  if (it.t === "q") notePred();
  answeredAt = performance.now();
  try { navigator.vibrate?.(ok ? 12 : [24, 60, 24]); } catch {}
  S.fresh = it.id;
  saveSess(); render(); showVerdict();
}
// 答えた直後に、正誤・正しい答え・要点の面を、上の帯と下の帯の間に入れる。もう入っている時は動かさない。面が長い時は上端だけ合わせる
let verdictAt = null; // 解説がまだ届いていない問題と、その時の送り位置
function showVerdict() {
  const el = document.getElementById("solve"), v = el.querySelector(".judge") || el.querySelector(".verdict");
  if (!v) return;
  const top = v.getBoundingClientRect().top, end = (v.matches(".judge") ? v : el.querySelector(".exp") || v).getBoundingClientRect().bottom;
  const from = el.querySelector(".sbar").getBoundingClientRect().bottom, to = el.querySelector(".sfoot").getBoundingClientRect().top;
  if (top < from || end > to) el.scrollTop += top - from - 10;
  const s = cur(), q = S.qById[s?.items[s.i].id];
  verdictAt = q && S.exp[q.subj] === undefined ? { id: q.id, subj: q.subj, y: el.scrollTop } : null;
}
// 答えた直後の問題の解説が届いて面が伸びた、その1回だけ合わせ直す。自分で送った後や、次の問題へ進んだ後は動かさない
function recheckVerdict(subj) {
  const at = verdictAt, s = cur();
  if (at?.subj !== subj) return;
  verdictAt = null;
  if (s && !s.done && !S.peek && s.items[s.i].id === at.id && Math.abs(document.getElementById("solve").scrollTop - at.y) < 2) showVerdict();
}
let answeredAt = 0;

function leaveItem() { S.ai?.ctl?.abort(); S.ai = null; commitDraft(); }
// 模試は採点の時に、最後に選んだ答えを1回だけ記録へ入れる（途中で答えを変えても成績と記録が合う）
// 採点済みの答案IDは端末の記録に持つので、別のタブで同じ答案を採点しても2回目は数えない（読み直しと同じ流れの中で確かめる）
// 2回目の採点（同じ答案ID）は数えず、最初に確定した答えと時間を出す（端末の控え kaigo-exdone-v1）
function recordExam(s) {
  let k = 0;
  if (!edit((d, mine) => { k = finalizeExam(d, s, S.qById, now(), S.prog.q, mine.ex); if (k != null) addExamHist(d, examHistEntry(s, S.qById, now())); }, s.g)) return;
  const sid = examId(s), done = objOf(lsGet(LS.exDone));
  if (k == null) { replayExam(s, done[sid]); return; }
  const m = { ...done, [sid]: examSnap(s) };
  lsSet(LS.exDone, Object.fromEntries(Object.entries(m).sort((a, b) => (b[1]?.[1] || 0) - (a[1]?.[1] || 0)).slice(0, EX_MAX)));
  if (k) notePred();
}

function next() {
  if (performance.now() - answeredAt < 450) return; // 答えた直後の2度押しで解説を飛ばさない
  const s = cur();
  leaveItem();
  if (s.i < s.items.length - 1) s.i++;
  else if (S.stack.length > 1 && s.mode !== "exam") { A.close(); return; }
  else { s.done = true; s.end = now(); S.fresh = "result"; if (s.mode === "exam") recordExam(s); Sync.flush(); }
  saveSess(); render(); scrollSolveTop();
}
function prev() { const s = cur(); if (s && !s.done && s.i > 0) { leaveItem(); s.i--; saveSess(); render(); scrollSolveTop(); } }

async function askTeacher(kind) {
  const s = cur(), it = s?.items[s.i], q = it && S.qById[it.id];
  if (!q || !AI.fn) return;
  if (S.ai?.qid !== q.id) S.ai = { qid: q.id, turns: [], log: [], busy: false, err: "" };
  const a = S.ai;
  if (a.busy) return;
  if (!a.turns.length) kind = "first"; // 最初の答えが無いまま続きを聞かない（問題文を毎回渡す）
  const label = kind === "first" ? "AI先生の説明" : AI_FOLLOW[kind][0];
  const msg = kind === "first" ? aiFirstPrompt(q, S.exp[q.subj]?.[q.id], s.ans[q.id], q.case ? S.caseById[q.case] : null, SUBJ[q.subj].name) : AI_FOLLOW[kind][1];
  const turns = [...a.turns, { role: "user", content: msg }];
  a.log.push({ label, text: "" }); a.busy = true; a.err = ""; a.ctl = new AbortController();
  render();
  const entry = a.log[a.log.length - 1];
  const r = await askAI(AI.fn, turns, { signal: a.ctl.signal, onText: ({ text }) => { entry.text = text; const el = document.getElementById("ai-cur"); if (el && S.ai === a) el.textContent = text; } });
  a.busy = false;
  if (r.error) {
    // 止めた・途切れた時は、最後に届いた文を残す（ことわられた時だけ消す）
    entry.text = aiKeepText(r.error, r.text, entry.text);
    if (r.error === "hide") { AI.off = true; S.ai = null; }
    else if (r.error === "wait") a.err = "いまは混み合っています。少し時間をおいてから、もう一度押してください。";
    else if (r.error === "refused") a.err = "この内容にはAI先生が答えられませんでした。";
    else if (r.error === "login") a.err = "もう一度ログインしてから使ってください。";
    else if (r.error === "retry") a.err = "うまく答えが返りませんでした。もう一度押してください。";
    if (!entry.text && a.log.length) a.log.pop();
  } else {
    entry.text = r.text;
    a.turns = [...turns, { role: "assistant", content: r.text }];
    if (r.truncated) a.err = "答えが長すぎて途中で切れました。";
  }
  if (S.ai === a || AI.off) keepScroll(render);
}

function examSession(exam, part) {
  const ex = S.past.exams.find(x => x.exam === exam);
  const all = S.past.questions.filter(q => q.exam === exam).sort((a, b) => a.no - b.no);
  const qs = all.filter(q => part.includes(SUBJ[q.subj].part));
  const full = part === "ABC";
  const min = full ? PART_TIME.A + PART_TIME.BC : part === "A" ? PART_TIME.A : PART_TIME[part === "BC" ? "BC" : part];
  const need = [...part].reduce((a, pt) => a + PART_GROUPS[pt].length, 0); // 予定の群の数（読めた問題からではなく）
  const name = full ? "通し" : part === "A" ? "午前 Aパート" : `午後 ${part === "BC" ? "B・C" : part}パート`;
  startSession(`第${exam}回 ${name}`, asItems(qs.map(q => q.id)), { mode: "exam", limit: min * 60e3, pass: full ? ex?.pass ?? null : null, need, partsOf: part, exam, basePass: ex?.pass ?? null });
}

function miniSession() {
  const counts = Object.fromEntries(Object.entries(S.counts).filter(([g]) => myParts().includes(groupPart(g))));
  const alloc = allocate(counts, MINI.n);
  const ids = [];
  for (const [g, k] of Object.entries(alloc)) {
    const pool = S.past.questions.filter(q => SUBJ[q.subj].group === +g); // 事例の問題は事例の文も一緒に出る
    const fresh = pool.filter(q => !(S.prog.q[q.id]?.n > 0));
    ids.push(...shuffle(fresh.length >= k ? fresh : pool).slice(0, k).map(q => q.id));
  }
  const qsN = ids.length, n = {};
  for (const id of ids) { const pt = SUBJ[S.qById[id].subj].part; n[pt] = (n[pt] || 0) + 1; }
  const line = miniLine(S.latest?.exam ?? 38, S.latest?.pass ?? null, n); // 選んだパートに合わせた目安
  const ordered = ids.sort((a, b) => SUBJ[S.qById[a].subj].group - SUBJ[S.qById[b].subj].group);
  startSession(`ミニ模試 ${qsN}問`, asItems(ordered), { mode: "exam", limit: MINI.min * 60e3, pass: null, line, need: Object.keys(alloc).length, mini: true, partsOf: myParts().join(""), exam: S.latest?.exam ?? 38, basePass: S.latest?.pass ?? null });
}

// ===================== ブラウザー・OS の「戻る」（F6） =====================
// 履歴の1段 = 画面1つ。URL は pathname+search を変えず、ハッシュだけ合わせる（#fixture の時はずっと #fixture）。
// 起動の時は replaceState だけ（ホームで戻る＝普通にアプリを出る）。popstate の中では pushState しない。
const hasOwn = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k); // SUBJ["constructor"] を科目と見ない
const okView = v => SOLVE_VIEWS.some(x => x[0] === v);
export function parseHash(hash, solveView = "past") {
  const st = { tab: "home", solveView: okView(solveView) ? solveView : "past", noteSubj: null, noteCard: null };
  let p;
  try { p = decodeURIComponent(String(hash || "").replace(/^#/, "")).split("/"); } catch { return st; } // 壊れた % はホーム
  const [t, a, b] = p;
  if (t === "solve" && p.length <= 2 && (!a || okView(a))) return { ...st, tab: "solve", solveView: a || "past" };
  if ((t === "stats" || t === "search") && p.length === 1) return { ...st, tab: t };
  if (t === "notes" && p.length <= 3) {
    if (!a || !hasOwn(SUBJ, a)) return { ...st, tab: "notes" }; // 知らない科目はまとめ表のトップ
    return { ...st, tab: "notes", noteSubj: a, noteCard: b && idOkPublic(b) ? b : null };
  }
  return st;
}
export function formatHash(st, fixture = false) {
  if (fixture) return "#fixture";
  if (st.tab === "solve") return st.solveView === "past" ? "#solve" : `#solve/${st.solveView}`;
  if (st.tab === "notes") return "#" + ["notes", st.noteSubj, st.noteSubj && st.noteCard].filter(Boolean).map(encodeURIComponent).join("/");
  return st.tab === "home" ? "" : `#${st.tab}`;
}
// 画面が同じかの鍵（解くタブの中の切りかえ solveView は含めない）
export const routeKey = st => [st.tab, st.tab === "notes" ? st.noteSubj || "" : "", st.tab === "notes" && st.noteSubj ? st.noteCard || "" : "",
  (st.stackSids || []).join(">"), st.peek ? `${st.peek.subj}:${st.peek.id}` : ""].join("|");
// history.state の形を確かめて、決まった順の形にそろえる（壊れていれば null）
export function cleanNavState(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1) return null;
  const nat = x => Number.isInteger(x) && x >= 0 ? x : null;
  const tab = TABS.some(x => x[0] === raw.tab) ? raw.tab : "home", idx = nat(raw.idx) ?? 0;
  const noteSubj = tab === "notes" && hasOwn(SUBJ, raw.noteSubj) ? raw.noteSubj : null;
  const stackSids = Array.isArray(raw.stackSids) && raw.stackSids.length <= MAX_STACK && raw.stackSids.every(idOkPublic) ? raw.stackSids.slice() : [];
  const pk = raw.peek, root = nat(raw.notesRootIdx);
  return { v: 1, idx, prevKey: typeof raw.prevKey === "string" ? raw.prevKey : null, notesRootIdx: tab === "notes" && root != null && root < idx ? root : null,
    tab, solveView: okView(raw.solveView) ? raw.solveView : "past", noteSubj, noteCard: noteSubj && idOkPublic(raw.noteCard) ? raw.noteCard : null,
    stackSids, peek: stackSids.length && pk && hasOwn(SUBJ, pk.subj) && idOkPublic(pk.id) ? { subj: pk.subj, id: pk.id } : null,
    winY: Number.isFinite(raw.winY) && raw.winY > 0 ? Math.round(raw.winY) : 0 };
}
// 次の画面への履歴の動かし方。kind: push（奥へ）/ replace（同じ段のまま）/ back（アプリ内の＜・×）/ tab（下のタブ）
// 返す物: { op: "push" | "replace", entry } または { op: "go", n }（n < 0。アプリが起こす戻る）
export function planNav(cur, next, kind) {
  const same = routeKey(cur) === routeKey(next);
  const replace = () => ({ op: "replace", entry: cleanNavState({ ...next, v: 1, idx: cur.idx, prevKey: cur.prevKey, notesRootIdx: cur.notesRootIdx, winY: cur.winY }) });
  if (same || kind === "replace") return replace();
  if (kind === "back") return cur.idx > 0 && cur.prevKey === routeKey(next) ? { op: "go", n: -1 } : replace();
  if (kind === "tab" && cur.tab === "notes" && next.tab === "notes") return cur.notesRootIdx != null ? { op: "go", n: cur.notesRootIdx - cur.idx } : replace(); // まとめ表の奥からまとめ表タブ
  const top = cur.tab === "notes" && !cur.noteSubj && !(cur.stackSids || []).length;
  const root = next.tab === "notes" && cur.tab === "notes" ? cur.notesRootIdx ?? (top ? cur.idx : null) : null; // 他の画面から表を開いた時は null
  return { op: "push", entry: cleanNavState({ ...next, v: 1, idx: cur.idx + 1, prevKey: routeKey(cur), notesRootIdx: root, winY: 0 }) };
}
// 答案の束を target に合わせる時に、上から閉じる答案ID（同じ所までは閉じない）
export function navClose(have, want) {
  let k = 0;
  while (k < have.length && k < want.length && have[k] === want[k]) k++;
  return have.slice(k).reverse();
}
// 使う人の「戻る」で、見える画面が何も変わらなかった（中身の無くなった履歴だった）時だけ、もう1段戻る。段は減る一方なのでループしない
export const skipBack = (fromIdx, toIdx, before, after, pending) => !pending && toIdx < fromIdx && before === after;

let navCur = null, navPending = 0, navDeferred = null, navTimer = 0, navOff = false;
const sessCache = new Map(); // 「戻る→進む」で答案に入り直す時の控え（メモリだけ。戻す時に毎回、世代と見るだけかを確かめる）
const cacheStack = () => {
  for (const s of S.stack) { sessCache.delete(examId(s)); sessCache.set(examId(s), s); }
  while (sessCache.size > 16) sessCache.delete(sessCache.keys().next().value);
};
const navOf = () => ({ v: 1, tab: S.tab, solveView: S.solveView, noteSubj: S.tab === "notes" ? S.noteSubj : null, noteCard: S.tab === "notes" && S.noteSubj ? S.noteCard : null,
  stackSids: S.stack.map(examId), peek: S.stack.length && S.peek ? { subj: S.peek.subj, id: S.peek.id } : null });
// 履歴に書く。埋め込み先（sandbox）や Safari の回数制限で例外が出たら URL なしで試し、それもだめなら履歴を使わない（戻る＝アプリを出る、今までの動き）
function navWrite(m, st) {
  if (navOff) return;
  cacheStack();
  try { history[m](st, "", location.pathname + location.search + formatHash(st, BASE === "fixture/")); }
  catch { try { history[m](st, ""); } catch { navOff = true; return; } }
  navCur = st;
}
// S を変えた後、描く前に呼ぶ（奥へ進む時に、今の画面のスクロール位置を残すため）
function histNav(kind) {
  if (!navCur || navOff) return;
  if (navPending) { navDeferred = navDeferred === "push" && kind === "replace" ? "push" : kind; return; } // 戻るの途中に押された分は、戻り終わってから
  const p = planNav(navCur, navOf(), kind);
  if (p.op === "replace") { if (JSON.stringify(p.entry) !== JSON.stringify(navCur)) navWrite("replaceState", p.entry); return; }
  if (p.op === "push") { navWrite("replaceState", { ...navCur, winY: Math.round(window.scrollY) }); navWrite("pushState", p.entry); return; }
  navPending++; navCur = { ...navCur, idx: navCur.idx + p.n };
  clearTimeout(navTimer); navTimer = setTimeout(navSettle, 2000); // popstate が来ない時の逃げ道
  try { history.go(p.n); } catch { navPending = 0; navOff = true; }
}
function navSettle() {
  clearTimeout(navTimer); navPending = 0;
  const k = navDeferred; navDeferred = null;
  if (k) histNav(k);
}
// 答案を1つ閉じる（やめる・戻る共通）。途中でやめた束は「続きから」に残し、閉じた答案だけ消す
function closeTop() {
  S.navOpen = false;
  leaveItem();
  const s = S.stack.pop();
  if (S.stack.length) saveSess();
  else { if (s.done) dropSess(examId(s)); else saveSess(s); Sync.flush(); }
}
function onPop(e) {
  if (navOff) return;
  const st = cleanNavState(e.state);
  if (navPending) { // アプリの＜・×が起こした戻る: 画面はもう合わせてある。履歴の記録だけ今の画面に合わせる
    navPending--;
    if (navPending) return;
    navCur = st || cleanNavState({ ...navOf(), idx: 0 });
    // 戻る途中に押された操作があれば、それが着いた段から積む（先に今の画面で書きつぶさない）
    const fixed = cleanNavState({ ...navCur, ...navOf() });
    if (!navDeferred && JSON.stringify(fixed) !== JSON.stringify(navCur)) navWrite("replaceState", fixed);
    navSettle(); return;
  }
  hideToast();
  const fromIdx = navCur.idx, before = routeKey(navOf());
  // state の無い履歴（手で書いたハッシュなど）は、ハッシュの画面へ1段進んだ物として扱う
  const t = st || cleanNavState({ ...parseHash(location.hash, S.solveView), v: 1, idx: fromIdx + 1, prevKey: routeKey(navCur), stackSids: [] });
  navCur = t;
  const main = document.getElementById("main"), solve = document.getElementById("solve");
  const mainWas = [S.tab, S.noteSubj, S.noteCard].join("|"), hadPeek = !!S.peek, tabWas = S.tab;
  const shut = navClose(S.stack.map(examId), t.stackSids).length; // 何段も一度に戻っても、上から1つずつ保存して閉じる
  for (let n = shut; n > 0; n--) closeTop();
  if (shut) S.peek = null;
  for (const sid of t.stackSids.slice(S.stack.length)) { // 進む: 控えにあり、今も解ける答案だけ戻す
    const s = sessCache.get(sid);
    if (!s || RO() || sessGenOk(s) !== true || !allPresent(s, it => !!byType(it.t)[it.id])) break;
    // 保存に失敗していた時（S.sessOk が false）は控えだけが答えなので、照合せずに戻す
    if (!S.stack.length && S.sessOk && !sessCacheOk(s, sessMap()[sid])) { sessCache.delete(sid); break; }
    leaveItem(); S.stack.push(s);
  }
  if (!hadPeek && t.peek && S.stack.length === t.stackSids.length) S.peekScroll = solve.scrollTop;
  S.peek = S.stack.length === t.stackSids.length && t.peek ? { ...t.peek } : null;
  S.tab = t.tab; S.noteSubj = t.noteSubj; S.noteCard = t.noteCard;
  if (t.tab === "solve") S.solveView = t.solveView; // ほかのタブの段に残る古い値で、解くタブの選び（保存済み）を戻さない
  if (S.tab !== tabWas) main.innerHTML = ""; // 検索の入力欄も作り直す（フォーカスはしない＝キーボードを出さない）
  render();
  if (!S.stack.length) window.scrollTo(0, t.winY || 0);
  else if (hadPeek && !S.peek) solve.scrollTop = S.peekScroll || 0;
  else if (!hadPeek && S.peek) scrollSolveTop();
  if ([S.tab, S.noteSubj, S.noteCard].join("|") !== mainWas) enter(main, t.idx < fromIdx ? "pg-b" : "pg-f");
  const fixed = cleanNavState({ ...t, ...navOf() }); // 戻せなかった答案は履歴からも外す
  if (!st || JSON.stringify(fixed) !== JSON.stringify(navCur)) navWrite("replaceState", fixed);
  if (skipBack(fromIdx, t.idx, before, routeKey(navOf()), false)) { try { history.back(); } catch {} }
}
function initNav() {
  if (typeof history === "undefined") return;
  try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch {}
  const st = cleanNavState(history.state);
  // 再読み込み: その段の画面に戻す（答案は戻さない。途中の答えは「続きから」に出る）。直リンク・初めて: ハッシュの画面を 0 段目に
  const t = st || cleanNavState({ ...parseHash(location.hash, S.solveView), v: 1, idx: 0 });
  S.tab = t.tab; S.noteSubj = t.noteSubj; S.noteCard = t.noteCard;
  if (t.tab === "solve") S.solveView = t.solveView; // ほかのタブの段に残る古い値で、解くタブの選び（保存済み）を戻さない
  navWrite("replaceState", cleanNavState({ ...t, ...navOf() })); // 最初の1回は必ず書く（知らないハッシュを正規化する）
  if (navCur) window.addEventListener("popstate", onPop);
}

// ホームから解くタブの中の画面を開く。ホームから来た時だけ「ホーム」へ戻るボタンを出す
function goSolve(view) {
  S.solveFrom = S.tab === "home"; S.tab = "solve"; S.solveView = view; saveUi(); histNav("push");
  const main = document.getElementById("main"); main.innerHTML = ""; render(); window.scrollTo(0, 0); enter(main, "pg-f");
}
const A = {
  elim: d => { const s = cur(), id = s.items[s.i].id, no = +d.v; if (s.ans[id] != null && s.mode !== "exam") return; s.elim ||= {}; const v = toggleElim(s.elim[id], no); if (v.length) s.elim[id] = v; else delete s.elim[id]; saveSess(); keepScroll(render); },
  navSheet: () => { S.navOpen = !S.navOpen; render(); },
  navFilter: d => { S.navFilter = d.v; keepScroll(render); },
  jump: d => { const s = cur(), i = +d.v; if (!s || !(i >= 0 && i < s.items.length)) return; leaveItem(); s.i = i; S.navOpen = false; saveSess(); render(); scrollSolveTop(); },
  jumpTo: (_, el) => { const n = el.closest(".qjump").querySelector("input").valueAsNumber; const s = cur(); if (s && Number.isInteger(n) && n >= 1 && n <= s.items.length) A.jump({ v: n - 1 }); else toast("1〜" + (s?.items.length || 1) + " の番号を入れてください"); },
  elimClear: () => { const s = cur(), id = s.items[s.i].id; if (!s.elim?.[id]) return; delete s.elim[id]; saveSess(); keepScroll(render); },
  elimMode: () => { S.elimCol = !S.elimCol; lsSet(LS.elim, S.elimCol); keepScroll(render); },
  preUnsure: () => { const s = cur(), id = s.items[s.i].id; S.preUnsure = S.preUnsure === id ? null : id; keepScroll(render); },
  bkDownload: () => { const t = makeBackup(S.prog, now()), a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: "application/json" })); a.download = `kaigo-backup-${dayKey(now())}.json`; document.body.appendChild(a); a.click(); a.remove(); S.bkMsg = "控えのファイルを書き出しました"; render(); },
  bkCopy: async () => { const t = makeBackup(S.prog, now()); try { await navigator.clipboard.writeText(t); S.bkMsg = "控えの文字をコピーしました"; } catch { S.bkText = t; S.bkMsg = "コピーできなかったので、下の欄に控えの文字を出しました"; } render(); },
  bkPreview: () => { if (RO()) { toast(RO_MSG); return; } S.bkRead = null; const t = document.getElementById("bk-in")?.value || ""; S.bkText = t; S.bkParse = parseBackupText(t); render(); },
  bkApply: d => { const r = S.bkParse; if (!r?.ok) return; const mode = d.v;
    const ok = restoreProgress(r.progress, mode, true);
    S.bkParse = null; S.bkText = ""; S.bkMsg = ok ? (mode === "over" ? "控えで上書きしました（直前の記録は「元に戻す」で戻せます）" : "控えを今の記録に合わせました（何度合わせても回数は増えません）") : "読み込めませんでした"; render(); },
  bkRollback: () => { const t = lsGet(LS.backupPrev); const r0 = t == null ? { ok: false } : parseBackupText(typeof t === "string" ? t : JSON.stringify(t)); const r = !r0.ok && t != null && r0.why === "記録が入っていません" ? { ok: true, progress: emptyProgress() } : r0; if (!r.ok) { toast("戻せる控えがありません"); return; }
    if (!restoreProgress(r.progress, "over", false)) { toast("戻せませんでした"); return; }
    lsSet(LS.backupPrev, null); S.bkMsg = "読み込む前の記録に戻しました"; render(); },
  tab: d => { const same = S.tab === d.v; S.tab = d.v; S.noteReturn = null; S.solveFrom = false; if (d.v === "notes") { S.noteSubj = null; S.noteCard = null; } histNav("tab"); document.getElementById("main").innerHTML = ""; render(); window.scrollTo(0, 0); enter(document.getElementById("main"), same ? "pg-b" : "pg-t"); if (d.v === "search") document.getElementById("q")?.focus(); },
  solveView: d => { S.solveView = d.v; saveUi(); histNav("replace"); render(); },
  goWrong: () => goSolve("wrong"),
  goReview: () => goSolve("wrong"),
  goSubjects: () => { S.pastView = "subj"; goSolve("past"); },
  solveBack: () => { S.solveFrom = false; S.tab = "home"; histNav("back"); document.getElementById("main").innerHTML = ""; render(); window.scrollTo(0, 0); enter(document.getElementById("main"), "pg-b"); },
  word: d => { S.query = d.v; const q = document.getElementById("q"); if (q) q.value = d.v; updateSearch(); },
  caseClose: (_, el) => { const c = el.closest("details"); c.open = false; c.scrollIntoView({ block: "start" }); },
  toggleExamEdit: () => { S.examEditOpen = !S.examEditOpen; render(); },
  saveExamDate: d => {
    const val = document.getElementById(d.src)?.value || "";
    if (!examDateOk(val)) { toast("日付を選んでください"); return; }
    setSettings({ examDate: val }); S.examEditOpen = false; toast(`試験日を ${formatExamDateJa(val)} に設定しました`); render();
  },
  resetExamDate: () => { setSettings({ examDate: DEFAULT_EXAM_DATE }); S.examEditOpen = false; toast("試験日を第39回（2027年1月31日）に戻しました"); render(); },
  focusReview: d => {
    if (!S.past) return;
    const n = +d.n || 10, r = buildFocusedReview(S.prog, S.past.questions, n, now(), myParts());
    startSession(`今日の学習 ${r.ids.length}問`, asItems(r.ids));
  },
  nextFocusReview: d => {
    if (!S.past) return;
    const n = +d.n || 10, r = buildFocusedReview(S.prog, S.past.questions, n, now(), myParts());
    startSession(`今日の学習 ${r.ids.length}問`, asItems(r.ids));
  },
  wrongT: d => { S.wrongT = d.v; render(); },
  wrongOnlyReview: d => {
    const ids = reviewIds("wrong", d.t);
    if (!ids.length) { toast("間違えた問題はありません"); return; }
    startSession(`間違えた問題だけ ${ids.length}問`, asItems(ids));
  },
  flagOnlyReview: d => {
    const ids = reviewIds("flag", d.t);
    if (!ids.length) { toast("あとで見直す問題はありません"); return; }
    startSession(`あとで見直す問題 ${ids.length}問`, asItems(ids));
  },
  goWeakness: () => {
    S.tab = "stats"; histNav("push"); document.getElementById("main").innerHTML = ""; render();
    requestAnimationFrame(() => document.getElementById("weakness-section")?.scrollIntoView({ block: "start" }));
  },
  weakRetry: d => {
    const th = S.themeById[d.v], qids = (S.themeQs[d.v] || []).slice();
    if (!qids.length) { toast("この単元の問題が見つかりませんでした"); return; }
    const ordered = qids.sort((a, b) => {
      const ea = S.prog.q[a], eb = S.prog.q[b];
      const pa = isWrong(ea) ? 0 : (ea?.flag || ea?.u === 1) ? 1 : !(ea?.n > 0) ? 2 : 3;
      const pb = isWrong(eb) ? 0 : (eb?.flag || eb?.u === 1) ? 1 : !(eb?.n > 0) ? 2 : 3;
      return pa - pb || (S.qById[b]?.exam || 0) - (S.qById[a]?.exam || 0);
    });
    startSession(`${qids.some(id => S.prog.q[id]?.n > 0) ? "弱点の解き直し" : "単元"}　${th?.name || ""}`, asItems(ordered));
  },
  weakNote: d => {
    const th = S.themeById[d.theme];
    S.noteReturn = { from: d.from || "stats", themeId: d.theme || "", themeName: th?.name || "", subj: d.subj, cardId: d.v };
    S.tab = "notes"; S.noteSubj = d.subj; S.noteCard = d.v; S.listY = 0;
    histNav("push"); document.getElementById("main").innerHTML = ""; render(); window.scrollTo(0, 0); enter(document.getElementById("main"), "pg-f");
  },
  resultOpenNote: d => {
    const th = S.themeById[d.theme];
    if (S.stack.length) closeTop();
    S.noteReturn = { from: "result", themeId: d.theme || "", themeName: th?.name || "", subj: d.subj, cardId: d.v };
    S.tab = "notes"; S.noteSubj = d.subj; S.noteCard = d.v; S.listY = 0;
    histNav("push"); document.getElementById("main").innerHTML = ""; render(); window.scrollTo(0, 0); enter(document.getElementById("main"), "pg-f");
  },
  returnFromNote: () => {
    const ret = S.noteReturn; S.noteReturn = null;
    if (ret?.from === "home") { S.tab = "home"; histNav("push"); document.getElementById("main").innerHTML = ""; render(); requestAnimationFrame(() => document.getElementById("home-weakness")?.scrollIntoView({ block: "start" })); return; }
    if (ret?.from === "result") { A.goReview(); return; }
    A.goWeakness();
  },
  quick: d => quick(+d.v),
  hubMode: d => { S.v2ui = cleanV2Ui({ hub: d.v }); lsSet(LS.v2ui, S.v2ui); render(); },
  quickShort: d => { const ids = shortPastIds(S.past?.questions || [], myParts()); startSession(`短文過去問 ${+d.n || 5}問`, asItems(pick(S.prog, ids, ids, +d.n || 5, now()))); },
  quickOx: d => startOx({ state: d.state || "smart", n: +d.n || 5 }),
  goOx: () => goSolve("ox"),
  oxState: d => { S.oxState = d.v; render(); },
  oxN: d => { S.oxN = +d.v; render(); },
  oxNext: () => { const l = S.oxLast || {}; startOx({ ...l, state: oxFilter(S.prog, oxPool(l.subj), l.state).length ? l.state : "smart", skip: cur().items.map(it => it.id) }); },
  smartStart: d => { if (!S.past) return; startSession(`おすすめ ${+d.n || 10}問`, asItems(smartPick(S.prog, S.past.questions, allOxIds().filter(inParts), S.counts, myParts(), +d.n || 10, now()))); },
  zeroGuard: () => { if (!S.past) return; startSession("0点の科目群をなくす 10問", asItems(zeroGuardPick(S.prog, S.past.questions, S.counts, myParts(), 10, now()))); },
  goCustom: () => goSolve("custom"),
  goMyNotes: () => { S.tab = "stats"; histNav("push"); render(); requestAnimationFrame(() => document.getElementById("mynotes")?.scrollIntoView({ block: "start" })); },
  cfToggle: d => { const f = cfNow(), v = d.k === "exams" ? +d.v : d.v, a = f[d.k]; if (!Array.isArray(a)) return; const i = a.indexOf(v); i < 0 ? a.push(v) : a.splice(i, 1); keepScroll(render); },
  cfForm: d => { cfNow().form = d.v; keepScroll(render); },
  cfN: d => { cfNow().n = +d.v || 20; keepScroll(render); },
  cfClear: () => { S.cf = null; keepScroll(render); },
  cfStart: () => { if (!S.past) return; const f = cfNow(), ids = shuffle(filterCustomQuestions(S.prog, S.past.questions, { ...f, parts: f.parts.length ? f.parts : myParts() }, now())).slice(0, f.n); if (ids.length) startSession(`絞り込み ${ids.length}問`, asItems(ids)); },
  cfSave: () => { const name = (document.getElementById("cf-name")?.value || "").trim(); if (!name) { toast("条件の名前を入れてください"); return; } const f = cfNow(), list = loadPresets(); if (list.length >= PRESET_MAX) { toast(`保存できる条件は${PRESET_MAX}件までです`); return; } lsSet(LS_PRESETS, cleanPresets([...list, { id: `p${now()}`, name, ...f, at: now() }])); toast("保存しました"); keepScroll(render); },
  cfLoad: d => { const p = loadPresets().find(x => x.id === d.v); if (!p) return; S.cf = { exams: [...p.exams], subjs: [...p.subjs], parts: p.parts.length === 3 ? [] : [...p.parts], states: [...p.states], form: p.form, n: p.n }; keepScroll(render); },
  cfDel: d => { lsSet(LS_PRESETS, loadPresets().filter(x => x.id !== d.v)); keepScroll(render); },
  readNext: d => { edit(m => setNoteRead(m, d.v, true, now(), S.prog.read?.[d.v]?.at)); const x = findNextUnreadNote(orderedNoteCards(S.notes, myParts()), S.prog.read || {}, S.noteSubj, d.v); if (!x) { toast("まとめ表はすべて読みました"); render(); return; } S.noteSubj = x.subj; S.noteCard = x.card.id; histNav("replace"); render(); window.scrollTo(0, 0); },
  goMock: () => goSolve("mock"),
  nextUnreadNote: () => { const x = findNextUnreadNote(orderedNoteCards(S.notes, myParts()), S.prog.read || {}, S.noteSubj, S.noteCard); if (!x) { toast("まとめ表はすべて読みました"); return; } S.tab = "notes"; S.noteSubj = x.subj; S.noteCard = x.card.id; histNav("push"); render(); window.scrollTo(0, 0); },
  quota: () => {
    const qs = S.past?.questions || [], sum = studySummary(S.prog, qs, now(), myParts());
    const n = sum.todayDone >= sum.dailyTarget ? 10 : Math.min(20, Math.max(5, sum.dailyTarget - sum.todayDone));
    const r = buildFocusedReview(S.prog, qs, n, now(), myParts());
    startSession(`今日の目安 ${r.ids.length}問`, asItems(r.ids));
  },
  review: () => {
    const ids = pick(S.prog, myIds(), [], 9999, now());
    startSession(`復習の時期が来た問題 ${ids.length}問`, asItems(ids));
  },
  group: d => {
    const ids = allPastIds().filter(id => SUBJ[S.qById[id].subj].group === +d.v);
    startSession(`${GSHORT[d.v]}を解く`, asItems(pick(S.prog, ids, ids, 10, now())));
  },
  resume: d => {
    if (RO()) { toast(RO_MSG); return; }
    if (S.mode === "pending") { toast("記録を読み込んでいます。終わってから再開してください"); return; } // 本人の世代が分かるまで待つ
    const s = sessLatest(sessMap(), x => !x.done && canResume(x) && sessGenOk(x) === true && (!d.v || x.sid === d.v));
    if (!s) return;
    // 読めない問題が1つでもあれば始めない（束を縮めずに残し、開き直した時にまた試す）
    if (!allPresent(s, it => !!byType(it.t)[it.id])) { toast("この束の問題の一部を読み込めませんでした。通信を確認して、開き直してください"); return; }
    S.stack = [s]; histNav("push"); render(); scrollSolveTop();
  },
  dailyOpen: () => { S.dailyOpen = true; render(); },
  pastView: d => { S.pastView = d.v; saveUi(); render(); },
  openSubj: d => { S.openSubj = S.openSubj === d.v ? null : d.v; render(); },
  openMock: d => { S.openMock = S.openMock === +d.v ? null : +d.v; render(); },
  startExam: d => {
    const ids = orderIds(S.prog, S.past.questions.filter(q => q.exam === +d.v).map(q => q.id), S.order);
    startSession(`第${d.v}回（${ORDERS.find(o => o[0] === S.order)[1]}）`, asItems(ids));
  },
  mock: d => examSession(+d.v, d.part),
  mini: () => miniSession(),
  theme: d => {
    const ids = orderIds(S.prog, (S.themeQs[d.v] || []).slice().sort((a, b) => S.qById[b].exam - S.qById[a].exam), S.order);
    startSession(`テーマ　${S.themeById[d.v]?.name || ""}`, asItems(ids));
  },
  startSubj: d => {
    const ids = orderIds(S.prog, S.past.questions.filter(q => q.subj === d.v).sort((a, b) => b.exam - a.exam || a.no - b.no).map(q => q.id), S.order);
    startSession(`${SUBJ[d.v].name}（${ORDERS.find(o => o[0] === S.order)[1]}）`, asItems(ids));
  },
  startSubjWeak: d => {
    const ids = orderIds(S.prog, S.past.questions.filter(q => q.subj === d.v).map(q => q.id), "wrong");
    startSession(`${SUBJ[d.v].name}（間違えた問題）`, asItems(ids));
  },
  oxStart: d => startOx({ subj: d.v, state: S.oxState, n: S.oxN }),
  refs: d => startSession(d.title || "過去問", asItems(d.v.split(",")), { nested: !!d.nested || S.stack.length > 0 }),
  noteSubj: d => { S.noteReturn = null; S.noteSubj = d.v; S.noteCard = null; S.listY = 0; histNav("push"); render(); window.scrollTo(0, 0); enter(document.getElementById("main"), "pg-f"); },
  noteCard: d => { const fromList = !S.noteCard; if (fromList) S.listY = window.scrollY; S.noteCard = d.v; histNav(fromList ? "push" : "replace"); render(); window.scrollTo(0, 0); enter(document.getElementById("main"), "pg-f"); },
  openNote: d => { S.noteReturn = null; S.tab = "notes"; S.noteSubj = d.subj; S.noteCard = d.v; S.listY = 0; histNav("push"); document.getElementById("main").innerHTML = ""; render(); window.scrollTo(0, 0); enter(document.getElementById("main"), "pg-f"); },
  noteBack: () => { S.noteReturn = null; const toList = !!S.noteCard; if (toList) S.noteCard = null; else S.noteSubj = null; histNav("back"); render(); if (toList) window.scrollTo(0, S.listY || 0); enter(document.getElementById("main"), "pg-b"); },
  peek: d => { S.peek = { subj: d.subj, id: d.v }; S.peekScroll = document.getElementById("solve").scrollTop; histNav("push"); render(); scrollSolveTop(); enter(document.getElementById("solve"), "pg-f"); },
  peekBack: () => { S.peek = null; histNav("back"); render(); document.getElementById("solve").scrollTop = S.peekScroll || 0; enter(document.getElementById("solve"), "pg-b"); },
  hide: d => { S.hide = d.v === "1"; S.shown = {}; saveUi(); render(); },
  cell: d => { S.shown[d.v] = !S.shown[d.v]; render(); },
  noteRead: d => { edit(m => { const r = S.prog.read?.[d.v]; setNoteRead(m, d.v, r?.r !== 1, now(), r?.at); }); keepScroll(render); },
  secJump: d => document.getElementById(d.v)?.scrollIntoView({ behavior: "smooth", block: "start" }),
  revealAll: d => {
    const card = S.notes[d.subj].cards.find(c => c.id === d.v);
    const keys = [...card.rows.map((_, r) => `${card.id}:${r}`), ...figKeys(card)], open = !keys.every(k => S.shown[k]);
    keys.forEach(k => (S.shown[k] = open)); render();
  },
  choose: d => answer(+d.v),
  ox: d => answer(d.v === "1"),
  next, prev,
  flag: () => { const s = cur(), id = s.items[s.i].id, on = !S.prog.q[id]?.flag; edit(m => setFlag(m, id, on, now(), S.prog.q[id]), s.g); keepScroll(render); },
  unsure: () => { const s = cur(), id = s.items[s.i].id, on = !S.prog.q[id]?.u; edit(m => setUnsure(m, id, on, now(), S.prog.q[id]), s.g); keepScroll(render); },
  ai: d => askTeacher(d.v),
  flip: () => { const s = cur(), id = s.items[s.i].id; (s.flip ||= {})[id] = !s.flip[id]; saveSess(); render(); },
  gmark: d => answer(d.v === "1"),
  glossView: d => { S.glossView = d.v; render(); },
  glossSort: d => { S.glossSort = d.v; render(); },
  openG: d => { S.openG = S.openG === d.v ? null : d.v; render(); },
  gStart: d => {
    const ids = S.gloss.filter(g => !d.v || g.subj === d.v).map(g => g.id).filter(id => d.v || inParts(id));
    startSession(`用語カード${d.v ? ` ${SUBJ[d.v].name}` : ""}`, asItems(pick(S.prog, ids, ids, +(d.n || 10), now())));
  },
  aiStop: () => S.ai?.ctl?.abort(),
  close: () => {
    const s = cur(), paused = S.stack.length === 1 && !s.done;
    closeTop(); histNav("back"); render();
    if (paused) window.scrollTo(0, 0); // 「続きから」が見える所へ
    if (paused && S.sessOk && !RO()) toast(s.mode === "exam" && s.limit ? "模試は中断しても時間が進みます\n残り時間のうちに再開してください" : "途中まで保存しました", s.mode === "exam" && s.limit ? 4000 : undefined);
  },
  again: () => { const s = cur(), old = examId(s); restartSession(s, now()); if (s === S.stack[0]) dropSess(old); saveSess(); histNav("replace"); render(); scrollSolveTop(); },
  retryLoad: () => Load.retry(),
  clearQ: () => { const q = document.getElementById("q"); S.query = ""; if (q) { q.value = ""; q.focus(); } updateSearch(); },
  retryWrong: d => startSession("間違えた問題の解き直し", asItems(d.v.split(",")), { nested: S.stack.length > 1 }),
  look: d => { if (cleanLook(d.v) !== d.v) return; look = d.v; lsSet(LS.look, d.v === "auto" ? null : d.v); applyLook(); render(); },
  font: d => { setSettings({ font: [0, 1, 2, 3].includes(+d.v) ? +d.v : 1 }); applyFont(); render(); },
  goalMode: d => { const g = dailyGoal(S.prog, myIds(), now()), st = S.prog.settings; setSettings({ goalSet: d.v === "manual", goal: d.v === "manual" ? (st.goalSet ? st.goal : g.auto) : st.goal }); render(); },
  goal: d => { setSettings({ goal: Math.max(5, Math.min(200, (S.prog.settings.goal || 20) + +d.v)), goalSet: true }); render(); },
  part: d => {
    const cur = myParts(), next = cur.includes(d.v) ? cur.filter(x => x !== d.v) : [...cur, d.v].sort();
    if (!next.length) { toast("少なくとも1つのパートを選んでください"); return; }
    setSettings({ parts: next }); render();
  },
  export: () => { S.exportText = JSON.stringify(S.prog); render(); },
  copy: () => {
    const ta = document.getElementById("io-text");
    navigator.clipboard?.writeText(ta.value).then(() => toast("コピーしました"), () => { ta.select(); toast("文字を選びました。長押しでコピーしてください"); })
      ?? (ta.select(), toast("文字を選びました。長押しでコピーしてください"));
  },
  takeTab: () => { Active.take(); render(); },
  resetAsk: () => { if (RO()) { toast(RO_MSG); return; } S.confirmReset = true; render(); },
  resetCancel: () => { S.confirmReset = false; render(); },
  reset: () => {
    if (S.mode === "pending" || RO()) return; // 本人確認の間は消せない（どの人の記録か分からない）。見るだけのタブも
    reloadLoc(); recompute();
    S.loc = resetLoc(S.loc, S.prog, now()); S.mine = mineOf(S.loc); S.genSeen = genOf(S.mine); recompute(); saveLocal();
    Sync.flush(); dropAfterReset("記録を消しました");
  },
};

// edit は加算用。控えの合計を丸ごと変更分にすると、毎回二重に数えてしまう。
function restoreProgress(imp, mode, keepPrevious) {
  if (RO() || S.mode === "pending") return false;
  reloadLoc(); recompute();
  const t = now(), loc = S.loc;
  if (keepPrevious && !lsSet(LS.backupPrev, makeBackup(S.prog, t))) return false;
  let next;
  if (mode === "over") {
    next = resetLoc(loc, S.prog, t);
    next.base = { ...imp, ...genOf(next.base) };
  } else if (!S.uid) {
    // 端末のみの記録は統合済みの合計を新しい基準にする。途中答案の世代は維持。
    next = { ...loc, base: mergeBackup(S.mine, imp), ops: [], bids: [...loc.bids, ...loc.ops.map(o => o[2])].slice(-IDS_MAX) };
  } else {
    // 同期対象は他端末分を再送しない。加算可能な差分だけを操作として保存。
    const cur = S.prog, merged = mergeBackup(cur, imp);
    next = addOp(loc, d => {
      for (const id of Object.keys(imp.q)) {
        const old = cur.q[id], e = merged.q[id];
        if (!old) { d.q[id] = e; continue; }
        const n = e.n - old.n, c = Math.min(n, e.c - old.c);
        const h = (e.h || []).filter(v => !old.h?.includes(v));
        if (n || h.length || e.last > old.last || e.ut > old.ut || e.ft > old.ft) d.q[id] = { ...e, n, c, h };
      }
      for (const [k, v] of Object.entries(imp.days)) if (v > (cur.days[k] || 0)) d.days[k] = v - (cur.days[k] || 0);
      for (const k of ["memos", "read"]) for (const [id, v] of Object.entries(imp[k] || {})) if (!cur[k][id] || v.at > cur[k][id].at) d[k][id] = v;
      if (imp.eh) d.eh = imp.eh.filter(e => !cur.eh?.some(a => a.sid === e.sid));
      if ((imp.settings?.at || 0) > (cur.settings?.at || 0)) d.settings = { ...cur.settings, ...imp.settings };
      else if (!cur.settings?.examDate && examDateOk(imp.settings?.examDate)) d.settings = { ...cur.settings, examDate: imp.settings.examDate, at: Math.max(t, (cur.settings?.at || 0) + 1) };
    }, t);
  }
  if (!lsSet(S.key, next)) return false;
  S.loc = next; S.mine = mineOf(next); recompute(); applyFont();
  if (mode === "over") { S.genSeen = genOf(S.mine); dropAfterReset(""); }
  Sync.queue(); return true;
}
function setSettings(x) { edit(m => { m.settings = { ...S.prog.settings, ...x, at: Math.max(now(), (S.prog.settings.at || 0) + 1) }; }); }
// 保存してある途中記録の形を確かめる（壊れていれば捨てる）
// 消去線: { 問題ID: [選択肢番号…] } の形だけ認める
export const cleanElim = e => !!e && typeof e === "object" && !Array.isArray(e)
  && Object.entries(e).every(([k, v]) => idOkPublic(k) && Array.isArray(v) && v.length <= 5 && v.every(n => Number.isInteger(n) && n >= 1 && n <= 5));
// 消去線を付け外しした新しい配列（元は変えない）
export const toggleElim = (list, no) => { const a = Array.isArray(list) ? list : []; return a.includes(no) ? a.filter(x => x !== no) : [...a, no].sort((x, y) => x - y); };
// Shift+数字: JIS（!"#$%）・US（!@#$%）どちらでも e.code の Digit1〜5 で番号にする
export const elimKey = e => e && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && /^(Digit|Numpad)[1-5]$/.test(e.code || "") ? +e.code.slice(-1) : 0;
// 問題番号ナビ: 絞り込み（all / blank / flag / wrong）に合う番号の一覧
export function navItems(s, prog, filter = "all") {
  return s.items.map((it, i) => {
    const a = s.ans[it.id], e = prog.q[it.id];
    const st = a == null ? "blank" : s.mode === "exam" ? "done" : (it.t === "q" ? null : null);
    return { i, id: it.id, blank: a == null, flag: !!e?.flag, wrong: a != null && s.mode !== "exam" && e && !lastOk(e), st };
  }).filter(x => filter === "all" || (filter === "blank" && x.blank) || (filter === "flag" && x.flag) || (filter === "wrong" && x.wrong));
}
export function cleanSess(s) {
  if (!s || typeof s !== "object" || !Array.isArray(s.items) || !s.items.length) return null;
  if (!s.items.every(it => it && ["q", "ox", "g"].includes(it.t) && idOkPublic(it.id))) return null;
  if (!Number.isInteger(s.i) || s.i < 0 || s.i >= s.items.length || typeof s.title !== "string" || !Number.isFinite(s.start)) return null;
  if (!s.ans || typeof s.ans !== "object" || Array.isArray(s.ans) || !["practice", "exam"].includes(s.mode)) return null;
  if ((s.flip != null && typeof s.flip !== "object") || (s.rec != null && typeof s.rec !== "object")) return null;
  if ((s.sid != null && !idOkPublic(s.sid)) || (s.g != null && typeof s.g !== "string")) return null;
  if (s.elim != null && !cleanElim(s.elim)) return null;
  return s;
}
const sessGenOk = s => resumeOk(s, S.mode === "pending", genStr(S.prog));
// 束を再開してよいか。本人確認中は "wait"（本人の世代が分かるまで待つ。「読み込み中」と出す）。記録が消された後の古い答案は false（前の版の束は世代を見ない）
export const resumeOk = (s, pending, g) => pending ? "wait" : !s.g || s.g === g;
// 記録が消された時の途中答案の一覧: 今の世代の物だけ残す。本人確認中は一時の記録の世代なので、何も消さない
export const sessAfterReset = (map, g, pending) => pending ? map : Object.fromEntries(Object.entries(map).filter(([, s]) => s?.g === g));
// 画面の設定は知っている選択肢だけ使う（壊れた・知らない値は初めの値に戻す）
export function cleanUi(ui) {
  const o = ui && typeof ui === "object" ? ui : {}, pickOf = (v, list, d) => list.includes(v) ? v : d;
  return { order: pickOf(o.order, ORDERS.map(x => x[0]), "seq"), pastView: pickOf(o.pastView, ["exam", "subj", "theme"], "exam"),
    hide: typeof o.hide === "boolean" ? o.hide : true, solveView: pickOf(o.solveView, SOLVE_VIEWS.map(x => x[0]), "past") };
}
// 束の問題がすべて読めているか（1つでも欠けたら再開しない。束は縮めずに残す）
export const allPresent = (sess, has) => sess.items.every(has);
// 保存してある束に要る教材が、すべて読み終わっているか
export function canResume(sess, loaded = S.loaded) {
  if (!sess || sess.done || !Array.isArray(sess.items) || !sess.items.length) return false;
  const need = new Set(sess.items.map(it => it.t === "ox" ? "ox" : it.t === "g" ? "gloss" : "past"));
  return [...need].every(k => loaded[k]);
}
function keepScroll(fn) { const el = document.getElementById("solve"), y = el.scrollTop; fn(); el.scrollTop = y; }

function bindEvents() {
  document.addEventListener("submit", e => {
    if (!e.target.matches(".qjump")) return;
    e.preventDefault(); A.jumpTo(null, e.target);
  });
  let swallow = -1e9; // 0 だと、開いてから 350ms のタップまで捨ててしまう
  document.addEventListener("click", e => {
    if (performance.now() - swallow < 350) { e.preventDefault(); e.stopPropagation(); return; } // スワイプの直後の押し間違いを捨てる
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled) return;
    const at = routeKey(navOf()), shown = toastTimer;
    A[el.dataset.act]?.(el.dataset, el);
    if (toastTimer === shown && routeKey(navOf()) !== at) hideToast(); // 画面が変わったら前の画面の知らせを消す（この操作で出した知らせは残す）
  }, true);
  document.addEventListener("toggle", e => { const d = e.target.dataset, k = d?.why; if (k) S.whyOpen[k] = e.target.open; else if (d?.fold === "predNote") S.predNoteOpen = e.target.open; else if (d?.fold) (S.foldOpen ||= {})[d.fold] = e.target.open; }, true);
  document.addEventListener("change", async e => {
    if (e.target.id !== "bk-file" || !e.target.files?.[0]) return;
    if (RO()) { toast(RO_MSG); return; }
    const f = e.target.files[0]; S.bkRead = f;
    if (f.size > 5 * 1024 * 1024) { S.bkParse = { ok: false, why: "ファイルが大きすぎます（5MBまで）" }; render(); return; }
    const t = await f.text().catch(() => null);
    if (RO() || S.bkRead !== f) return;
    S.bkRead = null; S.bkText = t || ""; S.bkParse = parseBackupText(t); render();
  }, true);
  document.addEventListener("change", e => {
    if (e.target.dataset.change === "order") { S.order = e.target.value; saveUi(); render(); }
    if (e.target.dataset.change === "themeSubj") { S.themeSubj = e.target.value; render(); }
    if (e.target.dataset.change === "mnSubj") { S.mnSubj = e.target.value; keepScroll(render); }
    if (e.target.id === "mn-q") { S.mnQ = e.target.value; keepScroll(render); document.getElementById("mn-q")?.focus(); }
  });
  let searchTimer = 0;
  document.addEventListener("input", e => {
    if (e.target.id === "memo") { // 下書きだけ更新（描き直さない）
      if (RO()) return;
      S.draft = { id: e.target.dataset.id, text: e.target.value.slice(0, MEMO_MAX), g: cur()?.g || genStr(S.prog) }; // 書き始めた答案の世代
      clearTimeout(memoTimer); memoTimer = setTimeout(commitDraft, 500);
    }
    if (e.target.id === "q") { S.query = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(updateSearch, 200); }
  });
  // スワイプ: 一問一答のカード（右 = ○、左 = ×）。それ以外は 左へ = 次へ、右へ = 前へ。
  let sx = null, sy = 0, card = null, nav = false, downS = null, downI = 0;
  const solve = document.getElementById("solve");
  solve.addEventListener("pointerdown", e => {
    const s = cur(); card = null; nav = false; sx = null; downS = s; downI = s?.i;
    if (!s || s.done || S.peek || e.target.closest("textarea,input,select,.tablewrap,.ai,.sheet,.sheet-back")) return;
    sx = e.clientX; sy = e.clientY;
    card = e.target.closest("#oxcard");
    if (card && s.ans[s.items[s.i].id] != null) card = null;
    nav = !card;
  });
  solve.addEventListener("pointermove", e => {
    if (!card || sx == null) return;
    const dx = e.clientX - sx;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 30}deg)`;
    card.dataset.lean = dx > 30 ? "o" : dx < -30 ? "x" : "";
  });
  solve.addEventListener("pointerup", e => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const kind = swipeKind(dx, dy, !!card), s = cur();
    if (s !== downS || !s || s.done || s.i !== downI) { if (card) { card.style.transform = ""; card.dataset.lean = ""; } card = null; sx = null; return; } // 指を離すまでに答案が閉じた・変わった
    if (card) { card.style.transform = ""; card.dataset.lean = ""; card = null; sx = null; if (kind) { swallow = performance.now(); answer(kind === "o"); } return; }
    sx = null;
    if (!nav || !kind) return;
    const it = s.items[s.i];
    swallow = performance.now();
    if (kind === "next" && s.i < s.items.length - 1 && (s.ans[it.id] != null || s.mode === "exam")) next(); // 最後はボタンで（採点をスワイプで始めない）
    else if (kind === "prev") prev();
  });
  solve.addEventListener("pointercancel", () => { if (card) { card.style.transform = ""; card.dataset.lean = ""; } sx = null; card = null; });
  document.addEventListener("keydown", e => {
    if (e.target.matches("textarea,input,select") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && S.navOpen) { S.navOpen = false; render(); return; }
    if (S.navOpen && (e.key || "").toLowerCase() !== "g") return; // 一覧の後ろの問題に答えない
    const s = cur(); if (!s || s.done || S.peek) return;
    const it = s.items[s.i];
    const en = elimKey(e);
    if (en && it.t === "q") { e.preventDefault(); A.elim({ v: en }); return; }
    const k = (e.key || "").toLowerCase();
    if (k === "g") { A.navSheet(); return; }
    if (k === "f" && it.t !== "g") { A.flag(); return; }
    if (k === "u" && it.t !== "g") { if (s.ans[it.id] == null && s.mode !== "exam") A.preUnsure(); else if (s.ans[it.id] != null) A.unsure(); return; }
    if (k === "m") { const m = document.getElementById("memo"); if (m) { e.preventDefault(); m.focus(); } return; }
    if (k === "n" && (s.ans[it.id] != null || s.mode === "exam")) { next(); return; }
    if (it.t === "g" && !s.flip?.[it.id] && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); A.flip(); return; }
    if (it.t === "q" && /^[1-5]$/.test(e.key) && (s.mode === "exam" || s.ans[it.id] == null)) answer(+e.key);
    else if (it.t === "ox" && s.ans[it.id] == null && (e.key === "ArrowRight" || e.key === "ArrowLeft")) answer(e.key === "ArrowRight");
    else if (e.key === "ArrowLeft" && it.t !== "g") prev(); // 一問一答は答えた後だけ（答える前の ← は ×）
    else if ((e.key === "Enter" || e.key === "ArrowRight") && (s.ans[it.id] != null || s.mode === "exam") && !e.target.closest("button")) next();
  });
  // 同じ端末の別のタブが記録を書いたら読み直す（消された時は下書きなども捨てる）
  // 別のタブが記録を書いたら読み直す（見るだけのタブは、操作しているタブの記録とほかの端末の写しを読む）
  window.addEventListener("storage", e => {
    if (!e.key || e.key === LS.sess) sessCache.clear(); // 別のタブが途中答案を書いたら「進む」用の古い控えを捨てる（Web Locks の無い環境）
    if (S.uid && e.key === LS.srcs(S.uid) && RO()) { S.srcs = loadSrcs(S.uid); recompute(); softRender(); return; }
    if (e.key !== S.key) return;
    reloadLoc(); recompute();
    // 世代が進んだら、問題数に関係なく、古い下書き・答案・書き出し欄を捨てる
    if (!noticeGen("別のタブで記録が消されたので、途中の答えも消しました")) softRender();
  });
  window.addEventListener("online", () => { Sync.flush(); Load.retry(); }); // オフラインで開いた時の db と教材の読み込みもやり直す
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { commitDraft(); Sync.flush(); }
    else Sync.flush(); // ほかの端末の分を読み直す（変わった時だけ書く）
  });
  window.addEventListener("pagehide", () => commitDraft());
  document.addEventListener("focusout", () => setTimeout(() => { if (renderLater && !document.activeElement?.matches?.("textarea,input")) render(); }, 0));
  let warned = null;
  setInterval(() => {
    const el = document.getElementById("timer"), s = cur();
    if (!el || !s || s.done) return;
    if (!s.limit) { el.textContent = fmtTime(now() - s.start); return; }
    const rest = s.limit - (now() - s.start);
    el.textContent = rest < 0 ? "時間切れ" : "残り " + fmtTime(rest);
    el.classList.toggle("over", rest < 0);
    if (rest < 0 && warned !== s) { warned = s; toast("時間になりました。このまま続けて解くこともできます"); }
  }, 1000);
}

// 教材は1つずつ別々に取る（まとめ表などが遅れても、過去問は取れた時点で使える）。返らなかった物は online の時にやり直す。
const Load = {
  failed: new Set(), loading: new Set(), done: new Set(),
  get oxFailed() { return this.failed.has("ox"); },
  get notesFailed() { return this.failed.has("notes"); },
  async run(name) {
    this.failed.delete(name); this.loading.add(name);
    try { if (await this[name]() === false) this.failed.add(name); else this.done.add(name); }
    catch (err) { this.failed.add(name); console.warn("load", name, err?.message || err); }
    finally { this.loading.delete(name); try { render(); } catch (e2) { console.warn("render", e2?.message || e2); } }
  },
  expFailed: new Set(),
  retry() { for (const n of [...this.failed]) this.run(n); for (const s of this.expFailed) delete S.exp[s]; this.expFailed.clear(); render(); },
  async past() {
    const d = BASE === "data/" ? await getJSON("data/past.json") : await getJSON(`${BASE}past.json`).then(x => x || getJSON("data/past.json"));
    const cp = d && cleanPast(d);
    if (!cp) { S.msg = "過去問を読み込めませんでした。通信を確認して、もう一度読み込んでください"; return false; } // 404・中身が壊れた時も、再試行ボタンを出す
    S.past = cp.past;
    cp.past.questions.forEach(q => (S.qById[q.id] = q));
    cp.past.cases.forEach(c => (S.caseById[c.id] = c));
    // 予測に使う本番の形: 直近の全問そろった回
    S.latest = cp.past.exams.filter(e => cp.past.questions.filter(q => q.exam === e.exam).length >= EXPECTED.ABC).sort((a, b) => b.exam - a.exam)[0] || null;
    S.counts = {};
    if (S.latest) for (const q of cp.past.questions) if (q.exam === S.latest.exam) { const g = SUBJ[q.subj].group; S.counts[g] = (S.counts[g] || 0) + 1; }
    if (cp.bad) S.msg = `過去問のうち ${cp.bad}問は形が崩れていたので出していません`;
    S.loaded.past = true; this.link();
  },
  async ox() {
    const rs = await Promise.all(SUBJECTS.filter(s => !S.oxDone[s.id]).map(async s => [s, await getJSON(`${BASE}ox/${s.id}.json`)]));
    let miss = false;
    for (const [s, d] of rs) {
      if (d === undefined) { miss = true; continue; }
      S.oxDone[s.id] = 1;
      const ox = cleanOx(d);
      if (ox.length) { S.ox[s.id] = ox; ox.forEach(o => { S.oxById[o.id] = o; o.refs.forEach(r => (S.oxRef[r] ||= []).push(o.id)); }); }
    }
    S.loaded.ox = true; // 取れなかった科目の問題は、再開の時に「読み込めませんでした」と出す
    return !miss;
  },
  async notes() {
    const rs = await Promise.all(SUBJECTS.filter(s => !S.notesDone[s.id]).map(async s => [s, await getJSON(`${BASE}notes/${s.id}.json`)]));
    let miss = false;
    for (const [s, d] of rs) {
      if (d === undefined) { miss = true; continue; }
      S.notesDone[s.id] = 1;
      const nt = cleanNotes(d, s.id);
      if (nt?.cards.length) { S.notes[s.id] = nt; nt.cards.forEach(c => c.refs.forEach(r => (S.noteRef[r] ||= []).push({ subj: s.id, id: c.id, title: c.title }))); }
    }
    return !miss;
  },
  async themes() {
    const [themes, tags] = await Promise.all([getJSON("data/themes.json"), getJSON("data/tags.json")]);
    if (themes === undefined || tags === undefined) return false;
    S.tt = cleanThemes(themes, tags); this.link();
  },
  async gloss() {
    const g = await getJSON("data/glossary.json");
    if (g === undefined) return false;
    S.gloss = cleanGloss(g); S.gloss.forEach(x => (S.gById[x.id] = x)); S.gRef = glossByQ(S.gloss);
    S.loaded.gloss = !!g;
  },
  // テーマは過去問とそろってから結ぶ（どちらが先に届いても1回だけ）
  link() {
    const tt = S.tt;
    if (!tt || !S.past || S.themesLinked) return;
    S.themesLinked = true;
    S.themes = tt.themes; S.tags = tt.tags;
    for (const [subj, arr] of Object.entries(tt.themes)) for (const t of arr) S.themeById[t.id] = { ...t, subj };
    for (const [qid, ts] of Object.entries(tt.tags)) if (S.qById[qid]) for (const t of ts) (S.themeQs[t] ||= []).push(qid);
  },
};

async function boot() {
  const ui = lsGet(LS.ui);
  Object.assign(S, cleanUi(ui));
  if (!ui?.pastView) S.pastView = "subj"; // 初めて開いた時は科目から
  S.v2ui = cleanV2Ui(lsGet(LS.v2ui)); S.elimCol = lsGet(LS.elim) === true;
  initNav();
  // 操作できるのは1つのタブだけ。見るだけになった・操作できるようになった時に描き直す（検索の入力欄も作り直す）
  Active = createActive({ locks: navigator.locks, bc: typeof BroadcastChannel === "function" ? new BroadcastChannel("kaigo-active") : null, onLose: handOff,
    onChange: was => { if (Active.state === "active" && was === "readonly") Sync.activate(); document.getElementById("main").innerHTML = ""; render(); } });
  initLook(); applyFont(); bindEvents(); render();
  Sync.init();
  for (const n of ["past", "ox", "notes", "themes", "gloss"]) Load.run(n);
  registerSw();
}

// オフライン用の Service Worker。#fixture・?nosw・プレビュー（Claude の中）・file: では登録しない
function registerSw() {
  try {
    if (!("serviceWorker" in navigator) || !standalone() || location.hash === "#fixture" || new URLSearchParams(location.search).has("nosw") || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register("./sw.js").then(() => setTimeout(() => navigator.serviceWorker.controller?.postMessage({ type: "WARM_ASSETS" }), 3000)).catch(() => {});
  } catch { /* 登録できなくても学習はできる */ }
}

if (typeof document !== "undefined") boot();
