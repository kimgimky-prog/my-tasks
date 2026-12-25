// =====================================================================
// app.js : '나의 과제' 화면 동작
// ---------------------------------------------------------------------
// 순서
//   1. 작은 도구들 (날짜, 글자 다루기, 알림)
//   2. 저장 (폰 안의 localStorage)
//   3. 과제 상태 계산 (완료 / 미완료 / 늦게 완료)
//   4. 자정이 지나면 '미완료' 확정
//   5. 우편함 주고받기 (팀 → 앱, 앱 → 팀)
//   6. 붙여넣기·카톡 공유로 과제 넣기
//   7. 화면 그리기
//   8. 버튼 처리
//   9. 시작
// =====================================================================

// ---------------------------------------------------------------------
// 1. 작은 도구들
// ---------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// 날짜를 "2026-11-07" 모양으로 (폰의 시간대 기준이라 한국이면 한국 자정 기준이에요)
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const today = () => ymd(new Date());
function shiftDate(s, days) {
  const [y, m, d] = s.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + days));
}
function dateLabel(s) {
  const [y, m, d] = s.split("-").map(Number);
  const w = "일월화수목금토"[new Date(y, m - 1, d).getDay()];
  const t = today();
  const head = s === t ? "오늘 · " : s === shiftDate(t, -1) ? "어제 · " : "";
  return `${head}${m}월 ${d}일 (${w})`;
}

let toastTimer;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2400);
}

// 팀 목록. 우편함 파일의 "team" 칸에는 아래 영어 이름(civil, philo)을 써요.
const TEAMS = {
  brief: { name: "일정·브리핑팀", label: "아침 브리핑" },
  civil: { name: "공무원학습팀", label: "산업기사 문제" },
  philo: { name: "철학·서적팀", label: "습관 임무" },
  daily: { name: "매일 체크", label: "오늘 운동" },      // 팀이 올리지 않고 앱이 매일 스스로 만드는 질문
  etc:   { name: "기타", label: "기타 과제" },
};
// 팀 이름이 한글로 와도 알아듣게 바꿔요
function teamKey(t) {
  const s = String(t || "").toLowerCase();
  if (s === "brief" || s.includes("브리핑") || s.includes("매니저") || s.includes("일정")) return "brief";
  if (s === "civil" || s.includes("공무원")) return "civil";
  if (s === "philo" || s.includes("철학") || s.includes("서적")) return "philo";
  return "etc";
}

// ---------------------------------------------------------------------
// 2. 저장 : 폰 브라우저 안의 저장 공간(localStorage)에 글자로 저장해요.
//    밥 앱과 같은 주소(github.io)를 쓰지만, 저장 칸 이름이 달라서 절대 섞이지 않아요.
//    저장 모양:
//    { tasks:   {과제id: {id, date, team, title, origin, items:[문항...]}},
//      reports: {보고id: {id, date, team, title, body, read}},
//      inboxSeen: {우편함 파일 이름: 지문(sha)},   ← 이미 받은 파일인지 확인용
//                 (answers/ 폴더 파일은 "answers/이름"으로 적어서 inbox 파일과 안 섞여요)
//      teamAnswers: {답 파일 이름: {for, date, team, answeredAt, items:[{id, my, work, at}]}}
//                 ← 팀이 올린 '채팅에서 말한 답'. 과제가 아직 안 왔으면 여기 기다렸다가 과제가 오면 넣어요.
//      dirty:   {날짜: true},                        ← 우편함에 아직 못 보낸 날짜
//      daily:   {exercise: true/false, since: 날짜},  ← 매일 운동 체크 켜짐 여부, 처음 켠 날
//      skipDays: {날짜: {exercise: true, reason}},   ← 매니저가 알려 준 '일 있는 날'(운동 안 물음)
//      progress: {"날짜|팀": {date, team, updatedAt, items:[{id, name, done, rest, today, next}]}} }
//                 ← 팀이 우편함 progress/에 올린 '진척 줄'(오늘 공부를 했는지). 과제 수에는 안 세요.
//      studyLog: {"날짜|팀|항목id": {result:"O"|"X", upto, name, range, at}}
//                 ← KY가 '오늘 공부' 칸에서 누른 O/X. O=오늘 범위 전부, X=어디까지 했는지(upto). outbox의 study 칸으로 팀에 가요.
//    문항 하나에는 KY 답 말고도 via("app" 앱에서 답함 / "chat" 채팅 답을 받음)와 chatAt(채팅 답 시각)이 붙을 수 있어요.
//    예전 기록에는 이 칸들이 없는데, 없으면 '앱에서 답함'으로 봐서 예전 기록은 그대로예요.
//    우편함 설정(저장소 이름, 열쇠)은 따로 SETTINGS_KEY 칸에 둬요. 백업 파일에는 열쇠를 넣지 않아요.
// ---------------------------------------------------------------------
const STORE_KEY = "my-tasks.v1";
const SETTINGS_KEY = "my-tasks.settings";
const DEFAULT_REPO = "kimgimky-prog/my-tasks-data";
let data, cfg;

function loadData() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch {}
  data = {
    tasks: saved?.tasks || {},
    reports: saved?.reports || {},
    inboxSeen: saved?.inboxSeen || {},
    teamAnswers: saved?.teamAnswers || {},   // 새 칸: 예전 기록에 없으면 빈 칸으로 시작
    daily: saved?.daily || { exercise: true, since: today() },   // 새 칸: 처음엔 운동 체크 켜짐
    skipDays: saved?.skipDays || {},          // 새 칸
    progress: saved?.progress || {},          // 새 칸: 팀이 알려 준 진척 줄 (오늘 했는지)
    studyLog: saved?.studyLog || {},          // 새 칸: KY가 누른 공부 O/X
    dirty: saved?.dirty || {},
    lastSync: saved?.lastSync || null,
  };
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch {}
  cfg = { repo: s?.repo || DEFAULT_REPO, token: s?.token || "" };
}
function saveData() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); }
  catch { toast("폰에 저장하지 못했어요. 저장 공간을 확인해 주세요."); }
}
function saveCfg() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch {}
}

// ---------------------------------------------------------------------
// 3. 과제 상태 계산
// ---------------------------------------------------------------------
// 문항 하나의 상태
//   done=true            → "완료" (자정이 지난 뒤에 했으면 "늦게 완료")
//   missed=true, 안 함    → "미완료" (자정까지 답이 없었음)
//   그 밖                 → "할 차례"
function status(it) {
  if (it.done) return it.late ? "늦게 완료" : "완료";
  if (it.missed) return "미완료";
  return "할 차례";
}
const STATUS_CLASS = { "완료": "ok", "늦게 완료": "late", "미완료": "miss", "할 차례": "todo" };

const tasksOn = (date) => Object.values(data.tasks).filter((t) => t.date === date);
function countOn(date) {
  const items = tasksOn(date).flatMap((t) => t.items);
  return {
    total: items.length,
    done: items.filter((i) => i.done).length,
    missed: items.filter((i) => i.missed && !i.done).length,
  };
}

// 연속 달성일: 과제가 있던 날마다 '자정 안에 전부 완료'했는지 거꾸로 세어요.
// 과제가 없던 날은 건너뛰고, 오늘은 아직 안 끝났으면 세지도 끊지도 않아요.
function streak() {
  const dates = [...new Set(Object.values(data.tasks).map((t) => t.date))].sort().reverse();
  const t = today();
  let n = 0;
  for (const d of dates) {
    if (d > t) continue;
    const items = tasksOn(d).flatMap((x) => x.items);
    if (!items.length) continue;
    const allOnTime = items.every((i) => i.done && !i.late);
    if (d === t && !allOnTime) continue;
    if (allOnTime) n++; else break;
  }
  return n;
}

// 정답 비교: "③", "3", "3번"을 모두 같은 답으로 봐요. 보기 번호가 아니면 비교하지 않고 KY가 직접 표시해요.
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
function choiceNo(s) {
  const str = String(s || "").trim();
  const c = [...str].find((ch) => CIRCLED.includes(ch));
  if (c) return CIRCLED.indexOf(c) + 1;
  const m = str.match(/^\(?([1-9]|10)\)?\s*번?\.?$/);
  return m ? Number(m[1]) : null;
}
function judge(it) {
  const a = choiceNo(it.answer), b = choiceNo(it.my);
  return a && b ? a === b : null;
}

