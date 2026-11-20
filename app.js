/* KELA – student app: ទំព័រដើម, មេរៀន (lesson stages), ហាត់រៀន, និយាយជាមួយ KELA, សមិទ្ធផល, សម្រាប់មាតាបិតា.
 *
 * Front-end only. The server calls are the same as before (see docs/FRONTEND_INTEGRATION.md):
 *   GET  /api/courses/:id               course: sections, notes, objectives, questions (no answer keys)
 *   POST /api/lessons/:id/answer        grading; answer keys stay on the server
 *   POST /api/lessons/:id/explanation   tutor (Gemma + curriculum) explanation of a wrong answer
 *   POST /api/tutor                     hints, prefetched and on tap
 *   POST /api/tts, POST /api/transcribe speech
 *   POST /api/talk/stream               voice mode (voice-mode.js)
 *   GET  /api/recommendation, DELETE /api/students/:id   parent page
 *
 * Khmer is the interface language; English appears only as a secondary line where it helps.
 * A lesson section runs Explore → Discover → Learn → Practice → Challenge → Earn. Explore and Discover are drawn in
 * the browser from one of the section's own questions; everything else uses the curriculum and server grading.
 */
// Pseudonymous student id (random, stored only in this browser) used to log learning activity.
const STUDENT_ID = (() => {
  try {
    let id = localStorage.getItem('kela_student_id');
    if (!id) { id = 's_' + (crypto.randomUUID?.().replace(/-/g, '') || Math.random().toString(36).slice(2) + Date.now().toString(36)); localStorage.setItem('kela_student_id', id); }
    return id;
  } catch { return null; }
})();

const COURSE_IDS = [1, 2, 3];

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); // 46306 -> "46 306", as the textbook writes it
const kh = (n) => String(n).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[d]); // Khmer numerals for labels ("មេរៀនទី ២")
const fmtFracs = (html) => String(html).replace(/(\d+)\/(\d+)/g, '<span class="frac"><span>$1</span><span>$2</span></span>'); // input already escaped
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const shortDate = (t) => { const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1}`; };
const WEEKDAYS = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហ', 'សុក្រ', 'សៅរ៍'];
const ICON = {
  speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
};

// ---------- learning state saved in this browser ----------
// kela.xp / kela.coins / kela.sec existed before the redesign and keep their format.
const XP_MAX = 500;
const DAILY_GOAL = 10; // questions per day; a goal shown to the child, not a recorded result
const state = {
  xp: store.get('kela.xp', 0),
  coins: store.get('kela.coins', 0),
  sec: store.get('kela.sec', {}),          // { "1": { s1: bestPercent, ... } }
  log: store.get('kela.log', []),          // [{ t, course, section, label, score, total, pct }]
  answers: store.get('kela.answers', []),  // [{ t, q, course, topic, ok }] first try at each question
  missed: store.get('kela.missed', {}),    // { questionId: courseId } until answered correctly
  profile: store.get('kela.profile', { name: '', color: '#7555D9' }),
  talks: store.get('kela.talks', 0),
  last: store.get('kela.last', null),      // { course, section } last lesson opened
};
const SAVED = ['xp', 'coins', 'sec', 'log', 'answers', 'missed', 'profile', 'talks', 'last'];
const save = () => SAVED.forEach((k) => store.set('kela.' + k, state[k]));

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}
function confetti(n = 60) {
  if (reduceMotion()) return;
  const box = $('confetti');
  const colors = ['#7555D9', '#FFD76A', '#91D7F5', '#A8E6CF', '#FF9D91'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.setProperty('--dx', Math.round(Math.random() * 240 - 120) + 'px');
    p.style.setProperty('--rot', Math.round(Math.random() * 720 - 360) + 'deg');
    p.style.animationDelay = (Math.random() * 0.4).toFixed(2) + 's';
    p.style.animationDuration = (1.4 + Math.random() * 1.2).toFixed(2) + 's';
    box.appendChild(p);
  }
  clearTimeout(confetti._t);
  confetti._t = setTimeout(() => box.replaceChildren(), 3200);
}

// ---------- KELA mascot ----------
const MASCOT_SVG = `<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><g class="k-body">
<g class="k-ear-l"><path d="M24 62 L27 12 L60 40 Z" fill="#7555D9" stroke="#2A2350" stroke-width="2.5" stroke-linejoin="round"/><path d="M32 50 L33 25 L50 40 Z" fill="#FFD76A"/></g>
<g class="k-ear-r"><path d="M96 62 L93 12 L60 40 Z" fill="#7555D9" stroke="#2A2350" stroke-width="2.5" stroke-linejoin="round"/><path d="M88 50 L87 25 L70 40 Z" fill="#FFD76A"/></g>
<ellipse cx="60" cy="68" rx="46" ry="42" fill="#7555D9" stroke="#2A2350" stroke-width="2.5"/>
<path d="M17 72 Q60 50 103 72 Q99 107 60 109 Q21 107 17 72Z" fill="#FFFCF5"/>
<g class="k-eyes"><g class="k-pupils"><ellipse cx="44" cy="72" rx="6" ry="7.5" fill="#2A2350"/><ellipse cx="76" cy="72" rx="6" ry="7.5" fill="#2A2350"/><circle cx="46.2" cy="69.2" r="2.2" fill="#fff"/><circle cx="78.2" cy="69.2" r="2.2" fill="#fff"/></g></g>
<circle cx="32" cy="86" r="6" fill="#FF9D91" opacity=".6"/><circle cx="88" cy="86" r="6" fill="#FF9D91" opacity=".6"/>
<path d="M55.5 82 Q60 79 64.5 82 Q60 87 55.5 82Z" fill="#2A2350"/>
<path class="k-smile" d="M50 91 Q60 100 70 91" stroke="#2A2350" stroke-width="3.2" fill="none" stroke-linecap="round"/>
<ellipse class="k-mouth-open" cx="60" cy="94" rx="6.5" ry="5" fill="#2A2350"/>
<g class="k-think"><circle cx="100" cy="20" r="13" fill="#fff" stroke="#2A2350" stroke-width="2"/><circle class="k-dot" cx="94" cy="20" r="2.4" fill="#7555D9"/><circle class="k-dot" cx="100" cy="20" r="2.4" fill="#7555D9"/><circle class="k-dot" cx="106" cy="20" r="2.4" fill="#7555D9"/></g>
</g></svg>`;
function paintMascots(root = document) {
  root.querySelectorAll('[data-mascot]:not([data-drawn])').forEach((el) => { el.innerHTML = MASCOT_SVG; el.dataset.drawn = '1'; });
}
function setMood(el, mood) {
  if (!el) return;
  el.dataset.mood = ''; void el.offsetWidth; el.dataset.mood = mood; // restart one-shot animations (cheer)
}

// ---------- illustrations: one hand-drawn style (flat fill, ink outline) ----------
const INK = '#2A2350';
const ART = {
  stick: (x, y, hgt = 56, cls = '') => `<rect class="stick ${cls}" x="${x}" y="${y}" width="8" height="${hgt}" rx="3"/>`,
  bundle(x, y, hgt = 56, cls = '') { // ten sticks tied together
    let s = '';
    for (let i = 0; i < 6; i++) s += ART.stick(x + i * 5, y, hgt, cls);
    return s + `<rect class="band" x="${x - 2}" y="${y + hgt / 2 - 5}" width="37" height="10" rx="3"/>`;
  },
  apple: (cx, cy, r = 16) => `<g><path d="M${cx} ${cy - r + 4} q2 -9 7 -11" stroke="${INK}" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <path d="M${cx + 3} ${cy - r - 2} q10 -6 14 2 q-8 6 -14 -2z" fill="#A8E6CF" stroke="${INK}" stroke-width="2"/>
    <path d="M${cx} ${cy - r + 5} c-${r} -9 -${r * 1.9} 4 -${r * 1.1} ${r * 1.2} c4 8 ${r * .6} 9 ${r * 1.1} 5 c${r * .5} 4 ${r} 3 ${r * 1.1} -5 c${r * .8} -${r * 1.2} -${r * .1} -${r * 2.1} -${r * 1.1} -${r * 1.2}z" fill="#FF9D91" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/></g>`,
  pie(n, d, { size = 200, tap = false } = {}) { // a round cake cut into d equal slices, n of them coloured
    const c = size / 2, r = c - 10;
    let s = `<svg viewBox="0 0 ${size} ${size}" aria-hidden="${tap ? 'false' : 'true'}"><circle cx="${c}" cy="${c}" r="${r + 7}" fill="#EEE9FF" stroke="${INK}" stroke-width="2.5"/>`;
    if (d === 1) return s + `<circle class="slice${n ? ' on' : ''}${tap ? ' tap' : ''}" data-k="0" cx="${c}" cy="${c}" r="${r}"/></svg>`;
    for (let k = 0; k < d; k++) {
      const a0 = -Math.PI / 2 + (k * 2 * Math.PI) / d, a1 = a0 + (2 * Math.PI) / d;
      const p = (a) => `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`;
      s += `<path class="slice${k < n ? ' on' : ''}${tap ? ' tap' : ''}" data-k="${k}" d="M${c} ${c} L${p(a0)} A${r} ${r} 0 ${d === 2 ? 0 : 0} 1 ${p(a1)} Z"${tap ? ` role="button" tabindex="0" aria-label="ចំណិតទី ${kh(k + 1)}"` : ''}/>`;
    }
    return s + '</svg>';
  },
  medal(mark, color = '#FFD76A') {
    return `<svg viewBox="0 0 76 92" aria-hidden="true"><path d="M22 2h14l-6 30h-14z" fill="#7555D9" stroke="${INK}" stroke-width="2"/><path d="M40 2h14l4 30h-14z" fill="#FF9D91" stroke="${INK}" stroke-width="2"/>
      <circle cx="38" cy="58" r="30" fill="${color}" stroke="${INK}" stroke-width="2.5"/><circle cx="38" cy="58" r="23" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="3 4"/>
      <text x="38" y="${mark.length > 2 ? 64 : 67}" text-anchor="middle" font-family="Nunito,Kantumruy Pro,sans-serif" font-weight="900" font-size="${mark.length > 2 ? 17 : 24}" fill="${INK}">${esc(mark)}</text></svg>`;
  },
  star: () => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" fill="#FFD76A" stroke="#2A2350" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  // One picture per course, showing its mathematics.
  course(id) {
    if (String(id) === '2') return `<svg viewBox="0 0 240 180">${ART.pie(3, 4, { size: 150 }).replace('<svg viewBox="0 0 150 150" aria-hidden="true">', '<g transform="translate(10 15)">').replace('</svg>', '</g>')}
      <text x="200" y="80" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="34" fill="${INK}">3</text><rect x="182" y="90" width="36" height="4" rx="2" fill="${INK}"/>
      <text x="200" y="128" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="34" fill="${INK}">4</text></svg>`;
    if (String(id) === '3') return `<svg viewBox="0 0 240 180">${ART.apple(40, 70)}${ART.apple(78, 70)}${ART.apple(59, 108)}
      <text x="112" y="100" font-family="Nunito" font-weight="900" font-size="34" fill="#7555D9">+</text>${ART.apple(165, 70)}${ART.apple(203, 70)}
      <text x="120" y="165" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="28" fill="${INK}">3 + 2 = 5</text></svg>`;
    return `<svg viewBox="0 0 240 180">${ART.bundle(22, 30, 90)}${ART.bundle(70, 30, 90)}${ART.bundle(118, 30, 90)}${ART.stick(172, 30, 90)}${ART.stick(186, 30, 90)}${ART.stick(200, 30, 90)}${ART.stick(214, 30, 90)}
      <text x="120" y="160" text-anchor="middle" font-family="Nunito" font-weight="900" font-size="28" fill="${INK}">30 + 4 = 34</text></svg>`;
  },
};
const COURSE_MARK = { 1: '123', 2: '½', 3: '+' };

// ---------- course data ----------
const cache = {};
async function loadCourse(id) {
  if (cache[id]) return cache[id];
  const res = await fetch(`/api/courses/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`Cannot load course ${id} (${res.status})`);
  return (cache[id] = await res.json());
}
let COURSES = [];
let COURSE = null; // { d } the course in view (kept for voice-mode.js)
let loadError = null;
let loaded = false;
async function loadAll() {
  const results = await Promise.allSettled(COURSE_IDS.map(loadCourse));
  COURSES = results.filter((r) => r.status === 'fulfilled' && !r.value.placeholder && r.value.sections?.length).map((r) => r.value);
  const failed = results.find((r) => r.status === 'rejected');
  loadError = failed ? failed.reason.message : null;
  loaded = true;
}
const courseById = (id) => COURSES.find((d) => String(d.id) === String(id));
function findQuestion(id) {
  for (const d of COURSES) { const q = d.questions.find((x) => x.id === id); if (q) return { d, q }; }
  return null;
}