// ---------------------------------------------------------------------
// 4. 자정이 지나면 '미완료' 확정
// ---------------------------------------------------------------------
// 웹앱은 꺼져 있을 때 혼자 돌 수 없어서, 앱을 열 때와 1분마다 날짜를 확인해요.
// 오늘보다 이전 날짜인데 답이 없는 문항은 '미완료'로 바꾸고, 그 날짜를 우편함에 보낼 목록(dirty)에 넣어요.
function finalizePastDays() {
  const t = today();
  let changed = false;
  for (const task of Object.values(data.tasks)) {
    if (task.date >= t) continue;
    for (const it of task.items) {
      if (!it.done && !it.missed) { it.missed = true; data.dirty[task.date] = true; changed = true; }
    }
  }
  if (changed) saveData();
  return changed;
}

// ---------------------------------------------------------------------
// 5. 우편함 주고받기
// ---------------------------------------------------------------------
// 우편함 파일(팀이 쓴 JSON) 하나를 앱 안으로 넣어요.
// 같은 파일을 팀이 고쳐서 다시 올리면, 문항 내용은 새로 바꾸되 KY가 쓴 답은 그대로 둬요.
function importInbox(name, text) {
  const o = JSON.parse(text);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : name.slice(0, 10);
  const team = teamKey(o.team);
  const id = "in:" + name;
  if (o.type === "report") {
    const old = data.reports[id];
    data.reports[id] = { id, date, team, title: o.title || "보고", body: o.body || "", read: old ? old.read && old.body === o.body : false };
    return;
  }
  const old = data.tasks[id];
  const items = (Array.isArray(o.items) ? o.items : []).map((x, i) => {
    const itemId = String(x.id ?? i + 1);
    const prev = old?.items.find((p) => p.id === itemId);
    return {
      ...blankItem(),
      ...(prev || {}),
      id: itemId,
      q: x.question || x.q || "",
      choices: Array.isArray(x.choices) ? x.choices : [],
      answer: x.answer ?? "",
      explain: x.explain || "",
      kind: x.kind || (team === "philo" ? "habit" : "quiz"),
    };
  });
  data.tasks[id] = { id, date, team, title: o.title || TEAMS[team].label, origin: "우편함", items, folded: old?.folded };
  if (date < today()) finalizePastDays();
}
function blankItem() {
  return { my: "", work: "", done: false, doneAt: null, missed: false, late: false, correct: null, reveal: false };
}

// ---- 채팅에서 말한 답 받기 (answers/ 폴더) ----
// KY가 문제를 앱 대신 팀 채팅에서 풀면, 팀 Claude가 answers/에 '답 입력' 파일을 올려요.
// 파일 이름은 과제 파일과 똑같이 써요. 예) 과제 inbox/2026-12-22-civil-quiz.json → 답 answers/2026-12-22-civil-quiz.json
// 앱은 그 답을 '내가 앱에서 낸 답'처럼 넣고(via="chat"), outbox 결과에도 똑같이 보내요.
// 팀은 outbox에 직접 쓰지 않아요. outbox는 언제나 앱만 써요.
function importAnswers(name, text) {
  const o = JSON.parse(text);
  if (!Array.isArray(o.items)) throw new Error("items 없음");
  data.teamAnswers[name] = {
    for: String(o.for || name),                 // 어느 과제 파일의 답인지 (안 적으면 같은 이름)
    date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : name.slice(0, 10),
    team: teamKey(o.team),
    answeredAt: o.answeredAt || null,           // KY가 채팅에서 답한 시각 (자정 안에 했는지 보는 데 써요)
    items: o.items.map((x) => ({
      id: String(x.id ?? ""),
      my: String(x.myAnswer ?? x.my ?? "").trim(),
      work: String(x.work ?? "").trim(),
      at: x.answeredAt || null,
    })),
  };
}

// 답 파일이 가리키는 과제 찾기: ① 같은 이름의 우편함 과제 ② 없으면 같은 날·같은 팀 과제가 딱 하나일 때 그것
function answerTarget(slip) {
  const exact = data.tasks["in:" + slip.for];
  if (exact) return exact;
  const same = tasksOn(slip.date).filter((t) => t.team === slip.team);
  return same.length === 1 ? same[0] : null;
}

// 받아 둔 채팅 답을 과제에 넣어요. 바뀐 게 있으면 true.
// 규칙: 같은 문항을 앱에서 이미 풀었으면(via가 "chat"이 아닌 완료) 앱 답이 이겨요. 채팅 답은 건드리지 않아요.
//       KY가 '고치기'를 눌러 고치는 중인 문항도 건드리지 않아요.
function applyTeamAnswers() {
  let changed = false;
  for (const slip of Object.values(data.teamAnswers)) {
    const task = answerTarget(slip);
    if (!task) continue;                          // 과제가 아직 안 왔으면 다음 확인 때 다시 시도
    for (const a of slip.items) {
      const it = task.items.find((x) => x.id === a.id);
      if (!it || !a.my || it.editing) continue;
      if (it.done && it.via !== "chat") continue; // 앱에서 푼 답이 우선
      const at = a.at || slip.answeredAt || null;
      if (it.via === "chat" && it.my === a.my && it.work === a.work && it.chatAt === at) continue; // 이미 넣은 그대로
      const atDate = at && !isNaN(new Date(at)) ? ymd(new Date(at)) : null;
      it.my = a.my;
      it.work = a.work;
      it.done = true;
      it.via = "chat";
      it.chatAt = at;
      it.doneAt = atDate ? new Date(at).toISOString() : (it.doneAt || new Date().toISOString());
      // 채팅에서 답한 시각이 있으면 그 날짜로 '완료/늦게 완료'를 정해요 (앱을 늦게 열어도 제때 한 건 제때로)
      it.late = atDate ? atDate > task.date : (task.date < today() || it.missed);
      if (it.kind === "quiz") it.correct = judge(it);
      data.dirty[task.date] = true;
      changed = true;
    }
  }
  return changed;
}

// ---- 매일 운동 체크 ----
// 팀이 올리는 과제가 아니라 앱이 날마다 스스로 만드는 O/X 질문이에요. (운동 기록 자체는 Life 앱에 있고, 여기는 했는지만)
// 과제 id는 "daily:exercise:날짜" 라서 날마다 하나뿐이고, 다른 과제처럼 자정이 지나면 '미완료'로 확정돼요.
// 매니저가 '일 있는 날'을 우편함 skip/날짜.json 으로 알려 주면 그날은 묻지 않고 미완료로도 세지 않아요.
const EXERCISE_Q = "오늘 운동 완료했나요? (O/X)";
const dailyId = (date) => "daily:exercise:" + date;
const isDaily = (task) => task.id.startsWith("daily:");

// 오늘(과 앱을 못 연 최근 며칠)의 운동 질문을 만들고, 쉬는 날로 바뀐 날의 질문은 치워요. 바뀌면 true.
function ensureDaily() {
  let changed = false;
  const t = today();
  // (1) 쉬는 날(skip)인데 질문이 있으면: 아직 답 안 했으면 지워요. 이미 답했으면(그래도 운동함) 남겨요.
  for (const [date, sk] of Object.entries(data.skipDays)) {
    const task = data.tasks[dailyId(date)];
    if (sk.exercise && task && !task.items.some((i) => i.done)) {
      delete data.tasks[task.id]; data.dirty[date] = true; changed = true;
    }
  }
  if (!data.daily.exercise) return changed;
  // (2) 앱을 며칠 못 열었으면 그 날들도 만들어서 '미완료'로 남겨요 (최대 7일, 기능 켠 날 이전은 안 만듦)
  for (let back = 6; back >= 0; back--) {
    const date = shiftDate(t, -back);
    if (date < (data.daily.since || t)) continue;
    if (data.tasks[dailyId(date)] || data.skipDays[date]?.exercise) continue;
    const id = dailyId(date);
    data.tasks[id] = {
      id, date, team: "daily", title: "오늘 운동", origin: "매일 체크",
      items: [{ ...blankItem(), id: "exercise", q: EXERCISE_Q, choices: [], answer: "", explain: "", kind: "habit", oxText: ["O 했어요", "X 못 했어요"] }],
    };
    data.dirty[date] = true; changed = true;
  }
  if (changed) { finalizePastDays(); saveData(); }
  return changed;
}