const best = (lid, sid) => (state.sec[lid] || {})[sid] ?? null;
const passMark = (d) => d.pass_percent ?? 60;
const isDone = (d, sid) => (best(d.id, sid) ?? -1) >= passMark(d);
const sectionPool = (d, s) => d.questions.filter((q) => s.topics.includes(q.topic));
function courseProgress(d) {
  const secs = d.sections || [];
  if (!secs.length) return 0;
  return Math.round((secs.filter((s) => isDone(d, s.id)).length / secs.length) * 100);
}
const doneCount = (d) => d.sections.filter((s) => isDone(d, s.id)).length;
const sectionState = (d, s) => (isDone(d, s.id) ? 'done' : best(d.id, s.id) != null ? 'prog' : 'new');
const diffLevel = (q) => (Number.isInteger(q.difficulty) ? q.difficulty : (q.difficulty?.level ?? 1));
function nextStop() {
  if (state.last) {
    const d = courseById(state.last.course), s = d?.sections.find((x) => x.id === state.last.section);
    if (d && s && !isDone(d, s.id)) return { d, s };
  }
  for (const d of COURSES) { const s = d.sections.find((x) => !isDone(d, x.id)); if (s) return { d, s }; }
  return null;
}
const starsFor = (pct, pass) => (pct == null || pct < pass ? 0 : pct === 100 ? 3 : pct >= 80 ? 2 : 1);
const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
function topicName(topic, d) {
  for (const c of d ? [d] : COURSES) {
    const o = (c.objectives || []).find((x) => x.topics?.includes(topic));
    if (o) return { en: o.title_en, km: o.title_km };
  }
  return { en: String(topic).replace(/_/g, ' '), km: String(topic).replace(/_/g, ' ') };
}
const sectionOf = (courseId, sectionId) => courseById(courseId)?.sections.find((x) => x.id === sectionId) || null;
function topicStats() {
  const m = new Map();
  for (const a of state.answers) {
    const k = a.course + '|' + a.topic;
    const e = m.get(k) || { course: a.course, topic: a.topic, n: 0, ok: 0 };
    e.n++; if (a.ok) e.ok++;
    m.set(k, e);
  }
  return [...m.values()].map((e) => ({ ...e, pct: Math.round((e.ok / e.n) * 100) }));
}
function activeDays() { return new Set([...state.log.map((x) => dayKey(x.t)), ...state.answers.map((a) => dayKey(a.t))]); }
function streak() {
  const days = activeDays(), d = new Date();
  let n = 0;
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const answeredToday = () => state.answers.filter((a) => dayKey(a.t) === dayKey(Date.now())).length;
function noteAnswer(q, ok, first) {
  const course = q.lesson_id ?? S?.d?.id;
  if (first) {
    state.answers.push({ t: Date.now(), q: q.id, course, topic: q.topic, ok });
    if (state.answers.length > 1000) state.answers.splice(0, state.answers.length - 1000);
  }
  if (ok) delete state.missed[q.id];
  else if (first) state.missed[q.id] = course;
  save();
}
// Called by voice-mode.js after KELA answered a spoken question.
function noteVoiceTurn() { state.talks++; save(); }

// ---------- medals: unlocked only by recorded activity ----------
function badges() {
  return [
    { id: 'first', mark: '១', km: 'ដំណើរដំបូង', en: 'First adventure', need: 'បញ្ចប់ការហាត់ ឬការសាកល្បងលើកដំបូង', test: () => state.log.length >= 1 },
    { id: 'pass', mark: '✓', km: 'វីរជនមេរៀន', en: 'Lesson hero', need: 'ជាប់ការសាកល្បងនៃមេរៀនមួយ', test: () => COURSES.some((d) => d.sections.some((s) => isDone(d, s.id))) },
    { id: 'perfect', mark: '100', km: 'ពិន្ទុពេញ', en: 'Perfect score', need: 'ឆ្លើយត្រូវទាំងអស់ក្នុងមួយលើក', test: () => state.log.some((x) => x.pct === 100) },
    { id: 'q50', mark: '50', km: 'អ្នករុករកសំណួរ', en: 'Question explorer', need: 'ឆ្លើយសំណួរ ៥០', test: () => state.answers.length >= 50 },
    { id: 'streak3', mark: '៣', km: 'រៀន ៣ ថ្ងៃជាប់គ្នា', en: '3-day streak', need: 'រៀនបីថ្ងៃជាប់គ្នា', test: () => streak() >= 3 },
    { id: 'talk', mark: '?', km: 'ចង់ដឹងចង់ឃើញ', en: 'Curious mind', need: 'សួរ KELA ដោយសំឡេង', test: () => state.talks >= 1 },
    ...COURSES.map((d) => ({ id: 'course-' + d.id, mark: COURSE_MARK[d.id] || '★', km: `ជើងឯក${d.title_km}`, en: `${d.title_en} champion`,
      need: `បញ្ចប់មេរៀនទាំងអស់ក្នុង ${d.title_km}`, test: () => courseProgress(d) === 100 })),
  ];
}
const unlockedBadges = () => badges().filter((b) => b.test()).map((b) => b.id);
const medalEl = (b, on, fresh = false) => `<div class="medal${on ? '' : ' locked'}${fresh ? ' fresh' : ''}">${ART.medal(b.mark, on ? '#FFD76A' : '#EEE9FF')}
  <b>${esc(b.km)}</b><small>${on ? esc(b.en) : esc(b.need)}</small></div>`;

// ---------- small render helpers ----------
function animateFills(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    root.querySelectorAll('.fill[data-w]').forEach((f) => { f.style.width = f.dataset.w + '%'; });
  }));
}
const barRow = (name, sub, pct, cls = '') => `<div class="bar-row ${cls}"><span class="name">${name}${sub ? `<small>${sub}</small>` : ''}</span>
  <div class="bar"><div class="fill" data-w="${pct}"></div></div><span class="pct">${pct}%</span></div>`;
const levelCls = (pct) => (pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'low');
function renderPills() {
  $('xpPill').textContent = state.xp;
  $('coins').textContent = state.coins.toLocaleString();
  const st = streak();
  $('streakPill').hidden = st < 1;
  $('streakDays').textContent = st;
  const name = (state.profile.name || '').trim();
  $('avatarTop').textContent = name ? [...name][0] : 'K';
  $('avatarBtn').style.background = state.profile.color || '#7555D9';
}
function loadingOrError() {
  if (!loaded) return '<p class="empty">កំពុងផ្ទុកមេរៀន…</p>';
  return `<div class="empty">មិនអាចផ្ទុកមេរៀនពីម៉ាស៊ីនមេ KELA បានទេ។ ${loadError ? `<small>${esc(loadError)}</small>` : ''}
    <br><button class="btn btn-primary" data-reload type="button" style="margin-top:12px">សាកម្តងទៀត</button></div>`;
}

// ---------- routing: #/home, #/learn, #/course/1, #/practice, #/talk, #/progress, #/parent ----------
const PAGES = ['home', 'learn', 'course', 'practice', 'talk', 'progress', 'parent'];
let route = { name: 'home', arg: null };
function onRoute() {
  const [, name, arg] = (location.hash || '#/home').split('/');
  route = { name: PAGES.includes(name) ? name : 'home', arg: arg ?? null };
  const page = route.name === 'course' ? 'learn' : route.name;
  document.querySelectorAll('.page').forEach((p) => { p.hidden = p.dataset.page !== page; });
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === page;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  renderRoute();
  if (route.name !== 'course') window.scrollTo(0, 0);
}
function renderRoute() {
  ({ home: renderHome, learn: renderLearn, course: renderLearn, practice: renderPractice,
    talk: () => {}, progress: renderProgress, parent: renderParent })[route.name]();
}

// ---------- ទំព័រដើម ----------
function greeting() {
  const hr = new Date().getHours();
  return hr < 12 ? 'អរុណសួស្តី' : hr < 17 ? 'ទិវាសួស្តី' : 'សាយ័ណ្ហសួស្តី';
}
function motto() {
  const st = streak(), done = COURSES.reduce((a, d) => a + doneCount(d), 0);
  if (st >= 2) return `អ្នករៀនបាន ${kh(st)} ថ្ងៃជាប់គ្នាហើយ។ បន្តទៀត!`;
  if (done) return `អ្នកបានបញ្ចប់ ${kh(done)} មេរៀនហើយ។ ពូកែណាស់!`;
  if (!state.profile.name) return 'ចុចលើរង្វង់ខាងលើស្តាំ ដើម្បីដាក់ឈ្មោះរបស់អ្នក។';
  return 'គណិតវិទូដ៏ពូកែ ចាប់ផ្តើមពីជំហានតូចមួយ។';
}
function renderHome() {
  $('greetTime').textContent = greeting();
  const name = (state.profile.name || '').trim();
  $('greetName').textContent = name ? `សួស្តី ${name}!` : 'សួស្តី!';
  $('homeMotto').textContent = motto();
  const stop = nextStop();
  $('homeBubble').textContent = stop ? `ថ្ងៃនេះ តោះរៀន «${stop.s.title_km}»!` : COURSES.length ? 'អ្នកបានបញ្ចប់មេរៀនទាំងអស់ហើយ!' : 'តោះរៀនជាមួយគ្នា!';
  renderContinue(stop);
  renderJourney(stop);
  renderGoal();
  renderDiscover();
}
function renderContinue(stop) {
  const box = $('continueCard');
  if (!COURSES.length) { box.innerHTML = `<div></div><div>${loadingOrError()}</div>`; return; }
  if (!stop) {
    box.innerHTML = `<div class="art">${ART.medal('★')}</div><div><p class="kicker">ពូកែណាស់</p><h2>អ្នកបានបញ្ចប់មេរៀនទាំងអស់!</h2>
      <p class="meta-line">រៀនម្តងទៀត ដើម្បីទទួលបានផ្កាយបន្ថែម ឬហាត់ប្រធានបទដែលអ្នកចូលចិត្ត។</p>
      <a class="btn btn-primary" href="#/learn">មើលមេរៀន</a></div>`;
    return;
  }
  const { d, s } = stop, i = d.sections.indexOf(s), pct = courseProgress(d), b = best(d.id, s.id);
  box.innerHTML = `<div class="art">${ART.course(d.id)}</div>
    <div><p class="kicker">បន្តការរៀន · ${esc(d.title_km)}</p>
      <h2>${esc(s.title_km)}</h2><p class="en">${esc(s.title_en)}</p>
      <p class="meta-line">មេរៀនទី ${kh(i + 1)} នៃ ${kh(d.sections.length)}${b != null ? ` · ពិន្ទុខ្ពស់បំផុត ${b}%` : ''}
        <span class="bar"><span class="fill" data-w="${pct}" style="display:block"></span></span></p>
      <button class="btn btn-primary" type="button" data-start>${b != null ? 'បន្តការរៀន' : 'ចាប់ផ្តើមរៀន'}</button></div>`;
  box.querySelector('.bar').style.display = 'block';
  box.querySelector('[data-start]').onclick = () => openLesson(d, s);
  animateFills(box);
}
const ST_TEXT = { done: 'បានបញ្ចប់', prog: 'កំពុងរៀន', next: 'បន្ទាប់', new: 'មិនទាន់រៀន' };
function renderJourney(stop) {
  const box = $('journey');
  if (!COURSES.length) { box.innerHTML = loadingOrError(); $('journeyCourse').textContent = ''; $('otherWorlds').textContent = ''; return; }
  const d = stop?.d || COURSES[0];
  $('journeyCourse').textContent = `${d.title_km} · ${kh(doneCount(d))}/${kh(d.sections.length)} មេរៀន`;
  box.innerHTML = d.sections.map((s, i) => {
    const st = sectionState(d, s), isNext = stop && stop.s === s, cls = st === 'done' ? 'done' : isNext ? 'next' : st, b = best(d.id, s.id);
    const status = st === 'done' ? `<span class="stars-txt">${starText(starsFor(b, passMark(d)))}</span>` : st === 'prog' && !isNext ? `${b}%` : ST_TEXT[cls];
    return `<button class="stop ${cls}" type="button" data-course="${d.id}" data-sec="${s.id}" aria-label="មេរៀនទី ${kh(i + 1)} ${esc(s.title_km)} ${ST_TEXT[cls]}">
      <span class="dot-n">${st === 'done' ? '✓' : kh(i + 1)}</span><b>${esc(s.title_km)}</b><small>${esc(s.title_en)}</small><span class="st">${status}</span></button>`;
  }).join('');
  box.querySelectorAll('.stop').forEach((b) => { b.onclick = () => openLesson(d, d.sections.find((x) => x.id === b.dataset.sec)); });
  const others = COURSES.filter((c) => c !== d);
  $('otherWorlds').innerHTML = others.length ? `មេរៀនផ្សេងទៀត៖ ${others.map((c) => `<a href="#/course/${c.id}">${esc(c.title_km)}</a>`).join(' ')}` : '';
}
function renderGoal() {
  const n = answeredToday();
  $('dailyGoal').innerHTML = `<b>គោលដៅថ្ងៃនេះ</b>
    <span class="pips" aria-label="${n} នៃ ${DAILY_GOAL}">${Array.from({ length: DAILY_GOAL }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>
    <span class="goal-msg">${n >= DAILY_GOAL ? 'សម្រេចគោលដៅហើយ! ពូកែណាស់!' : `ឆ្លើយសំណួរ ${kh(DAILY_GOAL)} ថ្ងៃនេះ · នៅសល់ ${kh(DAILY_GOAL - n)}`}</span>`;
}
function renderDiscover() {
  const box = $('discoverCols');
  if (!COURSES.length) { box.innerHTML = ''; return; }
  box.innerHTML = '';
  COURSES.forEach((d) => {
    const col = h(`<div class="dcol"><div class="art-sm">${ART.course(d.id)}</div><h3>${esc(d.title_km)}</h3><ul></ul></div>`);
    (d.objectives || []).forEach((o) => {
      const pool = d.questions.filter((q) => o.topics.includes(q.topic));
      if (!pool.length) return;
      const li = h(`<li><button type="button"><span>${esc(o.title_km)}</span><span>ហាត់</span></button></li>`);
      li.querySelector('button').onclick = () => startSession(d, pool, 6, null, { mode: 'practice', label: o.title_km });
      col.querySelector('ul').appendChild(li);
    });
    box.appendChild(col);
  });
}