// 우편함 skip/ 파일 하나 → 쉬는 날 기록. 예) {"date":"2026-12-24","skip":["exercise"],"reason":"알바"}
function importSkip(name, text) {
  const o = JSON.parse(text);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : name.slice(0, 10);
  const list = Array.isArray(o.skip) ? o.skip : ["exercise"];   // 안 적으면 운동으로 봐요
  data.skipDays[date] = { exercise: list.includes("exercise"), reason: String(o.reason || "") };
}

// ---- 진척 줄 받기 (progress/ 폴더) ----
// 공무원학습팀이 'OO 진척(M/D): 오늘 완료 … / 내일 범위 …' 줄을 갱신할 때마다
// 우편함 progress/날짜-팀.json 으로도 올려 줘요. 앱은 그걸 읽어 항목마다 ✓(오늘 함) / ○(아직)를 보여 줘요.
// 예) {"date":"2026-12-23","team":"civil","items":[{"id":"a","name":"과목 A","done":true,"today":"Day 24~27","next":"Day 28~31"}]}
// 항목 이름은 파일에 적힌 대로 보여 줘요. 그래서 공개 저장소인 앱 코드에는 과목 이름을 적지 않아요.
// 보여 주기만 해요: 과제 수·연속 달성·outbox 결과에는 넣지 않아요. (했는지는 팀이 이미 알고 있으니까요)
function importProgress(name, text) {
  const o = JSON.parse(text);
  if (!Array.isArray(o.items)) throw new Error("items 없음");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : name.slice(0, 10);
  const team = teamKey(o.team || name.slice(11).replace(/\.json$/, ""));
  data.progress[date + "|" + team] = {
    date, team,
    updatedAt: o.updatedAt || null,
    items: o.items.map((x, i) => ({
      id: String(x.id ?? i + 1),
      name: String(x.name || x.id || "항목").slice(0, 30),
      done: x.done === true,            // true일 때만 ✓. 빠지거나 false면 아직 안 함
      rest: x.rest === true,            // 그날 쉬는 날이면 true (✓도 ○도 아닌 '쉬는 날')
      today: String(x.today || "").slice(0, 80),   // 오늘 범위 (예: "Day 24~27")
      next: String(x.next || "").slice(0, 80),     // 내일 범위
    })),
  };
}

// 이 날짜에 보여 줄 진척 목록 → [{team, updatedAt, guessed, items}]
//   그날 파일이 있으면 그대로.
//   오늘인데 아직 파일이 없으면, 가장 최근 파일의 항목을 '아직 기록 없음'으로 보여 줘요
//   (그 파일의 '내일 범위'가 곧 오늘 범위라서 같이 보여 줘요). 지난날은 파일이 없으면 안 보여 줘요.
function progressOn(date) {
  const out = [];
  const teams = [...new Set(Object.values(data.progress).map((p) => p.team))];
  for (const team of teams) {
    const exact = data.progress[date + "|" + team];
    if (exact) { out.push({ ...exact, guessed: false }); continue; }
    if (date !== today()) {
      // 지난날인데 팀 파일이 없으면: KY가 그날 O/X를 눌렀던 항목만 그때 적어 둔 이름·범위로 보여 줘요
      const logs = Object.entries(data.studyLog).filter(([k]) => k.startsWith(date + "|" + team + "|"));
      if (logs.length) out.push({ date, team, updatedAt: null, guessed: true,
        items: logs.map(([k, v]) => ({ id: k.split("|")[2], name: v.name, done: false, rest: false, today: v.range || "", next: "" })) });
      continue;
    }
    const prev = Object.values(data.progress).filter((p) => p.team === team && p.date < date).sort((a, b) => a.date.localeCompare(b.date)).pop();
    if (!prev || prev.date < shiftDate(date, -7)) continue;   // 일주일 넘게 소식이 없으면(쉬는 중) 안 보여 줘요
    out.push({
      date, team, updatedAt: null, guessed: true,
      items: prev.items.map((x) => ({ ...x, done: false, rest: false, today: x.next, next: "" })),
    });
  }
  return out;
}

// 앱 → 팀: 그날의 결과를 outbox/날짜.json 으로 만들어요 (팀 Claude가 읽는 파일)
function outboxJson(date) {
  const summary = {};
  const items = [];
  for (const task of tasksOn(date)) {
    const tn = TEAMS[task.team].name;
    summary[tn] ||= { total: 0, done: 0, missed: 0 };
    for (const it of task.items) {
      const st = status(it);
      summary[tn].total++;
      if (it.done) summary[tn].done++;
      if (st === "미완료") summary[tn].missed++;
      items.push({
        team: task.team, teamName: tn, title: task.title, source: task.id.startsWith("in:") ? task.id.slice(3) : isDaily(task) ? "매일 체크" : "붙여넣기",
        itemId: it.id, question: it.q.slice(0, 300), status: st,
        myAnswer: it.my, work: it.work, correctAnswer: it.answer || null, correct: it.correct, doneAt: it.doneAt,
        answeredIn: it.done ? (it.via === "chat" ? "chat" : "app") : null,   // 답을 어디서 냈는지 (채팅 답이면 "chat")
      });
    }
  }
  // 쉬는 날이면 팀이 알 수 있게 적어 둬요 (예: "skipped": ["exercise"])
  const skipped = data.skipDays[date]?.exercise ? ["exercise"] : [];
  // KY가 '오늘 공부' 칸에서 누른 O/X (팀이 읽고 다음 범위를 정해요). 우편함 README 1-4절 참고.
  const study = Object.entries(data.studyLog).filter(([k]) => k.startsWith(date + "|")).map(([k, v]) => {
    const [, team, itemId] = k.split("|");
    return { team, itemId, name: v.name, range: v.range || null, result: v.result, upto: v.result === "X" ? v.upto : null, at: v.at };
  });
  return JSON.stringify({ date, app: "나의 과제", updatedAt: new Date().toISOString(), finalized: date < today(), summary, items, skipped, study }, null, 2);
}

let syncing = false, syncTimer = null;
function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 2500); }

async function sync(manual = false) {
  if (!cfg.token) { renderSyncLine(); if (manual) openSettings(); return; }
  if (syncing) return;
  syncing = true; renderSyncLine("우편함 확인 중…");
  try {
    // (1) 팀 → 앱 : 새 파일이나 고쳐진 파일만 받아요
    let got = 0;
    for (const f of await Mailbox.listInbox(cfg)) {
      if (data.inboxSeen[f.name] === f.sha) continue;
      const file = await Mailbox.readFile(cfg, "inbox/" + f.name);
      if (!file) continue;
      try { importInbox(f.name, file.text); got++; }
      catch { console.warn("우편함 파일 모양이 달라서 건너뜀:", f.name); }
      data.inboxSeen[f.name] = f.sha;
    }
    // (1-1) 팀 → 앱 : 채팅에서 말한 답(answers/). 새 파일이나 고쳐진 파일만 받아요.
    let gotAns = 0;
    for (const f of await Mailbox.listAnswers(cfg)) {
      const key = "answers/" + f.name;
      if (data.inboxSeen[key] === f.sha) continue;
      const file = await Mailbox.readFile(cfg, key);
      if (!file) continue;
      try { importAnswers(f.name, file.text); gotAns++; }
      catch { console.warn("답 파일 모양이 달라서 건너뜀:", f.name); }
      data.inboxSeen[key] = f.sha;
    }
    if (applyTeamAnswers()) got += gotAns || 0;
    // (1-2) 매니저 → 앱 : 운동을 묻지 않을 '일 있는 날'(skip/)
    for (const f of await Mailbox.listSkip(cfg)) {
      const key = "skip/" + f.name;
      if (data.inboxSeen[key] === f.sha) continue;
      const file = await Mailbox.readFile(cfg, key);
      if (!file) continue;
      try { importSkip(f.name, file.text); }
      catch { console.warn("쉬는 날 파일 모양이 달라서 건너뜀:", f.name); }
      data.inboxSeen[key] = f.sha;
    }
    // (1-3) 팀 → 앱 : 진척 줄(progress/). 오늘 공부를 했는지 ✓ 표시에 써요. 고쳐 올리면 지문(sha)이 바뀌어서 다시 받아요.
    for (const f of await Mailbox.listProgress(cfg)) {
      const key = "progress/" + f.name;
      if (data.inboxSeen[key] === f.sha) continue;
      const file = await Mailbox.readFile(cfg, key);
      if (!file) continue;
      try { importProgress(f.name, file.text); }
      catch { console.warn("진척 파일 모양이 달라서 건너뜀:", f.name); }
      data.inboxSeen[key] = f.sha;
    }
    ensureDaily();
    // (2) 앱 → 팀 : 바뀐 날짜의 결과를 보내요
    finalizePastDays();
    for (const date of Object.keys(data.dirty)) {
      await Mailbox.writeFile(cfg, `outbox/${date}.json`, outboxJson(date), `나의 과제: ${date} 결과`);
      delete data.dirty[date];
    }
    data.lastSync = new Date().toISOString();
    saveData();
    render();
    if (got) toast(`새 과제·보고·채팅 답 ${got}개를 받았어요.`);
    else if (manual) toast("우편함 확인 완료");
  } catch (e) {
    saveData();
    renderSyncLine("우편함 오류: " + e.message);
    if (manual) toast(e.message);
  } finally {
    syncing = false;
  }
}
// 내 답이 바뀐 날짜를 '보낼 목록'에 넣고 잠시 뒤 보내요
function markDirty(date) { data.dirty[date] = true; saveData(); syncSoon(); }