// ---------- មេរៀន ----------
function renderLearn() {
  const box = $('courseList');
  if (!COURSES.length) { box.innerHTML = loadingOrError(); return; }
  box.innerHTML = '';
  const stop = nextStop();
  COURSES.forEach((d) => {
    const pct = courseProgress(d), per = d.questions_per_session || 8;
    const el = h(`<section class="course" id="course-${d.id}">
      <div class="art">${ART.course(d.id)}</div>
      <div><div class="course-top"><div><h2>${esc(d.title_km)}</h2><p class="en">${esc(d.title_en)}</p></div></div>
        <p class="course-desc">${esc(d.description_en || '')}</p>
        <div class="course-progress"><div class="bar"><div class="fill" data-w="${pct}"></div></div><span>${kh(doneCount(d))}/${kh(d.sections.length)} មេរៀនបានបញ្ចប់ · ជាប់ពេលត្រូវ ${passMark(d)}%</span></div>
        <ol class="lessons"></ol>
        <div class="course-actions"><button class="text-link" type="button" data-mixed>ហាត់ចម្រុះ ${kh(Math.min(per, d.questions.length))} សំណួរ</button>
          <button class="text-link" type="button" data-ask-kela>សួរ KELA</button></div></div></section>`);
    const ol = el.querySelector('.lessons');
    d.sections.forEach((s, i) => {
      const st = sectionState(d, s), isNext = stop && stop.s === s, cls = st === 'done' ? 'done' : isNext ? 'next' : st, b = best(d.id, s.id);
      const status = st === 'done' ? `<span class="stars-txt">${starText(starsFor(b, passMark(d)))}</span>` : st === 'prog' ? `ល្អបំផុត ${b}% · សាកម្តងទៀត` : isNext ? 'បន្ទាប់' : 'ចាប់ផ្តើម';
      const li = h(`<li><button class="lesson-row ${cls}" type="button"><span class="n">${st === 'done' ? '✓' : kh(i + 1)}</span>
        <span><b>${esc(s.title_km)}</b><small><span class="en">${esc(s.title_en)}</span> · ${kh(sectionPool(d, s).length)} សំណួរ</small></span>
        <span class="st">${status}</span></button></li>`);
      li.querySelector('button').onclick = () => openLesson(d, s);
      ol.appendChild(li);
    });
    el.querySelector('[data-mixed]').onclick = () => startSession(d, d.questions, per, null, { mode: 'practice', label: 'ហាត់ចម្រុះ' });
    box.appendChild(el);
  });
  animateFills(box);
  if (route.name === 'course' && route.arg) {
    COURSE = { d: courseById(route.arg) };
    requestAnimationFrame(() => $('course-' + route.arg)?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth' }));
  }
}

// ---------- ហាត់រៀន ----------
let diffFilter = 'all';
function renderPractice() {
  const rc = $('reviewCard'), list = $('practiceList');
  if (!COURSES.length) { rc.hidden = true; list.innerHTML = loadingOrError(); return; }
  rc.hidden = false;
  const missed = Object.keys(state.missed).map(findQuestion).filter(Boolean);
  if (missed.length) {
    rc.innerHTML = `<div><h2>សំណួរដែលត្រូវសាកម្តងទៀត</h2><p class="muted">${kh(missed.length)} សំណួរ ដែលអ្នកឆ្លើយខុសលើកដំបូង</p></div>
      <button class="btn btn-primary" type="button">ចាប់ផ្តើម</button>`;
    rc.querySelector('button').onclick = () => startSession(missed[0].d, missed.map((m) => m.q), 8, null, { mode: 'practice', label: 'សាកម្តងទៀត' });
  } else {
    rc.innerHTML = '<div><h2>មិនមានសំណួរត្រូវសាកម្តងទៀតទេ</h2><p class="muted">សំណួរដែលអ្នកឆ្លើយខុសលើកដំបូង នឹងបង្ហាញនៅទីនេះ ដើម្បីឲ្យអ្នកសាកម្តងទៀត។</p></div>';
  }
  document.querySelectorAll('[data-diff]').forEach((b) => b.classList.toggle('active', b.dataset.diff === diffFilter));
  const stats = topicStats();
  list.innerHTML = '';
  COURSES.forEach((d) => {
    const per = d.questions_per_session || 8;
    const qs = d.questions.filter((q) => diffFilter === 'all' || String(diffLevel(q)) === diffFilter);
    const sec = h(`<section class="pr-course"><header><span class="art-xs">${ART.course(d.id)}</span>
      <div><h2>${esc(d.title_km)}</h2><span class="en">${esc(d.title_en)}</span> <span class="muted small">· ${kh(qs.length)} សំណួរ</span></div>
      <button class="btn btn-line" type="button" ${qs.length ? '' : 'disabled'}>ហាត់ចម្រុះ</button></header><ul class="topics"></ul></section>`);
    sec.querySelector('header .btn').onclick = () => startSession(d, qs, per, null, { mode: 'practice', label: 'ហាត់ចម្រុះ' });
    const ul = sec.querySelector('.topics');
    const objectives = (d.objectives || []).length ? d.objectives
      : [...new Set(d.questions.map((q) => q.topic))].map((t) => ({ topics: [t], title_en: t, title_km: topicName(t, d).km }));
    objectives.forEach((o) => {
      const pool = qs.filter((q) => o.topics.includes(q.topic));
      const st = stats.filter((x) => String(x.course) === String(d.id) && o.topics.includes(x.topic));
      const n = st.reduce((a, x) => a + x.n, 0), ok = st.reduce((a, x) => a + x.ok, 0);
      const li = h(`<li><span><b>${esc(o.title_km)}</b><small>${esc(o.title_en)}</small></span>
        <span class="acc">${kh(pool.length)} សំណួរ${n ? ` · ត្រូវលើកដំបូង ${Math.round((ok / n) * 100)}%` : ''}</span>
        <button class="btn btn-soft" type="button" ${pool.length ? '' : 'disabled'}>ហាត់</button></li>`);
      li.querySelector('button').onclick = () => startSession(d, pool, 6, null, { mode: 'practice', label: o.title_km });
      ul.appendChild(li);
    });
    list.appendChild(sec);
  });
}

// ---------- សមិទ្ធផល ----------
function recentRows(entries) {
  if (!entries.length) return '<p class="empty">មិនទាន់មានការហាត់ ឬការសាកល្បងដែលបានបញ្ចប់ទេ។</p>';
  return entries.map((x) => {
    const d = courseById(x.course), s = x.section ? sectionOf(x.course, x.section) : null;
    const title = s ? `មេរៀន៖ ${s.title_km}` : (x.label || 'ហាត់រៀន');
    return `<div class="row"><span><b>${esc(title)}</b><small>${esc(d?.title_km || '')} · ${shortDate(x.t)}</small></span><span class="num">${x.score}/${x.total}</span></div>`;
  }).join('');
}
function topicRows(rows) {
  return rows.map((r) => { const n = topicName(r.topic, courseById(r.course)); return barRow(esc(n.km), `${esc(n.en)} · ${kh(r.n)} ចម្លើយ`, r.pct, levelCls(r.pct)); }).join('');
}
function renderProgress() {
  const totalSecs = COURSES.reduce((a, d) => a + d.sections.length, 0), doneSecs = COURSES.reduce((a, d) => a + doneCount(d), 0);
  const answered = state.answers.length, right = state.answers.filter((a) => a.ok).length;
  $('statRow').innerHTML = [
    [`${doneSecs}/${totalSecs || '–'}`, 'មេរៀនបានបញ្ចប់'],
    [state.xp, 'XP'],
    [answered ? Math.round((right / answered) * 100) + '%' : '–', 'ឆ្លើយត្រូវលើកដំបូង'],
    [streak(), 'ថ្ងៃរៀនជាប់គ្នា'],
  ].map(([v, l]) => `<div class="figure"><b>${v}</b><span>${l}</span></div>`).join('');

  $('worldProgress').innerHTML = COURSES.length
    ? COURSES.map((d) => barRow(esc(d.title_km), `${kh(doneCount(d))}/${kh(d.sections.length)} មេរៀន`, courseProgress(d))).join('')
    : loadingOrError();

  const days = [];
  for (let k = 6; k >= 0; k--) { const t = new Date(); t.setDate(t.getDate() - k); days.push(t); }
  const counts = days.map((t) => state.answers.filter((a) => dayKey(a.t) === dayKey(t)).length);
  const max = Math.max(1, ...counts);
  $('activityChart').innerHTML = days.map((t, i) => `<div class="wk${i === 6 ? ' today' : ''}"><b>${counts[i] || ''}</b><i style="height:${Math.max(3, (counts[i] / max) * 130)}px"></i></div>`).join('');
  $('activityChart').insertAdjacentHTML('afterend', '');
  $('activityChart').nextElementSibling?.classList.contains('week-labels') && $('activityChart').nextElementSibling.remove();
  $('activityChart').insertAdjacentHTML('afterend', `<div class="week-labels">${days.map((t, i) => `<span>${i === 6 ? 'ថ្ងៃនេះ' : WEEKDAYS[t.getDay()]}</span>`).join('')}</div>`);
  $('activityChart').setAttribute('aria-label', `សំណួរដែលបានឆ្លើយក្នុង ៧ ថ្ងៃចុងក្រោយ៖ ${counts.join(', ')}`);

  const unlocked = new Set(unlockedBadges());
  $('badgeGrid').innerHTML = badges().map((b) => medalEl(b, unlocked.has(b.id))).join('');
  const ts = topicStats().sort((a, b) => String(a.course).localeCompare(String(b.course)) || b.pct - a.pct);
  $('topicList').innerHTML = ts.length ? topicRows(ts) : '<p class="empty">ឆ្លើយសំណួរខ្លះសិន ដើម្បីមើលថាអ្នកពូកែប្រធានបទណា។</p>';
  $('recentList').innerHTML = recentRows(state.log.slice(-8).reverse());
  animateFills($('view'));
}

// ---------- សម្រាប់មាតាបិតា ----------
async function renderParent() {
  const totalSecs = COURSES.reduce((a, d) => a + d.sections.length, 0), doneSecs = COURSES.reduce((a, d) => a + doneCount(d), 0);
  const challenges = state.log.filter((x) => x.section);
  const avg = challenges.length ? Math.round(challenges.reduce((a, x) => a + x.pct, 0) / challenges.length) : null;
  const weekAgo = Date.now() - 7 * 86400000;
  const daysThisWeek = new Set([...state.log, ...state.answers].filter((x) => x.t >= weekAgo).map((x) => dayKey(x.t))).size;
  $('kpiRow').innerHTML = [
    [`${doneSecs}/${totalSecs || '–'}`, 'មេរៀនបានបញ្ចប់'],
    [avg == null ? '–' : avg + '%', 'ពិន្ទុសាកល្បងមធ្យម'],
    [state.answers.length, 'សំណួរបានឆ្លើយ'],
    [`${daysThisWeek}/7`, 'ថ្ងៃរៀនក្នុងសប្តាហ៍នេះ'],
  ].map(([v, l]) => `<div class="figure"><b>${v}</b><span>${l}</span></div>`).join('');

  $('pCourses').innerHTML = COURSES.length ? COURSES.map((d) => barRow(esc(d.title_km),
    d.sections.map((s) => { const b = best(d.id, s.id); return `${esc(s.title_km)}៖ ${b == null ? 'មិនទាន់រៀន' : b + '%'}`; }).join(' · '),
    courseProgress(d))).join('') : loadingOrError();
  $('pScores').innerHTML = challenges.length ? challenges.slice(-8).reverse().map((x) => {
    const d = courseById(x.course), s = sectionOf(x.course, x.section);
    return barRow(esc(s?.title_km || x.section), `${shortDate(x.t)} · ${x.score}/${x.total}`, x.pct, d && x.pct >= passMark(d) ? 'good' : 'low');
  }).join('') : '<p class="empty">មិនទាន់មានការសាកល្បងមេរៀនដែលបានបញ្ចប់ទេ។</p>';

  const ts = topicStats().filter((r) => r.n >= 3);
  const strong = ts.filter((r) => r.pct >= 80).sort((a, b) => b.pct - a.pct);
  const weak = ts.filter((r) => r.pct < 60).sort((a, b) => a.pct - b.pct);
  const few = '<p class="empty">មិនទាន់មានចម្លើយគ្រប់គ្រាន់ទេ។ ប្រធានបទនឹងបង្ហាញ បន្ទាប់ពីឆ្លើយលើកដំបូងចាប់ពី ៣ ដងឡើងទៅ។</p>';
  $('pStrong').innerHTML = strong.length ? topicRows(strong) : few;
  $('pWeak').innerHTML = weak.length ? topicRows(weak) : (ts.length ? '<p class="empty">មិនមានប្រធានបទខ្សោយទេ។</p>' : few);
  $('pActivity').innerHTML = recentRows(state.log.slice(-10).reverse());
  animateFills($('view'));

  const reco = $('pReco');
  if (!STUDENT_ID) { reco.innerHTML = '<p class="empty">អនុសាសន៍ត្រូវការកន្លែងផ្ទុកក្នុងកម្មវិធីរុករក ដែលត្រូវបានបិទនៅទីនេះ។</p>'; return; }
  reco.innerHTML = '<p class="empty">កំពុងផ្ទុក…</p>';
  try {
    const res = await fetch(`/api/recommendation?studentId=${encodeURIComponent(STUDENT_ID)}`);
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    if (route.name !== 'parent') return;
    const recs = out.recommendations || [];
    const warn = out.model?.warning ? `<p class="note">ចំណាំ៖ គំរូនេះត្រូវបានបង្ហាត់លើសិស្សក្លែងធ្វើ។ <small>${esc(out.model.warning)}</small></p>` : '';
    if (!recs.length) { reco.innerHTML = warn + '<p class="empty">មិនទាន់មានអនុសាសន៍ទេ។ វានឹងបង្ហាញ បន្ទាប់ពីកូនអ្នកឆ្លើយសំណួរក្នុងប្រធានបទណាមួយ។</p>'; return; }
    const TAG = { needs_more_practice: ['ត្រូវហាត់បន្ថែម', 't-low'], progressing: ['កំពុងរីកចម្រើន', 't-mid'], ready_for_next_topic: ['ត្រៀមរៀនបន្ត', 't-good'] };
    reco.innerHTML = warn + recs.map((r) => {
      const name = topicName(r.topic);
      let tag, text;
      if (r.status === 'ok') { tag = TAG[r.label] || [r.label, 't-na']; text = `${esc(r.guidance?.km || '')}<small>${esc(r.guidance?.en || '')}</small>`; }
      else if (r.status === 'insufficient_data') { tag = ['ទិន្នន័យមិនទាន់គ្រប់', 't-na']; text = `ត្រូវការចម្លើយ ${r.needed} (មាន ${r.answers}) មុនពេល KELA អាចណែនាំបាន។`; }
      else { tag = ['មិនអាចប្រើបាន', 't-na']; text = 'គំរូណែនាំមិនត្រូវបានផ្ទុកនៅលើម៉ាស៊ីនមេទេ។'; }
      return `<div class="reco"><span class="tag ${tag[1]}">${esc(tag[0])}</span><p><b>${esc(name.km)}</b><br>${text}</p></div>`;
    }).join('');
  } catch (error) {
    reco.innerHTML = `<p class="empty">មិនអាចទាញយកអនុសាសន៍បានទេ៖ ${esc(error.message)}</p>`;
  }
}

async function deleteServerData() {
  if (!STUDENT_ID) return;
  if (!confirm('លុបចម្លើយ តម្រុយ និងកំណត់ត្រាការនិយាយទាំងអស់ ដែលម៉ាស៊ីនមេ KELA រក្សាទុកសម្រាប់កូននេះ? វឌ្ឍនភាពក្នុងកម្មវិធីរុករកនេះមិនប៉ះពាល់ទេ។')) return;
  const status = $('deleteStatus');
  status.textContent = 'កំពុងលុប…';
  try {
    const res = await fetch(`/api/students/${encodeURIComponent(STUDENT_ID)}`, { method: 'DELETE' });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    status.textContent = `បានលុប ${out.deleted} កំណត់ត្រាពីម៉ាស៊ីនមេ។`;
  } catch (error) {
    status.textContent = `មិនអាចលុបបានទេ៖ ${error.message}`;
  }
}

// ---------- profile ----------
const COLORS = ['#7555D9', '#FF9D91', '#91D7F5', '#A8E6CF', '#FFD76A', '#2A2350'];
let colorChoice = '#7555D9';
function openProfile() {
  $('profileName').value = state.profile.name || '';
  colorChoice = state.profile.color || '#7555D9';
  $('avatarPick').innerHTML = COLORS.map((c) => `<button type="button" data-av="${c}" class="${c === colorChoice ? 'sel' : ''}" style="background:${c}" aria-label="ពណ៌ ${c}"></button>`).join('');
  $('profileDlg').hidden = false;
  $('profileName').focus();
}

// =====================================================================================================================
// Lesson player: រុករក → ស្វែងយល់ → រៀន → ហាត់ → សាកល្បង → រង្វាន់
// =====================================================================================================================
const STAGES = [
  { id: 'explore', km: 'រុករក' },
  { id: 'discover', km: 'ស្វែងយល់' },
  { id: 'learn', km: 'រៀន' },
  { id: 'practice', km: 'ហាត់' },
  { id: 'challenge', km: 'សាកល្បង' },
  { id: 'earn', km: 'រង្វាន់' },
];
const SECTION_Q = 5;     // questions in a lesson challenge (unchanged)
const PRACTICE_Q = 3;    // warm-up questions inside a lesson
let L = null;            // the open lesson: { d, s, stage, seen, ex, result, practiceIds }
let S = null;            // the running question session

function openPlayer() {
  $('player').hidden = false;
  document.body.style.overflow = 'hidden';
  $('closeBtn').focus({ preventScroll: true });
}
function stopAudio() { Voice.token++; Voice.current?.pause(); }

function openLesson(d, s) {
  state.last = { course: d.id, section: s.id }; save();
  COURSE = { d };
  S = null;
  L = { d, s, stage: 0, seen: new Set(), ex: pickExample(d, s), result: null, practiceIds: [] };
  $('player').classList.remove('quiz-only');
  $('pUnit').textContent = `${d.title_km} · មេរៀនទី ${kh(d.sections.indexOf(s) + 1)}`;
  $('pTitle').textContent = s.title_km;
  openPlayer();
  gotoStage(0);
}

function gotoStage(i) {
  if (!L) return;
  stopAudio();
  if (Voice.recording) Voice.recorder?.stop();
  S = null; // leaving a practice or challenge part-way abandons it (nothing is saved for unfinished sessions)
  L.stage = i; L.seen.add(i);
  $('stepper').innerHTML = STAGES.map((st, k) => `<li class="${k === i ? 'current' : L.seen.has(k) ? 'done' : ''}">
    <button type="button" data-stage="${k}" ${k === i ? 'aria-current="step"' : ''}><span class="st-n">${kh(k + 1)}</span><span>${st.km}</span></button></li>`).join('');
  $('stageView').hidden = true; $('quizView').hidden = true; $('resultView').hidden = true;
  $('stagePrev').hidden = i === 0;
  $('stageNext').hidden = i >= 4;
  $('stageNext').textContent = i < 4 ? `${STAGES[i + 1].km} →` : '';
  $('stageLabel').textContent = `ជំហានទី ${kh(i + 1)} · ${STAGES[i].km}`;
  ({ explore: stageExplore, discover: stageDiscover, learn: stageLearn, practice: stagePractice, challenge: stageChallenge, earn: stageEarn })[STAGES[i].id]();
  document.querySelector('.player-body').scrollTop = 0;
}

function showStage(node) {
  const v = $('stageView');
  v.replaceChildren(node);
  v.hidden = false;
  paintMascots(v);
}
const guide = (msg, mood = 'happy') => `<div class="guide"><span class="mascot" data-mascot data-mood="${mood}"></span><p>${msg}</p></div>`;
function cheer(root, text) {
  const ex = root.querySelector('.explain');
  if (ex) { ex.className = 'explain win'; ex.innerHTML = text; }
  setMood(root.querySelector('.guide [data-mascot]'), 'cheer');
}
function say(root, text, cls = '') {
  const ex = root.querySelector('.explain');
  if (ex) { ex.className = 'explain ' + cls; ex.innerHTML = text; }
}
const N = (x) => `<span class="num">${fmt(x)}</span>`;
const F = (n, d) => fmtFracs(`${n}/${d}`);

// ---------- choosing the example a section is explained with ----------
const PLACES = [
  { km: 'ខ្ទង់រាយ', short: 'រាយ', en: 'ones' }, { km: 'ខ្ទង់ដប់', short: 'ដប់', en: 'tens' }, { km: 'ខ្ទង់រយ', short: 'រយ', en: 'hundreds' },
  { km: 'ខ្ទង់ពាន់', short: 'ពាន់', en: 'thousands' }, { km: 'ខ្ទង់ម៉ឺន', short: 'ម៉ឺន', en: 'ten-thousands' }, { km: 'ខ្ទង់សែន', short: 'សែន', en: 'hundred-thousands' },
];
const UNIT_KM = { ten: 'ខ្ទង់ដប់', hundred: 'ខ្ទង់រយ', thousand: 'ខ្ទង់ពាន់', 'ten-thousand': 'ខ្ទង់ម៉ឺន' };
const numsIn = (text) => (String(text || '').match(/\d+(?: \d{3})*/g) || []).map((x) => Number(x.replace(/ /g, '')));
const fracsIn = (text) => [...String(text || '').matchAll(/(\d+)\s*\/\s*(\d+)/g)].map((m) => ({ n: +m[1], d: +m[2] }));
const digitAt = (x, p) => Math.floor(x / 10 ** p) % 10;
const digitSum = (x) => String(x).split('').reduce((a, c) => a + +c, 0);

// The example is a real question from the section. It is left out of the section's practice and challenge
// (when there are enough other questions), because Discover works it out in front of the child.
function pickExample(d, s) {
  const pool = sectionPool(d, s);
  const has = (t) => s.topics.some((x) => x.startsWith(t));
  const bestOf = (fn) => {
    let top = null;
    for (const q of pool) { const r = fn(q); if (r && (!top || r.score > top.score)) top = { q, data: r.data, score: r.score }; }
    return top;
  };
  let kind = null, hit = null;
  if (has('fraction')) {
    kind = 'fraction';
    hit = bestOf((q) => {
      const fr = fracsIn(q.visual).filter((f) => f.d >= 2 && f.d <= 12 && f.n <= f.d).slice(0, 3);
      if (!fr.length) return null;
      const op = /\+/.test(q.visual) ? '+' : /\s[-−]\s/.test(q.visual) ? '-' : null;
      return { data: { fr, op }, score: (op ? 3 : 0) + (fr.length === 2 ? 2 : fr.length > 2 ? 1 : 0) };
    });
  } else if (has('addition')) {
    kind = 'addition';
    hit = bestOf((q) => {
      const n = numsIn(q.visual);
      if ((String(q.visual).match(/\+/g) || []).length !== 1 || n.length !== 2 || !n[1]) return null;
      const [a, b] = n, carry = [0, 1, 2, 3, 4].some((p) => digitAt(a, p) + digitAt(b, p) >= 10);
      return { data: { a, b }, score: (Math.min(a, b) >= 10 ? 2 : 0) + (carry ? 1 : 0) + (a + b < 1000 ? 2 : 0) };
    });
  } else if (has('rounding')) {
    kind = 'rounding';
    hit = bestOf((q) => {
      const n = numsIn(q.visual), m = /nearest (ten-thousand|thousand|hundred|ten)\b/i.exec(q.prompt_en || '');
      if (n.length !== 1 || !m) return null;
      const unitName = m[1].toLowerCase(), unit = { ten: 10, hundred: 100, thousand: 1000, 'ten-thousand': 10000 }[unitName];
      if (n[0] < unit) return null;
      return { data: { n: n[0], unit, unitName }, score: (n[0] % unit ? 1 : 0) + (n[0] % unit !== unit / 2 ? 1 : 0) };
    });
  } else if (has('compare')) {
    kind = 'compare';
    hit = bestOf((q) => {
      const n = numsIn(q.visual);
      return q.topic === 'compare' && n.length === 2 && n[0] !== n[1] ? { data: { a: n[0], b: n[1] }, score: 1 } : null;
    });
  }
  if (!hit) {
    kind = 'place';
    hit = bestOf((q) => {
      const n = numsIn(q.visual).filter((x) => x >= 10 && x < 1e6);
      if (!n.length) return null;
      const x = n[0];
      return { data: { n: x }, score: (numsIn(q.visual).length === 1 ? 3 : 0) + (x >= 100 ? 2 : 0) + (digitSum(x) <= 30 ? 2 : 0) + (/0/.test(String(x)) ? 1 : 0) };
    });
  }
  if (!hit) return { kind: 'none', q: pool[0] || null, data: null };
  return { kind, q: hit.q, data: hit.data };
}

// ---------- shared pieces ----------
// Ones are single sticks, tens are bundles of ten sticks, bigger places are labelled value boxes.
function tokenHtml(p, { tag = 'span', filled = false, b2 = false, extra = '' } = {}) {
  const cls = `token${filled ? ' counted' : ''} ${extra}`;
  const attrs = tag === 'button' ? `type="button" aria-label="${fmt(10 ** p)}"` : '';
  if (p === 0) return `<${tag} class="${cls}" ${attrs}><svg width="14" height="60" viewBox="0 0 14 60">${ART.stick(3, 2, 56, b2 ? 'b2' : '')}</svg></${tag}>`;
  if (p === 1) return `<${tag} class="${cls}" ${attrs}><svg width="40" height="60" viewBox="0 0 40 60">${ART.bundle(3, 2, 56, b2 ? 'b2' : '')}</svg></${tag}>`;
  return `<${tag} class="${cls} tk-box${filled ? ' filled' : ''}${b2 ? ' b2' : ''}" ${attrs}>${fmt(10 ** p)}</${tag}>`;
}
function bigNumber(n, { buttons = false } = {}) {
  const s = String(n), P = s.length;
  return `<div class="big-number">${s.split('').map((c, i) => {
    const sp = i > 0 && (P - i) % 3 === 0 ? '<span class="digit space"></span>' : '';
    const p = P - 1 - i;
    return sp + (buttons ? `<button type="button" class="digit" data-i="${i}" data-p="${p}" aria-label="លេខ ${c} ${PLACES[p].km}">${c}</button>` : `<span class="digit" data-i="${i}" data-p="${p}">${c}</span>`);
  }).join('')}</div>`;
}
const placeHead = (p) => `<div class="pv-name">${PLACES[p].short}<small>${PLACES[p].en}</small></div>`;
function numberLine(lo, hi, marks, { ends = 'label', minor = 10 } = {}) {
  const pos = (x) => ((x - lo) / (hi - lo)) * 100;
  let html = '<div class="nline"><div class="nl-axis"></div>';
  for (let k = 0; k <= minor; k++) html += `<span class="nl-tick${k === 0 || k === minor ? '' : ' minor'}" style="left:${(k / minor) * 100}%"></span>`;
  for (const m of marks) html += `<span class="nl-pin${m.alt ? ' alt' : ''}" style="left:${pos(m.x)}%"><span>${fmt(m.x)}</span><i></i></span>`;
  if (ends === 'buttons') {
    html += '<span class="nl-mid" style="left:50%"></span>';
    html += `<button type="button" class="nl-end" data-end="${lo}" style="left:0%">${fmt(lo)}</button><button type="button" class="nl-end" data-end="${hi}" style="left:100%">${fmt(hi)}</button>`;
  } else {
    html += `<span class="nl-end label" style="left:0%">${fmt(lo)}</span><span class="nl-end label" style="left:100%">${fmt(hi)}</span>`;
  }
  return html + '</div>';
}
const stageName = (k) => `<p class="stage-name">ជំហានទី ${kh(k + 1)} · ${STAGES[k].km}</p>`;

// ---------- រុករក (EXPLORE) ----------
function stageExplore() {
  const { kind, data } = L.ex;
  const node = h('<div class="stage"></div>');
  const T = stageName(0);
  if (kind === 'place') {
    node.innerHTML = guide(`តោះសង់ចំនួន ${N(data.n)}! <b>ចុចលើវត្ថុនីមួយៗ</b> ដើម្បីរាប់។`) + `<div class="paper">${T}<div class="pv-host"></div>
      <div class="counter"><span>យើងរាប់បាន</span><span class="total" aria-live="polite">0</span><span>ក្នុងចំណោម ${N(data.n)}</span></div>
      <div class="explain">ឈើមួយដើម = 1 · បាច់មួយ = ឈើ 10 ដើម។ ចុចលើវត្ថុណាមួយ ដើម្បីចាប់ផ្តើម។</div>
      <div class="actions"><button type="button" class="btn btn-soft" data-auto>រាប់ទាំងអស់</button><button type="button" class="btn btn-line" data-reset>ចាប់ផ្តើមម្តងទៀត</button></div></div>`;
    buildPlaceExplore(node, data.n);
  } else if (kind === 'fraction') {
    const f = data.fr[0];
    node.innerHTML = guide(`ចុចលើចំណិតនំ ដើម្បីបង្កើត <b>${F(f.n, f.d)}</b> នៃនំ។`) + `<div class="paper">${T}
      <p style="text-align:center">នំមួយនេះត្រូវបានកាត់ជា <b class="num">${f.d}</b> ចំណិតស្មើៗគ្នា។</p>
      <div class="cakes"><div class="cake cake-big">${ART.pie(0, f.d, { size: 240, tap: true })}</div>
        <span class="fraction" aria-live="polite"><span data-top>0</span><span class="line"></span><span>${f.d}</span></span></div>
      <div class="explain">ចុចលើ ${kh(f.n)} ចំណិត។</div></div>`;
    const slices = [...node.querySelectorAll('.slice')];
    const toggle = (sg) => {
      sg.classList.toggle('on');
      const on = slices.filter((x) => x.classList.contains('on')).length;
      node.querySelector('[data-top]').textContent = on;
      if (on === f.n) cheer(node, `ត្រឹមត្រូវ! ${F(f.n, f.d)} គឺ ${kh(f.n)} ចំណិត ក្នុងចំណោម ${kh(f.d)} ចំណិតស្មើៗគ្នា។`);
      else say(node, on > f.n ? `នេះ ${kh(on)} ចំណិតហើយ។ ចុចម្តងទៀតលើចំណិតណាមួយ ដើម្បីដកចេញ។` : `បាន ${kh(on)} ចំណិតហើយ។ ត្រូវការ ${kh(f.n)}។`);
    };
    slices.forEach((sg) => {
      sg.addEventListener('click', () => toggle(sg));
      sg.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(sg); } });
    });
  } else if (kind === 'addition') {
    node.innerHTML = guide(`តោះបូក ${N(data.a)} + ${N(data.b)} ជាមួយបាច់ឈើ! <b>ផ្គុំជួរនីមួយៗ</b> ដោយចាប់ផ្តើមពីខ្ទង់រាយ។`) + `<div class="paper">${T}
      <p class="legend-line"><svg width="14" height="30" viewBox="0 0 14 60">${ART.stick(3, 2, 56)}</svg> ${N(data.a)} &nbsp;&nbsp; <svg width="14" height="30" viewBox="0 0 14 60">${ART.stick(3, 2, 56, 'b2')}</svg> ${N(data.b)}</p>
      <div class="pv-host"></div>
      <div class="counter"><span>ផលបូក</span><span class="total" aria-live="polite">?</span></div>
      <div class="explain">ចុច <b>ផ្គុំ</b> នៅជួរដែលមានពណ៌លឿង។</div>
      <div class="actions"><button type="button" class="btn btn-line" data-reset>ចាប់ផ្តើមម្តងទៀត</button></div></div>`;
    buildAddExplore(node, data.a, data.b);
  } else if (kind === 'rounding') {
    const { n, unit } = data, lo = Math.floor(n / unit) * unit, hi = lo + unit;
    node.innerHTML = guide(`${N(n)} នៅជិតចំនួនគត់មួយណាជាង? ចុចលើចំនួនដែល<b>នៅជិតជាងគេ</b>។`) + `<div class="paper">${T}
      ${numberLine(lo, hi, [{ x: n }], { ends: 'buttons' })}<div style="height:36px"></div>
      <div class="explain">បន្ទាត់ដាច់ៗពណ៌ក្រហម នៅចំពាក់កណ្តាល គឺ ${N(lo + unit / 2)}។</div></div>`;
    node.querySelectorAll('[data-end]').forEach((b) => b.addEventListener('click', () => {
      const x = +b.dataset.end, ans = n - lo < hi - n ? lo : hi;
      node.querySelectorAll('[data-end]').forEach((e) => e.classList.remove('win', 'oops'));
      if (x === ans) {
        b.classList.add('win');
        cheer(node, n - lo === hi - n
          ? `ត្រឹមត្រូវ! ${N(n)} នៅចំពាក់កណ្តាល ហើយពាក់កណ្តាលត្រូវបង្គត់<b>ឡើង</b>ទៅ ${N(hi)}។`
          : `ត្រឹមត្រូវ! ${N(n)} នៅឆ្ងាយពី ${N(x)} តែ ${N(Math.abs(n - x))} ប៉ុណ្ណោះ។`);
      } else {
        b.classList.add('oops');
        say(node, `${N(n)} នៅឆ្ងាយពី ${N(x)} ចំនួន ${N(Math.abs(n - x))}។ តើចុងម្ខាងទៀតនៅជិតជាងទេ?`, 'oops');
      }
    }));
  } else if (kind === 'compare') {
    const { a, b } = data, diff = Math.abs(a - b);
    const span = 10 ** Math.ceil(Math.log10(Math.max(2, diff) * 2.5));
    let lo = Math.floor(Math.min(a, b) / span) * span, hi = Math.ceil(Math.max(a, b) / span) * span;
    if (hi === lo) hi += span;
    node.innerHTML = guide('ចំនួនពីរនៅលើបន្ទាត់ចំនួន! ចុចលើចំនួនដែល<b>ធំជាង</b>។') + `<div class="paper">${T}
      ${numberLine(lo, hi, [{ x: a }, { x: b, alt: true }])}<div style="height:36px"></div>
      <div class="actions"><button type="button" class="btn btn-line num" data-x="${a}" style="font-size:24px">${fmt(a)}</button>
      <button type="button" class="btn btn-line num" data-x="${b}" style="font-size:24px">${fmt(b)}</button></div>
      <div class="explain">ចំនួននៅខាងស្តាំ ធំជាងចំនួននៅខាងឆ្វេង។</div></div>`;
    node.querySelectorAll('[data-x]').forEach((btn) => btn.addEventListener('click', () => {
      if (+btn.dataset.x === Math.max(a, b)) cheer(node, `ត្រឹមត្រូវ! ${N(Math.max(a, b))} នៅខាងស្តាំជាង ដូច្នេះវាធំជាង។`);
      else say(node, 'មើលម្តងទៀត៖ តើចំនួនមួយណានៅខាងស្តាំជាង?', 'oops');
    }));
  } else {
    node.innerHTML = guide('តោះមើលគំនិតសំខាន់នៃមេរៀនថ្ងៃនេះ!') + `<div class="paper">${T}${learnIdeaHtml()}</div>`;
  }
  showStage(node);
}

function buildPlaceExplore(node, n) {
  const host = node.querySelector('.pv-host'), digits = String(n).split('').map(Number), P = digits.length;
  let total = 0, timer = null;
  const draw = () => {
    clearInterval(timer); total = 0;
    node.querySelector('.total').textContent = '0';
    say(node, 'ឈើមួយដើម = 1 · បាច់មួយ = ឈើ 10 ដើម។ ចុចលើវត្ថុណាមួយ ដើម្បីចាប់ផ្តើម។');
    host.innerHTML = `<div class="place-table" style="grid-template-columns:repeat(${P},minmax(0,1fr))">${digits.map((dg, i) => {
      const p = P - 1 - i;
      return `<div class="pv-col" data-p="${p}">${placeHead(p)}
        <div class="pv-tokens">${dg ? Array.from({ length: dg }, () => tokenHtml(p, { tag: 'button' })).join('') : '<span class="pv-zero">0</span>'}</div>
        <div class="pv-val"></div></div>`;
    }).join('')}</div>`;
    host.querySelectorAll('.token').forEach((t) => t.addEventListener('click', () => count(t)));
  };
  const count = (t) => {
    if (t.classList.contains('counted')) return;
    const col = t.closest('.pv-col'), p = +col.dataset.p, val = 10 ** p;
    t.classList.add('counted', 'pop');
    if (t.classList.contains('tk-box')) t.classList.add('filled');
    total += val;
    col.querySelector('.pv-val').textContent = fmt(col.querySelectorAll('.counted').length * val);
    node.querySelector('.total').textContent = fmt(total);
    if (total === n) cheer(node, `ល្អណាស់! អ្នកបានសង់ចំនួន ${N(n)} ពីខ្ទង់នីមួយៗរបស់វា។`);
    else say(node, `+${N(val)} ពី${PLACES[p].km}។`);
  };
  node.querySelector('[data-reset]').onclick = draw;
  node.querySelector('[data-auto]').onclick = () => {
    const left = [...host.querySelectorAll('.token:not(.counted)')];
    if (reduceMotion()) { left.forEach(count); return; }
    clearInterval(timer);
    timer = setInterval(() => { const t = left.shift(); if (!t || !t.isConnected) return clearInterval(timer); count(t); }, 110);
  };
  draw();
}