// ---------------------------------------------------------------------
// 6. 붙여넣기·카톡 공유로 과제 넣기
// ---------------------------------------------------------------------
// 폰에서 복사하면 줄바꿈이 사라지는 일이 있어서(밥 앱에서 겪은 문제), 줄바꿈 없이도 읽게 만들었어요.
//
// 산업기사 문제 예)  "문제 1. 키의 종류 중 … ① 묻힘 키 ② 안장 키 ③ 접선 키 ④ 원뿔 키  정답: ③  해설: …"
//   → "문제 N" 또는 "QN"으로 여러 문제를 나누고, ①~⑩으로 보기를, "정답:"으로 답을, "해설:"로 풀이를 찾아요.
// 습관 임무 예)      "습관 임무: 책 10쪽 읽고 한 줄 쓰기"  → 줄마다 임무 하나
function parsePaste(text, team) {
  const src = String(text || "").replace(/\r/g, "").trim();
  if (!src) return [];
  if (team === "philo") {
    return src.split(/\n+/)
      .map((l) => l.replace(/^\s*[-•·*]\s*/, "").replace(/^(습관\s*임무|임무)\s*[:：]?\s*/, "").trim())
      .filter(Boolean)
      .map((q, i) => ({ ...blankItem(), id: String(i + 1), q, choices: [], answer: "", explain: "", kind: "habit" }));
  }
  let parts = src.split(/(?=(?:^|\s)(?:\[?\s*문제\s*\d+|Q\s*\d+)\s*[.):\]번]?\s)/i).map((p) => p.trim()).filter(Boolean);
  // 맨 앞에 "[산업기사 매일 문제]" 같은 제목만 있는 조각은 문제가 아니라서 빼요
  if (parts.length > 1 && !/^(?:\[?\s*문제\s*\d+|Q\s*\d+)/i.test(parts[0]) && !/[①-⑩?？]|정답/.test(parts[0])) parts.shift();
  if (!parts.length) parts = [src];
  return parts.map((p, i) => {
    const ansAt = p.search(/(?:정답|답)\s*[:：]/);
    const expAt = p.search(/해설\s*[:：]?/);
    const cut = [ansAt, expAt].filter((x) => x >= 0);
    let stem = cut.length ? p.slice(0, Math.min(...cut)) : p;
    let answer = "";
    if (ansAt >= 0) {
      const m = p.slice(ansAt).match(/(?:정답|답)\s*[:：]\s*([①-⑩]|\(?\d{1,2}\)?\s*번?|[^\s,.]+)/);
      answer = m ? m[1].trim() : "";
    }
    const explain = expAt >= 0 ? p.slice(expAt).replace(/^해설\s*[:：]?\s*/, "").trim() : "";
    // 보기 ①②③④ 나누기
    const bits = stem.split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/);
    const choices = bits.length > 1 ? bits.slice(1).map((c) => c.trim()) : [];
    stem = bits[0].trim();
    return { ...blankItem(), id: String(i + 1), q: stem, choices, answer, explain, kind: "quiz" };
  });
}

// ---------------------------------------------------------------------
// 7. 화면 그리기
// ---------------------------------------------------------------------
let viewDate = today();

function render() {
  const t = today();
  $("dateLabel").textContent = dateLabel(viewDate);
  $("todayBtn").hidden = viewDate === t;
  $("nextDay").disabled = viewDate >= t;

  const c = countOn(viewDate);
  $("sumLabel").textContent = viewDate === t ? "오늘 과제" : "이날 과제";
  $("sumBig").innerHTML = `${c.done}<small>/${c.total}</small>`;
  $("meterBar").style.width = c.total ? `${Math.round((c.done / c.total) * 100)}%` : "0%";
  const s = streak();
  $("streak").innerHTML = s ? `<b>${s}</b>일 연속<br><span>자정 안에 다 함</span>` : `<span>연속 달성<br>아직 없음</span>`;
  renderSyncLine();
  renderBrief();
  renderProgress();
  renderReports();
  renderTasks();
}

function renderSyncLine(msg) {
  const el = $("syncLine");
  if (msg) { el.textContent = msg; return; }
  if (!cfg.token) { el.innerHTML = `우편함 연결 전이에요. <button class="link" data-act="settings">⚙ 연결하기</button>`; return; }
  const pend = Object.keys(data.dirty).length;
  const when = data.lastSync ? new Date(data.lastSync).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "아직 안 함";
  // 지난날 미완료가 있으면 알려 줘요
  const missDates = [...new Set(Object.values(data.tasks).filter((x) => x.items.some((i) => i.missed && !i.done)).map((x) => x.date))].sort();
  const miss = missDates.length ? ` · <button class="link" data-goto="${missDates[missDates.length - 1]}">미완료 있는 날 ${missDates.length}일</button>` : "";
  el.innerHTML = `우편함 확인 ${esc(when)}${pend ? ` · 보낼 결과 ${pend}일치 대기` : ""}${miss}`;
}