function buildAddExplore(node, a, b) {
  const host = node.querySelector('.pv-host'), sum = a + b, P = String(sum).length;
  let carryIn, step;
  const tokensFor = (p) => {
    const out = Array.from({ length: digitAt(a, p) }, () => tokenHtml(p, { filled: p >= 2 })).join('')
      + Array.from({ length: digitAt(b, p) }, () => tokenHtml(p, { b2: true, filled: p >= 2 })).join('');
    return out || '<span class="pv-zero">0</span>';
  };
  const mark = () => host.querySelectorAll('.pv-col').forEach((c) => {
    const p = +c.dataset.p;
    c.classList.toggle('glow', p === step);
    c.querySelector('[data-join]').disabled = p !== step;
  });
  const draw = () => {
    carryIn = Array(P + 1).fill(0); step = 0;
    node.querySelector('.total').textContent = '?';
    say(node, 'ចុច <b>ផ្គុំ</b> នៅជួរដែលមានពណ៌លឿង។');
    host.innerHTML = `<div class="place-table" style="grid-template-columns:repeat(${P},minmax(0,1fr))">${Array.from({ length: P }, (_, i) => {
      const p = P - 1 - i;
      return `<div class="pv-col" data-p="${p}">${placeHead(p)}<div class="pv-tokens">${tokensFor(p)}</div><div class="pv-val"></div>
        <button type="button" class="btn btn-soft" data-join="${p}" style="min-height:44px;padding:4px 14px">ផ្គុំ</button></div>`;
    }).join('')}</div>`;
    host.querySelectorAll('[data-join]').forEach((btn) => btn.addEventListener('click', () => join(+btn.dataset.join)));
    mark();
  };
  const join = (p) => {
    if (p !== step) return;
    const col = host.querySelector(`.pv-col[data-p="${p}"]`);
    const da = digitAt(a, p), db = digitAt(b, p), c = carryIn[p], s = da + db + c;
    col.querySelector('.pv-tokens').innerHTML = s % 10 ? Array.from({ length: s % 10 }, () => tokenHtml(p, { filled: true, extra: 'pop' })).join('') : '<span class="pv-zero">0</span>';
    col.querySelector('.pv-val').textContent = `${da} + ${db}${c ? ' + 1' : ''} = ${s}`;
    col.querySelector('[data-join]').hidden = true;
    if (s >= 10) {
      carryIn[p + 1] = 1;
      const nextCol = host.querySelector(`.pv-col[data-p="${p + 1}"] .pv-tokens`);
      if (nextCol) { nextCol.querySelector('.pv-zero')?.remove(); nextCol.insertAdjacentHTML('afterbegin', tokenHtml(p + 1, { filled: true, extra: 'pop' })); }
      say(node, `បាន ${N(s)}! ដប់នៅ${PLACES[p].km} ស្មើនឹងមួយនៅ${PLACES[p + 1].km} ដូច្នេះយក 1 ទៅជួរបន្ទាប់។`);
    } else {
      say(node, `${da} + ${db}${c ? ' + 1' : ''} = ${N(s)} នៅ${PLACES[p].km}។`);
    }
    step++;
    mark();
    if (step === P) {
      node.querySelector('.total').textContent = fmt(sum);
      cheer(node, `ល្អណាស់! ${N(a)} + ${N(b)} = <b>${N(sum)}</b>`);
    }
  };
  node.querySelector('[data-reset]').onclick = draw;
  draw();
}

// ---------- ស្វែងយល់ (DISCOVER) ----------
function stageDiscover() {
  const { kind, data } = L.ex;
  const node = h('<div class="stage"></div>');
  const T = stageName(1);
  if (kind === 'place') {
    const { n } = data, digits = String(n).split('').map(Number), P = digits.length;
    node.innerHTML = guide('លេខនីមួយៗមានតួនាទីរបស់វា! <b>ចុចលើលេខនីមួយៗ</b> ដើម្បីមើលតម្លៃរបស់វា។') + `<div class="paper">${T}
      ${bigNumber(n, { buttons: true })}
      <div class="place-table" style="grid-template-columns:repeat(${P},minmax(0,1fr))">${digits.map((_, i) => {
        const p = P - 1 - i;
        return `<div class="pv-col" data-p="${p}">${placeHead(p)}<div class="pv-val"></div></div>`;
      }).join('')}</div>
      <div class="expanded" aria-live="polite"></div>
      <div class="explain">ចុចលើលេខណាមួយខាងលើ។</div></div>`;
    const seen = new Map();
    node.querySelectorAll('button.digit').forEach((btn) => btn.addEventListener('click', () => {
      const p = +btn.dataset.p, dg = digits[+btn.dataset.i], val = dg * 10 ** p;
      node.querySelectorAll('.digit').forEach((x) => x.classList.remove('sel'));
      node.querySelectorAll('.pv-col').forEach((c) => c.classList.toggle('glow', +c.dataset.p === p));
      btn.classList.add('on', 'sel');
      node.querySelector(`.pv-col[data-p="${p}"] .pv-val`).textContent = fmt(val);
      seen.set(p, val);
      const parts = [...seen.entries()].sort((x, y) => y[0] - x[0]);
      const ex = node.querySelector('.expanded');
      ex.innerHTML = parts.map(([, v]) => `<span class="chip">${fmt(v)}</span>`).join('<span>+</span>');
      if (seen.size === P) {
        ex.innerHTML = `<span>${fmt(n)} =</span>` + ex.innerHTML;
        cheer(node, `ល្អណាស់! ${N(n)} = ${parts.map(([, v]) => N(v)).join(' + ')}។ នេះហៅថា <b>ទម្រង់ពង្រាយ</b>។`);
      } else {
        say(node, `លេខ <b class="num">${dg}</b> នៅ<b>${PLACES[p].km}</b> ដូច្នេះតម្លៃរបស់វាគឺ <b>${dg} × ${N(10 ** p)} = ${N(val)}</b>។`);
      }
    }));
  } else if (kind === 'fraction') {
    const { fr, op } = data;
    const same = fr.length >= 2 && fr.every((f) => f.d === fr[0].d);
    const action = same && op === '+' ? 'add' : same && op === '-' && fr[0].n >= fr[1].n ? 'sub' : same && fr.length === 2 && !op ? 'cmp' : null;
    const ACT = { add: 'បូកបញ្ចូលគ្នា', sub: 'ដកចេញ', cmp: 'មួយណាធំជាង?' };
    node.innerHTML = guide('ប្រភាគមានលេខពីរ។ <b>ចុចលេខខាងលើ និងលេខខាងក្រោម</b> ដើម្បីដឹងន័យរបស់វា។') + `<div class="paper">${T}
      <div class="cakes">${fr.map((f, k) => `<div class="cake" data-k="${k}">${ART.pie(f.n, f.d)}
        <span class="fraction"><button type="button" data-top="${k}">${f.n}</button><span class="line"></span><button type="button" data-bot="${k}">${f.d}</button></span></div>`).join(
        op ? `<span class="fraction" style="align-self:center">${op === '+' ? '+' : '−'}</span>` : '')}
        <div class="cake" data-result hidden></div></div>
      ${action ? `<div class="actions"><button type="button" class="btn btn-primary" data-act>${ACT[action]}</button></div>` : ''}
      <div class="explain">ចុចលើលេខណាមួយ។</div></div>`;
    const cake = (k) => node.querySelector(`.cake[data-k="${k}"]`);
    const clear = () => node.querySelectorAll('.glow,.sel,.glow-all').forEach((x) => x.classList.remove('glow', 'sel', 'glow-all'));
    node.querySelectorAll('[data-top]').forEach((b) => b.addEventListener('click', () => {
      const k = +b.dataset.top, f = fr[k]; clear(); b.classList.add('sel');
      cake(k).querySelectorAll('.slice.on').forEach((x) => x.classList.add('glow'));
      say(node, `លេខខាងលើ <b class="num">${f.n}</b> ជា<b>ភាគយក</b>៖ យើងយក ${kh(f.n)} ចំណិត។`);
    }));
    node.querySelectorAll('[data-bot]').forEach((b) => b.addEventListener('click', () => {
      const k = +b.dataset.bot, f = fr[k]; clear(); b.classList.add('sel');
      cake(k).classList.add('glow-all');
      say(node, `លេខខាងក្រោម <b class="num">${f.d}</b> ជា<b>ភាគបែង</b>៖ នំទាំងមូលត្រូវបានកាត់ជា ${kh(f.d)} ចំណិតស្មើៗគ្នា។`);
    }));
    node.querySelector('[data-act]')?.addEventListener('click', () => {
      clear();
      const [x, y] = fr, d = x.d;
      if (action === 'cmp') {
        const sign = x.n > y.n ? '>' : x.n < y.n ? '<' : '=';
        cheer(node, `${F(x.n, d)} <b>${sign}</b> ${F(y.n, d)}។ ចំណិតមានទំហំស្មើគ្នា ដូច្នេះប្រៀបធៀបភាគយក៖ <span class="num">${x.n} ${sign} ${y.n}</span>។`);
        return;
      }
      const total = action === 'add' ? fr.reduce((a, f) => a + f.n, 0) : x.n - y.n;
      const res = node.querySelector('[data-result]');
      res.hidden = false;
      res.innerHTML = `${ART.pie(Math.min(total, d), d)}<span class="fraction"><span>${total}</span><span class="line"></span><span>${d}</span></span>`;
      cheer(node, `${fr.map((f) => F(f.n, d)).join(action === 'add' ? ' + ' : ' − ')} = ${F(total, d)}។ ភាគបែងដូចគ្នា៖ ${action === 'add' ? 'បូក' : 'ដក'}ភាគយក ហើយរក្សាភាគបែង <span class="num">${d}</span> ដដែល។`);
    });
  } else if (kind === 'addition') {
    const { a, b } = data, sum = a + b, P = String(sum).length;
    const cell = (x, p) => `<span class="ca-cell" data-p="${p}">${x}</span>`;
    const row = (x) => Array.from({ length: P }, (_, i) => { const p = P - 1 - i; return cell(x >= 10 ** p || p === 0 ? digitAt(x, p) : '', p); }).join('');
    node.innerHTML = guide('ឥឡូវបូកតាមជួរឈរ ដូចក្នុងសៀវភៅ។ ចាប់ផ្តើមពី<b>ខ្ទង់រាយ</b>ជានិច្ច!') + `<div class="paper">${T}
      <div class="col-add-wrap"><div class="col-add" style="grid-template-columns:repeat(${P + 1},auto)">
        <span class="ca-cell"></span>${Array.from({ length: P }, (_, i) => `<span class="ca-cell ca-carry" data-carry="${P - 1 - i}"></span>`).join('')}
        <span class="ca-cell"></span>${row(a)}
        <span class="ca-cell ca-op">+</span>${row(b)}
        <span class="ca-line"></span>
        <span class="ca-cell"></span>${Array.from({ length: P }, (_, i) => `<span class="ca-cell" data-sum="${P - 1 - i}"></span>`).join('')}
      </div></div>
      <div class="actions"><button type="button" class="btn btn-primary" data-step>បូកខ្ទង់រាយ →</button></div>
      <div class="explain">ចុចប៊ូតុង ដើម្បីបូកម្តងមួយជួរ។</div></div>`;
    let p = 0, carry = 0;
    const btn = node.querySelector('[data-step]');
    btn.addEventListener('click', () => {
      if (p >= P) return;
      node.querySelectorAll('.ca-on').forEach((x) => x.classList.remove('ca-on'));
      node.querySelectorAll(`.ca-cell[data-p="${p}"]`).forEach((x) => x.classList.add('ca-on'));
      const da = digitAt(a, p), db = digitAt(b, p), s = da + db + carry;
      const out = node.querySelector(`[data-sum="${p}"]`);
      out.textContent = s % 10; out.classList.add('ca-sum');
      const msg = `${PLACES[p].km}៖ <span class="num">${da} + ${db}${carry ? ' + 1' : ''} = ${s}</span>${carry ? ' (រួមទាំង 1 ដែលត្រាទុក)' : ''}។`;
      carry = s >= 10 ? 1 : 0;
      if (carry && p + 1 < P) node.querySelector(`[data-carry="${p + 1}"]`).textContent = '1';
      p++;
      if (p >= P) { btn.hidden = true; cheer(node, `${msg} ដូច្នេះ ${N(a)} + ${N(b)} = <b>${N(sum)}</b>។`); }
      else {
        say(node, `${msg} សរសេរ <b class="num">${s % 10}</b>${carry ? ` ហើយត្រាទុក <b class="num">1</b> ទៅ${PLACES[p].km}` : ''}។`);
        btn.textContent = `បូក${PLACES[p].km} →`;
      }
    });
  } else if (kind === 'rounding') {
    const { n, unit, unitName } = data, P = String(n).length, rp = Math.round(Math.log10(unit)), nextIdx = P - rp;
    const nd = digitAt(n, rp - 1), up = nd >= 5, res = up ? (Math.floor(n / unit) + 1) * unit : Math.floor(n / unit) * unit;
    node.innerHTML = guide(`ដើម្បីបង្គត់ត្រឹម${UNIT_KM[unitName]} សូមមើលលេខ<b>នៅខាងស្តាំបន្ទាប់</b>។ ចុចលើវា!`) + `<div class="paper">${T}
      ${bigNumber(n, { buttons: true })}
      <div class="actions"><span class="btn btn-line" style="pointer-events:none"><span class="num">0 1 2 3 4</span>&nbsp;បង្គត់ចុះ</span><span class="btn btn-line" style="pointer-events:none"><span class="num">5 6 7 8 9</span>&nbsp;បង្គត់ឡើង</span></div>
      <div class="explain">លេខនៅ${PLACES[rp].km}ត្រូវបានគូសសម្គាល់។ ចុចលើលេខនៅខាងស្តាំវា។</div></div>`;
    const digits = [...node.querySelectorAll('button.digit')];
    digits[P - 1 - rp].classList.add('sel');
    digits.forEach((dEl, i) => dEl.addEventListener('click', () => {
      if (i !== nextIdx) { say(node, i < nextIdx ? 'លេខនោះនៅដដែល។ មើលទៅខាងស្តាំបន្តិចទៀត!' : 'មើលតែមួយជំហានទៅខាងស្តាំ នៃលេខដែលគូសសម្គាល់។', 'oops'); return; }
      dEl.classList.add('on');
      cheer(node, `លេខបន្ទាប់គឺ <b class="num">${nd}</b> ដូច្នេះយើងបង្គត់<b>${up ? 'ឡើង' : 'ចុះ'}</b>៖ ${N(n)} → <b>${N(res)}</b>។`);
    }));
  } else if (kind === 'compare') {
    const { a, b } = data, P = Math.max(String(a).length, String(b).length);
    const cells = (x) => Array.from({ length: P }, (_, i) => { const p = P - 1 - i; return `<span class="digit" data-p="${p}">${x >= 10 ** p || p === 0 ? digitAt(x, p) : ''}</span>`; }).join('');
    node.innerHTML = guide('ប្រៀបធៀប<b>ខ្ទង់ម្តងមួយៗ</b> ចាប់ពីខាងឆ្វេង។ ខ្ទង់ដំបូងដែលខុសគ្នា ជាអ្នកសម្រេច!') + `<div class="paper">${T}
      <div class="place-table" style="grid-template-columns:repeat(${P},minmax(0,1fr));margin-bottom:12px">${Array.from({ length: P }, (_, i) => { const p = P - 1 - i; return `<div class="pv-col" data-p="${p}">${placeHead(p)}</div>`; }).join('')}</div>
      <div class="big-number">${cells(a)}</div><div class="big-number">${cells(b)}</div>
      <div class="actions"><button type="button" class="btn btn-primary" data-step>ប្រៀបធៀប${PLACES[P - 1].km} →</button></div>
      <div class="explain">${String(a).length !== String(b).length ? 'ចំនួនមួយមានខ្ទង់ច្រើនជាង។ ចុចដើម្បីប្រៀបធៀប!' : 'ចំនួនទាំងពីរមានខ្ទង់ស្មើគ្នា។ ចុចដើម្បីចាប់ផ្តើមពីខាងឆ្វេង។'}</div></div>`;
    let p = P - 1;
    const btn = node.querySelector('[data-step]');
    btn.addEventListener('click', () => {
      const sign = a > b ? '>' : '<';
      if (String(a).length !== String(b).length) {
        btn.hidden = true;
        cheer(node, `${N(Math.max(a, b))} មានខ្ទង់ច្រើនជាង ដូច្នេះវាធំជាង៖ <b>${N(a)} ${sign} ${N(b)}</b>។`);
        return;
      }
      node.querySelectorAll('.pv-col').forEach((c) => c.classList.toggle('glow', +c.dataset.p === p));
      node.querySelectorAll(`.digit[data-p="${p}"]`).forEach((x) => x.classList.add('on'));
      const da = digitAt(a, p), db = digitAt(b, p);
      if (da === db) {
        say(node, `${PLACES[p].km}៖ <span class="num">${da}</span> និង <span class="num">${db}</span> ដូចគ្នា។ មើលខ្ទង់បន្ទាប់ →`);
        p--;
        btn.textContent = `ប្រៀបធៀប${PLACES[p].km} →`;
      } else {
        btn.hidden = true;
        node.querySelectorAll(`.digit[data-p="${p}"]`).forEach((x) => x.classList.add('sel'));
        cheer(node, `${PLACES[p].km}៖ <span class="num">${da} ${da > db ? '>' : '<'} ${db}</span>។ ដូច្នេះ <b>${N(a)} ${sign} ${N(b)}</b>។`);
      }
    });
  } else {
    node.innerHTML = guide('អានគំនិតសំខាន់ ហើយមើលឧទាហរណ៍។') + `<div class="paper">${T}${learnIdeaHtml()}</div>`;
  }
  showStage(node);
}