// 오늘 브리핑: 일정·브리핑팀(brief)이 올린 보고 중 이 날짜의 마지막 것을 맨 위에 크게 보여 줘요.
// 브리핑은 날짜별로 저장돼서 ‹ › 로 지난 날 브리핑도 다시 볼 수 있어요.
function renderBrief() {
  const list = Object.values(data.reports).filter((r) => r.team === "brief" && r.date === viewDate).sort((a, b) => a.id.localeCompare(b.id));
  const r = list[list.length - 1];
  $("briefBox").hidden = !r;
  if (!r) return;
  $("briefTitle").textContent = viewDate === today() ? "오늘 브리핑" : "이날 브리핑";
  $("briefMeta").textContent = r.title && r.title !== "아침 브리핑" ? r.title : "";
  $("briefBody").innerHTML = simpleMarkdown(r.body);
  const body = $("briefBody");
  body.classList.add("collapsed");
  $("briefMore").textContent = "전체 보기";
  // 짧으면 '전체 보기' 버튼을 숨겨요
  requestAnimationFrame(() => { $("briefMore").hidden = body.scrollHeight <= body.clientHeight + 4; });
  if (!r.read) { r.read = true; saveData(); }
}
// 브리핑 글을 보기 좋게: "# 제목", "- 항목", **굵게** 정도만 알아들어요 (나머지는 글자 그대로)
function simpleMarkdown(text) {
  return String(text || "").split("\n").map((line) => {
    let h = esc(line).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    if (/^#{1,6}\s/.test(line)) return `<div class="bh">${h.replace(/^#{1,6}\s/, "")}</div>`;
    if (/^\s*[-•*]\s/.test(line)) return `<div class="bl">• ${h.replace(/^\s*[-•*]\s/, "")}</div>`;
    return line.trim() ? `<div>${h}</div>` : `<div class="gap"></div>`;
  }).join("");
}

// 오늘 공부 진척: 항목마다 ✓(오늘 완료) / ◐(어디까지 함) / 빈 동그라미(아직) / 쉼 을 한 줄씩 보여 줘요.
// 아직 안 한 항목에는 O/X 버튼이 있어요. O = 오늘 범위 전부 완료, X = 어디까지 했는지 적기(예: 075쪽, Day 25).
// KY가 누른 값은 팀 파일보다 먼저 보여요(팀이 아직 갱신 안 했어도 바로 ✓). 팀은 outbox의 study 칸을 읽어요.
let studyInputKey = null;   // X를 눌러 '어디까지' 칸을 펼친 항목
function renderProgress() {
  const groups = progressOn(viewDate);
  const typed = $("studyUpto")?.value || "";   // 우편함 확인으로 화면을 다시 그려도 쓰던 글자는 남게
  $("progressBox").hidden = !groups.length;
  if (!groups.length) return;
  $("progressTitle").textContent = viewDate === today() ? "오늘 공부" : "이날 공부";
  const fmtTime = (s) => s && !isNaN(new Date(s)) ? new Date(s).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "";
  $("progress").innerHTML = groups.map((g) => {
    const when = g.guessed ? (viewDate === today() ? "오늘 기록 아직 없음" : "") : (fmtTime(g.updatedAt) ? `${fmtTime(g.updatedAt)} 갱신` : "");
    const rows = g.items.map((x) => {
      const key = `${viewDate}|${g.team}|${x.id}`;
      const mine = data.studyLog[key];            // KY가 누른 O/X
      let st, mark, word;
      if (x.rest) { st = "rest"; mark = "쉼"; word = "쉬는 날"; }
      else if (mine?.result === "O" || (!mine && x.done)) { st = "ok"; mark = "✓"; word = mine ? "오늘 완료 (내가 체크)" : "오늘 완료"; }
      else if (mine?.result === "X") { st = "part"; mark = "◐"; word = mine.upto ? `${mine.upto}까지 함` : "못 함"; }
      else { st = "todo"; mark = ""; word = g.guessed ? "기록 없음" : "아직"; }
      const range = [x.today && (st === "ok" ? `한 곳 ${x.today}` : `오늘 ${x.today}`), x.next && `내일 ${x.next}`].filter(Boolean).join(" · ");
      // 버튼: 쉬는 날이 아니고, 아직 내가 안 눌렀고, 팀도 완료로 안 적었을 때
      const canAsk = !x.rest && !mine && !x.done;
      let act = "";
      if (canAsk && studyInputKey === key) {
        act = `<div class="pinput"><input id="studyUpto" placeholder="어디까지? 예) 075쪽, Day 25" maxlength="40" enterkeyhint="done">
          <button class="btn small primary" data-act="studySave">저장</button><button class="btn small" data-act="studyCancel">취소</button></div>`;
      } else if (canAsk) {
        act = `<div class="pox"><button class="btn small oxbtn o" data-act="studyO">O 다 했어요</button><button class="btn small oxbtn x" data-act="studyX">X 어디까지</button></div>`;
      } else if (mine) {
        act = `<button class="link small pfix" data-act="studyFix">고치기</button>`;
      }
      return `<div class="prow ${st}" data-pkey="${esc(key)}" data-pname="${esc(x.name)}" data-prange="${esc(x.today)}"><span class="pmark" aria-hidden="true">${mark}</span>
        <span class="pname">${esc(x.name)}</span><span class="pword">${esc(word)}</span>
        ${range ? `<span class="prange">${esc(range)}</span>` : ""}${act}</div>`;
    }).join("");
    return `<div class="pgroup"><div class="phead"><span class="team">${esc(TEAMS[g.team].name)}</span><span class="muted small">${esc(when)}</span></div>${rows}</div>`;
  }).join("");
  if (studyInputKey && $("studyUpto")) { $("studyUpto").value = typed; $("studyUpto").focus(); }
}
// O/X 저장: 날짜를 '보낼 목록'에 넣어 outbox로 보내요
function saveStudy(row, result, upto = "") {
  const key = row.dataset.pkey;
  data.studyLog[key] = { result, upto: String(upto).trim().slice(0, 40), name: row.dataset.pname, range: row.dataset.prange, at: new Date().toISOString() };
  studyInputKey = null;
  markDirty(key.slice(0, 10));
  render();
}

function renderReports() {
  const list = Object.values(data.reports).filter((r) => r.date === viewDate && r.team !== "brief");
  $("reportsBox").hidden = !list.length;
  $("reports").innerHTML = list.map((r) => `
    <details class="report${r.read ? "" : " unread"}" data-report="${esc(r.id)}">
      <summary><span class="team">${esc(TEAMS[r.team].name)}</span> ${esc(r.title)}${r.read ? "" : ` <span class="dot">새 보고</span>`}</summary>
      <div class="body">${esc(r.body)}</div>
    </details>`).join("");
}

function renderTasks() {
  const list = tasksOn(viewDate);
  if (!list.length) {
    $("tasks").innerHTML = `<div class="empty">이날 과제가 없어요.<br>${cfg.token ? "팀이 우편함에 올리면 여기 떠요. ⟳로 새로고침할 수 있어요." : "아래 ‘+ 과제 붙여넣기’로 넣거나, ⚙에서 우편함을 연결해 주세요."}</div>`;
    return;
  }
  // 팀 순서: 공무원학습팀 → 철학·서적팀 → 기타
  const order = Object.keys(TEAMS);
  list.sort((a, b) => order.indexOf(a.team) - order.indexOf(b.team));
  $("tasks").innerHTML = list.map((task) => {
    // 접기: KY가 직접 접거나 펼친 건 그대로 기억하고, 정한 적 없으면 '다 했으면 접힘, 남았으면 펼침'
    const doneN = task.items.filter((it) => it.done).length;
    const folded = task.folded ?? (doneN === task.items.length);
    return `
    <section class="card${folded ? " folded" : ""}" data-task="${esc(task.id)}">
      <div class="cardhead">
        <button class="foldbtn" data-act="fold" aria-expanded="${!folded}">
          <span class="team">${esc(TEAMS[task.team].name)}</span>
          <h2>${esc(task.title)}</h2>
          <span class="foldline"><span class="fold-arrow">${folded ? "▸" : "▾"}</span> ${doneN}/${task.items.length} 완료 · ${folded ? "펼치기" : "접기"}</span>
        </button>
        ${isDaily(task) ? "" : `<button class="link small" data-act="delTask">지우기</button>`}
      </div>
      ${folded ? "" : task.items.map((it) => itemHtml(task, it)).join("") + `<p class="origin">${isDaily(task) ? "앱이 매일 묻는 질문 · ⚙에서 끌 수 있어요" : `${esc(task.origin)}에서 받음`}</p>`}
    </section>`;
  }).join("");
}

// 질문 끝에 'O/X'가 붙은 습관 질문인지 (예: "오늘 폰 다른 방에 두기 지켰나요? O/X")
function isOX(it) {
  return it.kind !== "quiz" && /[OＯ○]\s*[\/／]\s*[XＸ×]/i.test(it.q || "");
}

// ---- 보기 버튼 (숫자를 키보드로 치지 않고 눌러서 고르기) ----
// 고른 번호는 '답 제출'을 누르기 전까지 여기(메모리)에만 둬요.
// 그래야 새 과제를 받아 화면이 다시 그려져도 고른 게 안 사라지고, 저장된 기록도 안 바뀌어요.
const picks = {};   // { "과제id|문항id": 번호(1부터) }
const pickKey = (task, it) => `${task.id}|${it.id}`;
function pickedNo(task, it) {
  const k = pickKey(task, it);
  if (k in picks) return picks[k];          // 방금 누른 번호 (0이면 선택 취소)
  return choiceNo(it.my);                    // '고치기'로 들어오면 전에 낸 답이 골라져 있어요
}
// 보기 글 맨 앞의 "①", "1.", "(1)" 같은 번호는 떼고 글만 남겨요 (번호는 왼쪽 동그라미에 크게 따로 보여 줘요)
const choiceText = (c) => String(c).replace(/^\s*(?:[①-⑩]|\((?:[1-9]|10)\)|(?:[1-9]|10)[.)](?!\d))\s*/, "");
function choicesHtml(it, picking, picked) {
  if (!picking) {
    // 이미 푼 문항: 내가 고른 보기와 정답을 표시만 해요 (누를 수 없음)
    const mine = choiceNo(it.my), right = choiceNo(it.answer);
    return `<ol class="choices">${it.choices.map((c, i) => {
      const n = i + 1;
      const cls = [n === mine ? "mine" : "", it.done && n === right ? "right" : ""].filter(Boolean).join(" ");
      return `<li${cls ? ` class="${cls}"` : ""}><span class="cno">${CIRCLED[i] || n}</span><span class="ctext">${esc(choiceText(c))}</span></li>`;
    }).join("")}</ol>`;
  }
  return `<div class="choices pick" role="radiogroup" aria-label="보기 고르기">${it.choices.map((c, i) => {
    const n = i + 1, on = n === picked;
    return `<button type="button" class="choice${on ? " on" : ""}" role="radio" aria-checked="${on}" data-act="pick" data-n="${n}"><span class="cno">${CIRCLED[i] || n}</span><span class="ctext">${esc(choiceText(c))}</span></button>`;
  }).join("")}</div>`;
}

function itemHtml(task, it) {
  const st = status(it);
  const via = it.done && it.via === "chat" ? `<span class="chip via">채팅에서 푼 답</span>` : "";
  const head = `<div class="itemhead"><span class="chip ${STATUS_CLASS[st]}">${st}</span>${via}${task.items.length > 1 ? `<span class="qno">${esc(it.id)}번</span>` : ""}</div>`;
  const key = `data-item="${esc(it.id)}"`;
  // 보기가 있는 퀴즈를 아직 안 풀었으면(또는 고치는 중이면) 보기 자체를 큰 버튼으로 보여 줘요.
  const picking = it.kind === "quiz" && it.choices.length > 0 && (!it.done || it.editing);
  const picked = picking ? pickedNo(task, it) : null;
  const q = `<p class="q">${esc(it.q)}</p>${it.choices.length ? choicesHtml(it, picking, picked) : ""}`;

  // 이미 답한 문항: 내 답 + (퀴즈면) 정답·해설
  if (it.done && !it.editing) {
    let result = "";
    if (it.kind === "quiz") {
      const mark = it.correct === true ? `<span class="chip ok">맞음</span>` : it.correct === false ? `<span class="chip miss">틀림</span>` : "";
      const self = it.correct === null ? `<div class="row"><button class="btn small" data-act="markRight">맞았어요</button><button class="btn small" data-act="markWrong">틀렸어요</button></div>` : "";
      result = it.answer || it.explain
        ? `<div class="answer">${mark}<div>정답: <b>${esc(it.answer || "-")}</b></div>${it.explain ? `<div class="explain">${esc(it.explain)}</div>` : ""}${self}</div>`
        : `<div class="answer muted">정답이 아직 없어요.${self}</div>`;
    }
    return `<div class="item" ${key}>${head}${q}
      <div class="mine"><div class="label">${it.kind === "quiz" ? "내 답" : "내 기록"}</div><div class="mytext">${esc(it.my) || "(빈칸)"}</div>
      ${it.work ? `<div class="label">풀이</div><div class="mytext">${esc(it.work)}</div>` : ""}</div>
      ${result}
      <button class="link small" data-act="edit">고치기</button></div>`;
  }

  // 아직 안 한 문항: 입력 칸
  const form = picking
    // 보기 버튼으로 고른 번호는 숨은 칸에 ①②③ 모양으로 들어가요(정답 "①"과 바로 비교돼요).
    ? `<input type="hidden" data-field="my" value="${picked ? CIRCLED[picked - 1] : ""}">
       <label class="label">풀이 (선택)<textarea class="in" data-field="work" rows="3" placeholder="어떻게 풀었는지 적어 두면 복습할 때 좋아요">${esc(it.work)}</textarea></label>
       <button class="btn primary" data-act="submit">답 제출</button>`
    : it.kind === "quiz"
    ? `<label class="label">내 답 <input class="in" data-field="my" value="${esc(it.my)}" placeholder="예: ③" enterkeyhint="done"></label>
       <label class="label">풀이 (선택)<textarea class="in" data-field="work" rows="3" placeholder="어떻게 풀었는지 적어 두면 복습할 때 좋아요">${esc(it.work)}</textarea></label>
       <button class="btn primary" data-act="submit">답 제출</button>`
    : isOX(it)
    // 'O/X' 로 묻는 습관 질문: 버튼 한 번으로 답해요. 메모는 쓰고 싶을 때만.
    ? `<div class="ox"><button class="btn oxbtn o" data-act="ox" data-v="O">${esc(it.oxText?.[0] || "O 지켰어요")}</button><button class="btn oxbtn x" data-act="ox" data-v="X">${esc(it.oxText?.[1] || "X 못 했어요")}</button></div>
       <label class="label">메모 (선택)<textarea class="in" data-field="work" rows="2" placeholder="어땠는지 한 줄">${esc(it.work)}</textarea></label>`
    : `<label class="label">답변·기록<textarea class="in" data-field="my" rows="3" placeholder="오늘 한 것, 느낀 점">${esc(it.my)}</textarea></label>
       <button class="btn primary" data-act="submit">완료</button>`;
  return `<div class="item" ${key}>${head}${q}<div class="form">${form}</div>
    ${it.missed ? `<p class="hint">자정이 지나 미완료로 기록됐어요. 지금 해도 ‘늦게 완료’로 남아요.</p>` : ""}</div>`;
}

// 아래에서 올라오는 창
function openSheet(html) {
  $("sheet").innerHTML = html;
  $("scrim").hidden = false;
  document.body.classList.add("locked");
}
function closeSheet() {
  $("scrim").hidden = true;
  document.body.classList.remove("locked");
}

function openPaste(prefill = "") {
  const guess = /습관|임무/.test(prefill) ? "philo" : "civil";
  openSheet(`
    <h2>과제 붙여넣기</h2>
    <p class="muted">카톡이나 문서에서 복사한 글을 그대로 붙여넣으세요. 카톡 메시지를 꾹 눌러 ‘공유’ → ‘나의 과제’를 골라도 여기로 와요.</p>
    <div class="seg" id="pasteTeam">
      ${Object.entries(TEAMS).filter(([k]) => k !== "brief" && k !== "daily").map(([k, v]) => `<button class="${k === guess ? "on" : ""}" data-team="${k}">${v.label}</button>`).join("")}
    </div>
    <textarea class="in" id="pasteText" rows="8" placeholder="여기에 붙여넣기">${esc(prefill)}</textarea>
    <label class="label">날짜 <input class="in" type="date" id="pasteDate" value="${viewDate}" max="${today()}"></label>
    <div id="pastePreview" class="preview"></div>
    <div class="row end"><button class="btn" data-act="close">닫기</button><button class="btn primary" data-act="pasteSave">넣기</button></div>`);
  updatePastePreview();
}
function pasteTeam() { return $("pasteTeam")?.querySelector(".on")?.dataset.team || "civil"; }
function updatePastePreview() {
  const items = parsePaste($("pasteText").value, pasteTeam());
  $("pastePreview").innerHTML = items.length
    ? `<b>${items.length}개</b>로 나눠서 넣어요.` + items.map((it) => `<div class="pv">${esc(it.id)}. ${esc(it.q.slice(0, 60))}${it.q.length > 60 ? "…" : ""}${it.choices.length ? ` · 보기 ${it.choices.length}개` : ""}${it.answer ? ` · 정답 찾음(가려 둠)` : ""}</div>`).join("")
    : "";
}

function openSettings() {
  const has = !!cfg.token;
  openSheet(`
    <h2>설정</h2>
    <h3>우편함 연결</h3>
    <p class="muted">팀이 보낸 과제를 받고, 내 답과 미완료를 팀에 보내는 비공개 저장소예요. 열쇠(토큰)는 이 폰에만 저장돼요.</p>
    <label class="label">저장소 <input class="in" id="cfgRepo" value="${esc(cfg.repo)}" autocapitalize="off" autocomplete="off"></label>
    <label class="label">열쇠(토큰) <input class="in" id="cfgToken" type="password" value="${esc(cfg.token)}" placeholder="github_pat_로 시작" autocapitalize="off" autocomplete="off"></label>
    <div class="row"><button class="btn primary" data-act="cfgSave">${has ? "다시 연결" : "연결하기"}</button>${has ? `<button class="btn" data-act="cfgClear">연결 끊기</button>` : ""}</div>
    <p class="muted small">열쇠 만드는 곳: GitHub → Settings → Developer settings → Fine-grained tokens. 저장소는 my-tasks-data만, 권한은 Contents ‘Read and write’만 주세요.</p>
    <h3>매일 운동 체크</h3>
    <p class="muted">매일 ‘오늘 운동 완료했나요?’를 O/X로 물어요. 매니저에게 일 있는 날을 말하면 그날은 묻지 않아요.</p>
    <div class="row"><button class="btn" data-act="dailyToggle">${data.daily.exercise ? "켜짐 ✓ · 끄기" : "꺼짐 · 켜기"}</button></div>
    <h3>알림</h3>
    <p class="muted">새 과제·보고·브리핑이 오면 폰으로 알려 주고, 밤 22:30에 안 한 과제가 남아 있으면 한 번 더 알려 줘요.</p>
    ${pushSectionHtml()}
    <h3>팀 보고 복사</h3>
    <p class="muted">우편함이 안 될 때, 보고 있는 날의 결과를 한 줄씩 복사해서 붙여넣을 수 있어요.</p>
    <button class="btn" data-act="copyReport">${esc(dateLabel(viewDate))} 결과 복사</button>
    <h3>백업</h3>
    <p class="muted">기록은 이 폰에만 있어요. 가끔 백업 파일을 저장해 두세요. (열쇠는 백업에 들어가지 않아요)</p>
    <div class="row"><button class="btn" data-act="export">백업 파일 저장</button><button class="btn" data-act="import">백업 불러오기</button></div>
    <div class="row end"><button class="btn" data-act="close">닫기</button></div>`);
}