// ---------- រៀន (LEARN: curriculum note + objectives) ----------
function sectionNote() { return (L.d.notes || []).find((n) => n.page === L.s.note_page) || null; }
function sectionObjectives() { return (L.d.objectives || []).filter((o) => o.topics?.some((t) => L.s.topics.includes(t))); }
function learnIdeaHtml() {
  const note = sectionNote(), q = L.ex.q;
  return `<div class="idea"><div><h3>${esc(note?.title_km || L.s.title_km)}</h3>
    <p class="idea-en">${note ? fmtFracs(esc(note.text_en)) : esc(L.s.title_en)}</p></div>
    ${q ? `<div class="idea-ex"><p class="kicker">ឧទាហរណ៍</p><div class="visual">${fmtFracs(esc(q.visual || ''))}</div>
      <p>${esc(q.prompt_km)}</p><p class="en">${esc(q.prompt_en || '')}</p></div>` : ''}</div>`;
}
function stageLearn() {
  const objs = sectionObjectives(), note = sectionNote();
  const node = h(`<div class="stage">${guide('នេះជាគំនិតសំខាន់នៃថ្ងៃនេះ។ ចុច <b>ស្តាប់</b> ខ្ញុំនឹងអានឲ្យស្តាប់!')}
    <div class="paper">${stageName(2)}${learnIdeaHtml()}
      <div class="actions" style="justify-content:flex-start"><button type="button" class="btn btn-primary" data-listen>${ICON.speaker}ស្តាប់</button>
      <button type="button" class="btn btn-line" data-ask-kela>សួរ KELA</button><span class="learn-status" id="learnStatus" aria-live="polite"></span></div>
      ${objs.length ? `<h3 style="margin:26px 0 4px">បន្ទាប់ពីមេរៀននេះ អ្នកអាច៖</h3>
      <ol class="goals">${objs.map((o) => `<li><div><b>${esc(o.title_km)}</b><small>${esc(o.title_en)}</small></div></li>`).join('')}</ol>` : ''}
    </div></div>`);
  node.querySelector('[data-listen]').onclick = () => {
    // Read the Khmer curriculum titles with KELA's Khmer voice (the same TTS the questions use).
    const parts = [note?.title_km || L.s.title_km, ...objs.map((o) => o.title_km)].filter(Boolean);
    Voice.speak(parts.map((p) => p.replace(/[។.]\s*$/, '')).join('។ ') + '។', 'learnStatus');
  };
  showStage(node);
}

// ---------- ហាត់ / សាកល្បង / រង្វាន់ inside a lesson ----------
function stagePractice() {
  const pool = sectionPool(L.d, L.s), exId = L.ex.q?.id;
  const others = pool.filter((q) => q.id !== exId);
  startSession(L.d, others.length ? others : pool, PRACTICE_Q, L.s, { mode: 'practice', context: 'lesson' });
  L.practiceIds = S ? S.qs.map((q) => q.id) : [];
}
function stageChallenge() {
  const all = sectionPool(L.d, L.s), exId = L.ex.q?.id;
  const fresh = all.filter((q) => q.id !== exId && !L.practiceIds.includes(q.id));
  const noEx = all.filter((q) => q.id !== exId);
  const pool = fresh.length >= SECTION_Q ? fresh : noEx.length >= SECTION_Q ? noEx : all;
  startSession(L.d, pool, SECTION_Q, L.s, { mode: 'challenge', context: 'lesson' });
}
function stageEarn() {
  if (L.result) { showResult(L.result); return; }
  showStage(h(`<div class="stage gate"><span class="mascot" data-mascot data-mood="happy"></span>
    <h3>ផ្កាយរបស់អ្នកកំពុងរង់ចាំ!</h3><p class="muted">បញ្ចប់ការសាកល្បង ដើម្បីមើលពិន្ទុ និងទទួលរង្វាន់។</p>
    <div class="actions"><button type="button" class="btn btn-primary" data-stage="4">ទៅការសាកល្បង</button></div></div>`));
}
function practiceDone() {
  const total = S.qs.length, score = S.score;
  S = null;
  $('quizView').hidden = true;
  showStage(h(`<div class="stage gate"><span class="mascot" data-mascot data-mood="cheer"></span>
    <h3>ហាត់រួចរាល់!</h3><p>អ្នកឆ្លើយត្រូវ <b>${kh(score)} ក្នុងចំណោម ${kh(total)}</b> នៅលើកដំបូង។</p>
    <p class="muted">ការសាកល្បងមាន ${kh(SECTION_Q)} សំណួរ ហើយឆ្លើយបានតែម្តងប៉ុណ្ណោះ។ ត្រូវការ ${passMark(L.d)}% ដើម្បីជាប់។</p>
    <div class="actions"><button type="button" class="btn btn-line" data-stage="3">ហាត់ម្តងទៀត</button>
    <button type="button" class="btn btn-primary" data-stage="4">ចាប់ផ្តើមការសាកល្បង</button></div></div>`));
  if (score === total) confetti(40);
}

// =====================================================================================================================
// Question sessions (lesson practice, lesson challenge, and the ហាត់រៀន page)
// =====================================================================================================================
const KEYS = 'កខគឃងច';
const PRAISE = ['ល្អណាស់!', 'ត្រឹមត្រូវ!', 'ពូកែណាស់!', 'អស្ចារ្យ!'];
const GENTLE = ['ជិតត្រូវហើយ! តោះមើលម្តងទៀត។', 'មិនអីទេ តោះស្វែងយល់ជាមួយគ្នា។', 'មិនទាន់ត្រូវទេ។ អ្នកអាចធ្វើបាន!'];

function startSession(d, pool, want, section, opts = {}) {
  // Random generation: shuffle the pool, take N, shuffle options per question (answer follows).
  const n = Math.min(want, pool.length);
  if (!n) { toast('មិនទាន់មានសំណួរនៅទីនេះទេ'); return; }
  const qs = shuffle(pool).slice(0, n).map((q) => ({
    ...q,
    opts: shuffle(q.options.map((text, index) => ({ text, index }))),
  }));
  S = { d, section, qs, i: 0, score: 0, answered: false, results: [], pool, want,
    mode: opts.mode || 'challenge', context: opts.context || 'solo', label: opts.label || null, attempt: 0 };
  if (S.context === 'solo') {
    L = null;
    $('player').classList.add('quiz-only');
    $('pUnit').textContent = S.label || (section ? section.title_km : 'ហាត់ចម្រុះ');
    $('pTitle').textContent = d.title_km;
    openPlayer();
  }
  $('stageView').hidden = true; $('resultView').hidden = true; $('quizView').hidden = false;
  showQuestion();
}

function showQuestion() {
  const q = S.qs[S.i]; S.answered = false; S.submitting = false; S.speechText = null; S.firstTry = true; S.attempt++;
  Voice.token++; Voice.current?.pause();
  $('qCounter').textContent = `សំណួរទី ${kh(S.i + 1)} / ${kh(S.qs.length)}`;
  $('liveScore').textContent = `ពិន្ទុ ${kh(S.score)}`;
  $('qBar').style.width = (S.i / S.qs.length) * 100 + '%';
  $('qDots').innerHTML = S.qs.map((_, k) => `<i class="${k < S.i ? (S.results[k] ? 'ok' : 'no') : k === S.i ? 'cur' : ''}"></i>`).join('');
  $('qMode').className = 'q-mode ' + S.mode;
  $('qMode').textContent = S.mode === 'practice' ? 'ហាត់៖ អាចសាកបានច្រើនដង' : 'សាកល្បង៖ ឆ្លើយបានតែម្តង';
  $('qVisual').innerHTML = fmtFracs(esc(q.visual || ''));
  $('qKm').textContent = q.prompt_km;
  $('qEn').textContent = q.prompt_en || '';
  $('ttsBtn').innerHTML = ICON.speaker + 'ស្តាប់';
  $('feedback').hidden = true; $('nextBtn').hidden = true; $('retryBtn').hidden = true;
  $('voiceStatus').textContent = ''; $('hintBubble').hidden = true;
  S.hintLevel = 0; $('hintBtn').disabled = false; $('hintBtn').textContent = 'តម្រុយ';
  S.hints = {}; fetchHint(q, 1); // ready (text + first sentence of audio) before the child taps the hint
  const box = $('options'); box.innerHTML = '';
  const big = q.opts.every((o) => o.text.length <= 3 && !o.text.includes('/')); // <, >, =, small numbers
  box.classList.toggle('compact', q.opts.every((o) => o.text.length <= 7));      // two columns even on phones
  q.opts.forEach((o, k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'opt' + (big ? ' big' : '');
    b.innerHTML = `<span class="key" aria-hidden="true">${KEYS[k]}</span><span>${fmtFracs(esc(o.text))}</span>`;
    b.setAttribute('aria-label', `ចម្លើយ ${KEYS[k]}៖ ${o.text}`);
    b.addEventListener('click', () => answer(k));
    box.appendChild(b);
  });
  const card = $('questionCard'); card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  document.querySelector('.player-body').scrollTop = 0;
}

function showFeedback(kind, title, text, mood) {
  const fb = $('feedback');
  fb.className = 'feedback ' + kind;
  $('fbTitle').textContent = title;
  $('fbText').textContent = text || '';
  fb.hidden = false;
  setMood($('fbMascot'), mood);
  fb.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
}

async function answer(k) {
  if (!S || S.answered || S.submitting) return;
  const buttons = [...$('options').children];
  if (!buttons[k] || buttons[k].disabled) return; // an option already tried in practice
  const session = S, questionIndex = S.i, q = S.qs[questionIndex], attempt = ++S.attempt;
  S.submitting = true;
  buttons[k].classList.add('pending');

  let result;
  try {
    const res = await fetch(`/api/lessons/${encodeURIComponent(q.id)}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedAnswer: q.opts[k].index, studentId: STUDENT_ID }),
    });
    if (!res.ok) throw new Error(await parseApiError(res));
    result = await res.json();
    if (typeof result.correct !== 'boolean') throw new Error('Answer service returned an invalid response');
  } catch (error) {
    if (S !== session || S.i !== questionIndex) return;
    S.submitting = false;
    buttons[k].classList.remove('pending');
    showFeedback('err', 'មិនអាចពិនិត្យចម្លើយបានទេ', error.message, 'oops');
    return;
  }
  if (S !== session || S.i !== questionIndex) return;
  S.submitting = false;
  buttons[k].classList.remove('pending');
  const first = S.firstTry; S.firstTry = false;
  if (first) { S.results[questionIndex] = result.correct; if (result.correct) S.score++; }
  noteAnswer(q, result.correct, first);

  const practice = S.mode === 'practice';
  const finished = result.correct || !practice; // practice: a wrong answer can be tried again
  buttons[k].classList.add(result.correct ? 'correct' : 'wrong');
  buttons[k].disabled = true;
  if (finished) { S.answered = true; buttons.forEach((b, i) => { b.disabled = true; if (i !== k) b.classList.add('dim'); }); }
  $('liveScore').textContent = `ពិន្ទុ ${kh(S.score)}`;
  $('hintBubble').hidden = true;

  let explanation = result.explanation_km || result.explanation;
  if (result.correct) {
    confetti(first ? 24 : 10);
  } else {
    showFeedback('no', pick(GENTLE), 'KELA កំពុងគិតអំពីចម្លើយរបស់អ្នក…', 'think');
    $('voiceStatus').textContent = 'កំពុងរៀបចំការពន្យល់…';
    try {
      const res = await fetch(`/api/lessons/${encodeURIComponent(q.id)}/explanation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedAnswer: q.opts[k].index }),
      });
      if (!res.ok) throw new Error(await parseApiError(res));
      const explanationResult = await res.json();
      explanation = explanationResult.explanation;
      $('voiceStatus').textContent = '';
    } catch (error) {
      if (S === session && S.i === questionIndex) {
        $('voiceStatus').textContent = `មិនអាចពន្យល់បានទេ៖ ${error.message}`;
      }
    }
  }
  if (S !== session || S.i !== questionIndex || S.attempt !== attempt) return; // moved on, or tried another answer

  const text = explanation || result.feedback || '';
  if (result.correct) showFeedback('ok', first ? pick(PRAISE) : 'រកឃើញហើយ!', text, 'cheer');
  else showFeedback('no', practice ? 'មិនមែនមួយនេះទេ។ សាកជ្រើសចម្លើយផ្សេង!' : pick(GENTLE), text, practice ? 'happy' : 'oops');
  S.speechText = text;
  $('ttsBtn').innerHTML = ICON.speaker + 'ស្តាប់ការពន្យល់';
  const last = S.i === S.qs.length - 1;
  $('nextBtn').textContent = finished ? (last ? 'បញ្ចប់' : 'បន្ទាប់ →') : 'រំលង →';
  $('nextBtn').hidden = false;
}

// The session ends after the last question -> result screen.
function next() { if (S.i < S.qs.length - 1) { S.i++; showQuestion(); } else finish(); }

function finish() {
  stopAudio();
  if (S.context === 'lesson' && S.mode === 'practice') { practiceDone(); return; }
  const total = S.qs.length, pct = Math.round((S.score / total) * 100), pass = pct >= passMark(S.d);
  const before = new Set(unlockedBadges());
  const xpGain = S.score * 10, coinGain = S.score * 5;
  state.xp = Math.min(XP_MAX, state.xp + xpGain);
  state.coins += coinGain;
  if (S.section) {
    const m = (state.sec[S.d.id] ||= {});
    m[S.section.id] = Math.max(m[S.section.id] ?? 0, pct);
  }
  state.log.push({ t: Date.now(), course: S.d.id, section: S.mode === 'challenge' && S.section ? S.section.id : null, label: S.label, score: S.score, total, pct });
  if (state.log.length > 300) state.log.splice(0, state.log.length - 300);
  save(); renderPills();
  const fresh = badges().filter((b) => b.test() && !before.has(b.id));
  const res = { score: S.score, total, pct, pass, xpGain, coinGain, fresh, d: S.d, section: S.section, mode: S.mode,
    again: { pool: S.pool, want: S.want, section: S.section, mode: S.mode, label: S.label } };
  if (S.context === 'lesson') { L.result = res; gotoStage(5); }
  else { S = null; showResult(res); }
}

function showResult(res) {
  $('stageView').hidden = true; $('quizView').hidden = true; $('resultView').hidden = false;
  const stars = starsFor(res.pct, passMark(res.d)), lesson = !!L;
  $('rStars').innerHTML = [0, 1, 2].map(() => ART.star()).join('');
  $('rStars').setAttribute('aria-label', `ផ្កាយ ${kh(stars)} ក្នុងចំណោម ៣`);
  [...$('rStars').children].forEach((el, i) => { if (i < stars) setTimeout(() => el.classList.add('on'), 300 + i * 350); });
  $('rTitle').textContent = lesson ? (res.pass ? 'បញ្ចប់មេរៀន!' : 'ហាត់បន្តទៀត!') : (res.pass ? 'ហាត់បានល្អណាស់!' : 'ខិតខំបានល្អ!');
  $('rScore').textContent = res.score; $('rTotal').textContent = `/ ${res.total}`;
  $('rMsg').textContent = lesson
    ? `ត្រូវ ${res.pct}% · ${res.pass ? 'អ្នកបានជាប់' : `ត្រូវការ ${passMark(res.d)}% ដើម្បីជាប់`}`
    : `ត្រូវ ${res.pct}% នៅលើកដំបូង`;
  $('rReward').innerHTML = `ទទួលបាន +<b>${res.xpGain}</b> XP និង +<b>${res.coinGain}</b> កាក់`;
  $('rBadges').innerHTML = res.fresh.map((b) => medalEl(b, true, true).replace('</b>', '</b><small>មេដាយថ្មី!</small>')).join('');
  setMood($('rMascot'), res.pass ? 'cheer' : 'happy');
  if (res.pass) confetti(res.pct === 100 ? 120 : 70);

  const idx = lesson ? L.d.sections.indexOf(L.s) : -1;
  const nextSec = lesson && res.pass ? L.d.sections[idx + 1] : null;
  $('againBtn').textContent = lesson ? 'សាកល្បងម្តងទៀត' : 'លេងម្តងទៀត';
  $('homeBtn').textContent = nextSec ? 'មេរៀនបន្ទាប់ →' : lesson ? 'ត្រឡប់ទៅមេរៀន' : 'រួចរាល់';
  $('homeBtn').onclick = () => { if (nextSec) openLesson(L.d, nextSec); else closePlayer(); };
  $('againBtn').onclick = () => {
    if (L) { gotoStage(4); return; }
    const a = res.again;
    startSession(res.d, a.pool, a.want, a.section, { mode: a.mode, label: a.label });
  };
}

function closePlayer() {
  $('player').hidden = true; S = null; L = null; stopAudio();
  if (Voice.recording) Voice.recorder?.stop();
  document.body.style.overflow = '';
  renderPills();
  renderRoute();
}

// ---------- Gemini TTS / ASR ----------
async function parseApiError(res) {
  try {
    const result = await res.json();
    return result.error || `Voice request failed (HTTP ${res.status})`;
  } catch {
    return `Voice backend did not return JSON (HTTP ${res.status}). Open http://localhost:8000, not Live Server.`;
  }
}

const Voice = {
  current: null,
  token: 0,
  audio: new Map(), // sentence -> Promise<Blob>: a prefetched or replayed sentence plays without waiting
  // English sentences (no Khmer letters) go to the browser's own English voice: KELA's local voice only speaks Khmer.
  isEnglish(text) {
    return 'speechSynthesis' in window && !/[\u1780-\u17FF]/.test(text) && /[A-Za-z]{2,}/.test(text);
  },
  blob(text) {
    if (this.isEnglish(text)) return Promise.resolve(null); // null = browser voice, nothing to synthesise here
    let p = this.audio.get(text);
    if (!p) {
      p = fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
        .then(async (res) => { if (!res.ok) throw new Error(await parseApiError(res)); return res.blob(); });
      p.catch(() => this.audio.delete(text)); // a failure is retried next time, not cached
      if (this.audio.size >= 60) this.audio.delete(this.audio.keys().next().value);
      this.audio.set(text, p);
    }
    return p;
  },
  // Play one sentence: a Khmer audio blob, or (blob null) the browser's English voice. Resolves when it ends or is
  // stopped; Voice.current.pause() stops either kind.
  async play(blob, text) {
    if (!blob) {
      return new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US'; u.rate = 0.95;
        u.onend = () => resolve(); u.onerror = () => resolve();
        this.current = { pause: () => { speechSynthesis.cancel(); resolve(); } };
        speechSynthesis.speak(u);
      });
    }
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    this.current = audio;
    try {
      await new Promise((resolve, reject) => {
        audio.addEventListener('ended', resolve, { once: true });
        audio.addEventListener('pause', resolve, { once: true });
        audio.addEventListener('error', () => reject(new Error('Audio playback failed')), { once: true });
        audio.play().catch(reject);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  sentences(text) {
    return (String(text).match(/[^។!?.]+[។!?.]*\s*/gu) || [String(text)]).map((s) => s.trim()).filter(Boolean);
  },
  // Synthesise the first sentence ahead of time (e.g. a prefetched hint), so speak() starts at once.
  prefetch(text) {
    const first = this.sentences(text)[0];
    if (first) this.blob(first).catch(() => {});
  },
  // Speaks sentence by sentence: the first sentence plays as soon as it is synthesised while the next one is prepared,
  // so the child hears KELA after ~1 sentence of synthesis instead of the whole reply.
  // statusId = null: play without touching any status line (the hint text stays on screen while it is read aloud).
  async speak(text, statusId = 'voiceStatus') {
    const status = statusId ? $(statusId) : { textContent: '' };
    const token = ++this.token; // a newer speak() call stops this one
    this.current?.pause();
    const parts = this.sentences(text);
    status.textContent = '🔊 Generating speech…';
    let next = this.blob(parts[0]);
    try {
      for (let i = 0; i < parts.length && token === this.token; i++) {
        const blob = await next;
        next = i + 1 < parts.length ? this.blob(parts[i + 1]) : null; // the next sentence is prepared while this plays
        if (token !== this.token) break;
        status.textContent = '🔊 Playing audio';
        await this.play(blob, parts[i]);
      }
      next?.catch(() => {});
      if (token === this.token) status.textContent = '';
      return true;
    } catch (error) {
      if (token === this.token) status.textContent = `TTS error: ${error.message}`;
      return false;
    }
  },
  recording: false,
  async toggleRecord() {
    if (this.recording) {
      this.recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      $('voiceStatus').textContent = 'Microphone recording is not supported in this browser';
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      const session = S;
      const questionIndex = S.i;
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) chunks.push(event.data);
      });
      recorder.addEventListener('stop', async () => {
        stream.getTracks().forEach((track) => track.stop());
        this.recording = false;
        $('asrBtn').classList.remove('recording');
        if (S !== session || S.i !== questionIndex) return;
        $('voiceStatus').textContent = 'Processing spoken answer…';
        try {
          const form = new FormData();
          form.append('audio', new Blob(chunks, { type: recorder.mimeType }), 'answer');
          form.append('options', JSON.stringify(session.qs[questionIndex].opts.map((option) => option.text)));
          const res = await fetch('/api/transcribe', { method: 'POST', body: form });
          let result;
          try {
            result = await res.json();
          } catch {
            throw new Error(`Voice backend did not return JSON (HTTP ${res.status}). Open http://localhost:8000, not Live Server.`);
          }
          if (!res.ok) throw new Error(result.error || `Transcription failed (HTTP ${res.status})`);
          $('voiceStatus').textContent = result.optionIndex == null
            ? `Heard: “${result.transcript}” — please try again`
            : `Heard: “${result.transcript}”`;
          if (result.optionIndex != null && S === session && S.i === questionIndex) answer(result.optionIndex);
        } catch (error) {
          $('voiceStatus').textContent = `ASR error: ${error.message}`;
        }
      }, { once: true });
      this.recorder = recorder;
      this.recording = true;
      $('asrBtn').classList.add('recording');
      $('voiceStatus').textContent = '🎤 Listening… tap again to submit';
      recorder.start();
    } catch (error) {
      $('voiceStatus').textContent = micErrorText(error);
    }
  },
};

// A blocked microphone is a settings problem, not a crash: say where to fix it.
function micErrorText(error) {
  if (error?.name === 'NotAllowedError') {
    return /system/i.test(error.message)
      ? 'Microphone blocked by your computer: System Settings → Privacy & Security → Microphone → turn on your browser, then restart it.'
      : 'Microphone blocked for this site: click the icon left of the address bar → Microphone → Allow, then reload the page.';
  }
  if (error?.name === 'NotFoundError') return 'No microphone found. Plug one in and try again.';
  return `Microphone error: ${error?.message || error}`;
}


// Background hint request (not recorded as the child asking): the server caches it, and its first sentence is
// synthesised too, so tapping 💡 shows and speaks the hint without waiting for Gemma.
function fetchHint(q, level) {
  if (!S || S.hints[level]) return;
  const p = fetch('/api/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'hint', questionId: q.id, hintLevel: level, prefetch: true }) })
    .then(async (res) => { const out = await res.json(); if (!res.ok) throw new Error(out.error || 'Hint failed'); return out; });
  S.hints[level] = p;
  p.then((out) => Voice.prefetch(out.reply), () => { if (S?.hints?.[level] === p) delete S.hints[level]; });
}

// ---------- wiring ----------
$('nextBtn').addEventListener('click', next);
$('hintBtn').addEventListener('click', async () => {
  if (!S || S.answered) return;
  const q = S.qs[S.i];
  S.hintLevel = Math.min((S.hintLevel || 0) + 1, 3);
  if (S.hintLevel === 3) $('hintBtn').disabled = true;
  $('hintBtn').textContent = S.hintLevel < 3 ? 'តម្រុយបន្ថែម' : 'តម្រុយ';
  const bubble = $('hintBubble');
  bubble.hidden = false; bubble.textContent = 'KELA កំពុងគិត…';
  const session = S, level = S.hintLevel;
  try {
    const prefetched = S.hints[level];
    // The tap is what counts as asking for a hint (recorded for the teacher), even when the text was prefetched.
    const asked = fetch('/api/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'hint', questionId: q.id, hintLevel: level, studentId: STUDENT_ID }) })
      .then(async (res) => { const out = await res.json(); if (!res.ok) throw new Error(out.error || 'Hint failed'); return out; });
    const out = prefetched ? await prefetched.catch(() => asked) : await asked;
    asked.catch(() => {});
    if (S !== session || S.qs[S.i] !== q || S.answered) return; // the child moved on while the hint was coming
    if (level < 3) fetchHint(q, level + 1);
    bubble.textContent = out.reply;
    S.speechText = out.reply;
    $('ttsBtn').innerHTML = ICON.speaker + 'ស្តាប់តម្រុយម្តងទៀត';
    Voice.speak(out.reply, null); // read the hint aloud; the text stays on screen
  } catch (e) { if (S === session) bubble.textContent = e.message; }
});
$('closeBtn').addEventListener('click', closePlayer);
$('ttsBtn').addEventListener('click', () => S && Voice.speak(S.speechText || S.qs[S.i].tts_text || S.qs[S.i].prompt_km));
$('asrBtn').addEventListener('click', () => Voice.toggleRecord());
$('stagePrev').addEventListener('click', () => L && gotoStage(Math.max(0, L.stage - 1)));
$('stageNext').addEventListener('click', () => L && gotoStage(Math.min(STAGES.length - 1, L.stage + 1)));
$('deleteServerData').addEventListener('click', deleteServerData);

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-ask-kela],[data-stage],[data-diff],[data-reload],[data-av]');
  if (!t) return;
  if (t.matches('[data-ask-kela]')) { stopAudio(); openVoiceMode(); }
  else if (t.matches('[data-stage]')) { if (L) gotoStage(+t.dataset.stage); }
  else if (t.matches('[data-diff]')) { diffFilter = t.dataset.diff; renderPractice(); }
  else if (t.matches('[data-reload]')) { loaded = false; renderRoute(); Object.keys(cache).forEach((k) => delete cache[k]); loadAll().then(renderRoute); }
  else if (t.matches('[data-av]')) { colorChoice = t.dataset.av; document.querySelectorAll('[data-av]').forEach((b) => b.classList.toggle('sel', b === t)); }
});

$('avatarBtn').addEventListener('click', openProfile);
$('profileCancel').addEventListener('click', () => { $('profileDlg').hidden = true; });
$('profileParent').addEventListener('click', () => { $('profileDlg').hidden = true; });
$('profileDlg').addEventListener('click', (e) => { if (e.target === $('profileDlg')) $('profileDlg').hidden = true; });
$('profileForm').addEventListener('submit', (e) => {
  e.preventDefault();
  state.profile = { name: $('profileName').value.trim().slice(0, 24), color: colorChoice };
  save();
  $('profileDlg').hidden = true;
  renderPills(); renderRoute();
  toast('បានរក្សាទុក');
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !$('voiceMode').hidden) return; // voice mode handles its own Escape
  if (!$('profileDlg').hidden) $('profileDlg').hidden = true;
  else if (!$('player').hidden) closePlayer();
});
window.addEventListener('hashchange', onRoute);

paintMascots();
renderPills();
onRoute();
loadAll().then(() => { renderPills(); renderRoute(); });