// 팀 보고 한 줄: "2026-11-07 · 공무원학습팀 · 산업기사 문제 2개 중 1개 완료, 1개 미완료"
function reportLines(date) {
  return tasksOn(date).map((task) => {
    const n = task.items.length, d = task.items.filter((i) => i.done).length;
    const m = task.items.filter((i) => i.missed && !i.done).length;
    return `${date} · ${TEAMS[task.team].name} · ${task.title} ${n}개 중 ${d}개 완료${m ? `, ${m}개 미완료` : ""}`;
  }).join("\n");
}

// ---------------------------------------------------------------------
// 8. 버튼 처리 (화면 전체에서 한 곳으로 모아서 처리해요)
// ---------------------------------------------------------------------
function findItem(el) {
  const task = data.tasks[el.closest("[data-task]")?.dataset.task];
  const it = task?.items.find((x) => x.id === el.closest("[data-item]")?.dataset.item);
  return { task, it };
}

document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button");
  if (!b) {
    // 보고를 펼치면 '읽음'으로
    const sum = ev.target.closest("summary");
    const rep = sum && data.reports[sum.parentElement.dataset.report];
    if (rep && !rep.read) { rep.read = true; saveData(); setTimeout(renderReports, 300); }
    return;
  }
  if (b.dataset.goto) { viewDate = b.dataset.goto; render(); return; }
  if (b.dataset.team) {
    b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    updatePastePreview(); return;
  }
  const act = b.dataset.act;
  const { task, it } = findItem(b);
  const prow = b.closest("[data-pkey]");   // '오늘 공부' 칸의 한 줄

  if (prow && act?.startsWith("study")) {
    if (act === "studyO") saveStudy(prow, "O");
    else if (act === "studyX") { studyInputKey = prow.dataset.pkey; renderProgress(); }
    else if (act === "studySave") saveStudy(prow, "X", $("studyUpto")?.value || "");
    else if (act === "studyCancel") { studyInputKey = null; renderProgress(); }
    else if (act === "studyFix") { delete data.studyLog[prow.dataset.pkey]; markDirty(prow.dataset.pkey.slice(0, 10)); render(); }
    return;
  }

  if (act === "submit" && it) {
    const box = b.closest(".item");
    it.my = box.querySelector('[data-field="my"]').value.trim();
    const w = box.querySelector('[data-field="work"]');
    if (w) it.work = w.value.trim();
    if (!it.my) { toast(it.kind === "quiz" && it.choices.length ? "보기를 하나 골라 주세요." : "답을 적어 주세요."); return; }
    delete picks[pickKey(task, it)];   // 제출했으니 임시로 고른 번호는 지워요
    it.done = true; it.editing = false;
    it.via = "app";   // 앱에서 직접 낸 답 → 이후 채팅 답 파일이 와도 덮어쓰지 않아요
    it.doneAt ||= new Date().toISOString();
    it.late = task.date < today() || it.missed;   // 자정이 지난 뒤에 했으면 '늦게 완료'
    if (it.kind === "quiz") it.correct = judge(it);
    saveData(); markDirty(task.date); render();
    if (it.kind === "quiz" && it.correct !== null) toast(it.correct ? "맞았어요!" : "틀렸어요. 해설을 확인해 보세요.");
  } else if (act === "pick" && it) {
    // 보기 버튼: 누르면 그 번호가 골라지고, 다른 보기를 누르면 바뀌고, 같은 보기를 또 누르면 취소돼요.
    const n = Number(b.dataset.n);
    const box = b.closest(".item");
    const now = box.querySelector(".choice.on") ? Number(box.querySelector(".choice.on").dataset.n) : 0;
    const next = now === n ? 0 : n;
    picks[pickKey(task, it)] = next;
    // 화면 전체를 다시 그리지 않고 이 문항 버튼만 바꿔요 (적어 둔 풀이 글이 안 지워지게)
    box.querySelectorAll(".choice").forEach((x) => {
      const on = Number(x.dataset.n) === next;
      x.classList.toggle("on", on);
      x.setAttribute("aria-checked", String(on));
    });
    box.querySelector('input[data-field="my"]').value = next ? CIRCLED[next - 1] : "";
    if (navigator.vibrate) navigator.vibrate(10);   // 눌렀다는 느낌 (지원하는 폰만)
  } else if (act === "ox" && it) {
    // O/X 버튼: 누르면 바로 완료로 기록 (outbox의 myAnswer에 "O" 또는 "X"로 가요)
    const w = b.closest(".item").querySelector('[data-field="work"]');
    it.my = b.dataset.v;
    if (w) it.work = w.value.trim();
    it.done = true; it.editing = false;
    it.via = "app";
    it.doneAt ||= new Date().toISOString();
    it.late = task.date < today() || it.missed;
    saveData(); markDirty(task.date); render();
  } else if (act === "fold" && task) {
    // 카드 접기/펼치기 (이 폰에만 기억)
    const doneN = task.items.filter((x) => x.done).length;
    const now = task.folded ?? (doneN === task.items.length);
    task.folded = !now; saveData(); render();
  } else if (act === "edit" && it) {
    it.editing = true; it.done = false; render();
  } else if ((act === "markRight" || act === "markWrong") && it) {
    it.correct = act === "markRight"; saveData(); markDirty(task.date); render();
  } else if (act === "dailyToggle") {
    // 끄면 오늘 아직 답 안 한 질문만 치우고, 지난 기록은 그대로 둬요
    data.daily.exercise = !data.daily.exercise;
    if (data.daily.exercise) data.daily.since = today();
    else {
      const tk = data.tasks[dailyId(today())];
      if (tk && !tk.items.some((i) => i.done)) { delete data.tasks[tk.id]; data.dirty[today()] = true; }
    }
    ensureDaily(); saveData(); syncSoon(); openSettings(); render();
  } else if (act === "delTask" && task) {
    if (!confirm(`‘${task.title}’ 과제를 지울까요? 쓴 답도 함께 지워져요.`)) return;
    delete data.tasks[task.id]; markDirty(task.date); render();
  } else if (act === "pasteSave") {
    const team = pasteTeam();
    const items = parsePaste($("pasteText").value, team);
    if (!items.length) { toast("붙여넣은 글이 없어요."); return; }
    const date = $("pasteDate").value || today();
    const id = "p:" + newId();
    data.tasks[id] = { id, date, team, title: TEAMS[team].label, origin: "붙여넣기", items };
    finalizePastDays();
    viewDate = date; saveData(); markDirty(date); closeSheet(); render();
    toast(`${items.length}개를 넣었어요.`);
  } else if (act === "cfgSave") {
    cfg.repo = $("cfgRepo").value.trim() || DEFAULT_REPO;
    cfg.token = $("cfgToken").value.trim();
    if (!cfg.token) { toast("열쇠를 넣어 주세요."); return; }
    b.disabled = true; b.textContent = "확인 중…";
    try {
      await Mailbox.test(cfg);
      saveCfg(); closeSheet(); toast("우편함에 연결했어요.");
      // 연결 전에 한 기록도 보내도록 전부 '보낼 목록'에 넣어요
      for (const t of Object.values(data.tasks)) data.dirty[t.date] = true;
      saveData(); sync(true);
    } catch (e) {
      b.disabled = false; b.textContent = "연결하기"; toast(e.message);
    }
  } else if (act === "pushPrep") {
    if (!cfg.token) { toast("먼저 위에서 우편함을 연결해 주세요."); return; }
    await makePushKeys(); openSettings();
  } else if (act === "copyPriv") {
    try { await navigator.clipboard.writeText(cfg.vapidPriv); toast("복사했어요. GitHub 비밀값에 붙여넣으세요."); }
    catch { $("vapidPriv").select(); toast("칸을 길게 눌러 복사해 주세요."); }
  } else if (act === "pushOn") {
    b.disabled = true; b.textContent = "켜는 중…";
    try { await enablePush(); openSettings(); toast("알림을 켰어요. 1~2분 안에 시험 알림이 와요."); }
    catch (e) { b.disabled = false; b.textContent = "비밀값 넣었어요 → 알림 켜기"; toast(e.message); }
  } else if (act === "cfgClear") {
    cfg.token = ""; saveCfg(); closeSheet(); render(); toast("연결을 끊었어요. 열쇠를 폰에서 지웠어요.");
  } else if (act === "copyReport") {
    const text = reportLines(viewDate);
    if (!text) { toast("이날 과제가 없어요."); return; }
    try { await navigator.clipboard.writeText(text); toast("복사했어요. 원하는 곳에 붙여넣으세요."); }
    catch { prompt("아래 글을 길게 눌러 복사하세요", text); }
  } else if (act === "export") {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `나의과제-백업-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } else if (act === "import") {
    $("importInput").click();
  } else if (act === "settings") {
    openSettings();
  } else if (act === "close") {
    closeSheet();
  }
});

document.addEventListener("input", (ev) => {
  if (ev.target.id === "pasteText") updatePastePreview();
});
// '어디까지' 칸에서 키보드의 완료(엔터)를 누르면 저장
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && ev.target.id === "studyUpto") saveStudy(ev.target.closest("[data-pkey]"), "X", ev.target.value);
});
$("scrim").addEventListener("click", (ev) => { if (ev.target === $("scrim")) closeSheet(); });
$("prevDay").onclick = () => { viewDate = shiftDate(viewDate, -1); render(); };
$("nextDay").onclick = () => { if (viewDate < today()) { viewDate = shiftDate(viewDate, 1); render(); } };
$("todayBtn").onclick = () => { viewDate = today(); render(); };
$("syncBtn").onclick = () => sync(true);
$("briefMore").onclick = () => {
  const c = $("briefBody").classList.toggle("collapsed");
  $("briefMore").textContent = c ? "전체 보기" : "접기";
};
$("settingsBtn").onclick = openSettings;
$("fab").onclick = () => openPaste();

$("importInput").addEventListener("change", async (ev) => {
  const file = ev.target.files?.[0];
  ev.target.value = "";
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!d || typeof d.tasks !== "object") throw new Error();
    if (!confirm("지금 폰에 있는 기록을 백업 파일 내용으로 바꿀까요?")) return;
    localStorage.setItem(STORE_KEY, JSON.stringify(d));
    loadData(); closeSheet(); render(); toast("백업을 불러왔어요.");
  } catch { toast("나의 과제 백업 파일이 아니에요."); }
});

// ---------------------------------------------------------------------
// 8-1. 폰 알림 (웹 푸시)
// ---------------------------------------------------------------------
// 원리: ① 앱이 이 폰 안에서 '보내는 사람 열쇠' 한 쌍(공개·비밀)을 만들어요.
//       ② KY가 비밀 열쇠를 우편함 저장소의 Actions 비밀값(VAPID_PRIVATE_KEY)에 붙여넣어요. (코드·우편함 파일에는 안 넣어요)
//       ③ 폰(크롬)이 '알림 받을 주소'를 만들고, 앱이 그 주소와 공개 열쇠를 우편함 devices/ 폴더에 적어요.
//       ④ 팀이 우편함에 과제를 올리면 GitHub가 자동으로 그 주소로 알림을 보내요(우편함 저장소의 .github 폴더).
function pushStateText() {
  if (!("Notification" in window) || !("PushManager" in window)) return "이 브라우저는 알림을 지원하지 않아요. 설치한 앱에서 열어 주세요.";
  if (Notification.permission === "denied") return "알림이 막혀 있어요. 폰 설정 → 애플리케이션 → 나의 과제 → 알림에서 허용해 주세요.";
  if (cfg.deviceId && cfg.vapidPub && Notification.permission === "granted") return "알림 켜짐 ✓";
  return "알림 꺼짐";
}
const bytesToB64url = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function b64urlToBytes(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
// ① 열쇠 한 쌍 만들기 (웹 브라우저에 들어 있는 암호 기능을 써요)
async function makePushKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  cfg.vapidPub = bytesToB64url(pub);
  cfg.vapidPriv = jwk.d;          // 비밀 열쇠: 알림을 켜고 나면 폰에서도 지워요
  cfg.deviceId = "";
  saveCfg();
}
// ③ 알림 켜기: 허용 받기 → 알림 받을 주소 만들기 → 우편함에 적기
async function enablePush() {
  if (!cfg.token) throw new Error("먼저 위에서 우편함을 연결해 주세요.");
  if (!cfg.vapidPub) throw new Error("먼저 ‘알림 준비하기’를 눌러 주세요.");
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("이 브라우저는 알림을 지원하지 않아요.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("알림을 허용해야 켤 수 있어요.");
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  if (old) await old.unsubscribe();   // 예전 열쇠로 만든 주소는 버리고 새로 만들어요
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(cfg.vapidPub) });
  cfg.deviceId ||= "phone-" + newId();
  await Mailbox.writeFile(cfg, `devices/${cfg.deviceId}.json`,
    JSON.stringify({ ...sub.toJSON(), vapidPublicKey: cfg.vapidPub, addedAt: new Date().toISOString() }, null, 2),
    "나의 과제: 알림 받을 기기 등록");
  delete cfg.vapidPriv;
  saveCfg();
}
function pushSectionHtml() {
  if (cfg.vapidPriv) {
    return `<p class="muted small"><b>1.</b> 아래 비밀 열쇠를 복사하세요.</p>
      <textarea class="in" id="vapidPriv" rows="2" readonly>${esc(cfg.vapidPriv)}</textarea>
      <div class="row"><button class="btn small" data-act="copyPriv">비밀 열쇠 복사</button></div>
      <p class="muted small"><b>2.</b> 크롬에서 <b>github.com/kimgimky-prog/my-tasks-data/settings/secrets/actions/new</b> 열기 → Name에 <b>VAPID_PRIVATE_KEY</b> → Secret에 붙여넣기 → Add secret</p>
      <p class="muted small"><b>3.</b> 돌아와서 아래 버튼을 누르면 시험 알림이 와요. (비밀 열쇠는 그때 이 폰에서도 지워져요)</p>
      <div class="row"><button class="btn primary" data-act="pushOn">비밀값 넣었어요 → 알림 켜기</button></div>`;
  }
  return `<p class="muted small" id="pushState">${pushStateText()}</p>
    <div class="row"><button class="btn" data-act="pushPrep">${cfg.deviceId ? "알림 처음부터 다시 설정" : "알림 준비하기"}</button></div>`;
}

// ---------------------------------------------------------------------
// 9. 시작
// ---------------------------------------------------------------------
loadData();
finalizePastDays();
ensureDaily();
render();

// 카톡에서 '공유'로 들어왔으면 붙여넣기 창을 바로 열어요 (manifest의 share_target)
{
  const p = new URLSearchParams(location.search);
  const shared = [p.get("share_title"), p.get("share_text"), p.get("share_url")].filter(Boolean).join("\n");
  if (shared) { history.replaceState(null, "", location.pathname); openPaste(shared); }
}

sync();
// 1분마다 날짜를 확인해서, 자정이 지나면 미완료를 확정하고 화면을 오늘로 넘겨요
let lastDay = today();
setInterval(() => {
  const t = today();
  if (t !== lastDay) {
    if (viewDate === lastDay) viewDate = t;
    lastDay = t;
    if (finalizePastDays() | ensureDaily()) syncSoon();   // | : 둘 다 꼭 실행
    render();
  }
}, 60 * 1000);
// 앱을 다시 화면에 띄울 때마다 우편함 확인
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { if (finalizePastDays()) render(); sync(); }
});

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
  navigator.storage?.persist?.().catch(() => {});   // 폰이 기록을 함부로 지우지 않게 요청
}
