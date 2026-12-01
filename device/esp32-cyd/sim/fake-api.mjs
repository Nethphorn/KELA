// Desktop preview backend: answers like the KELA device API, from the real curriculum and Khmer renderer,
// without a server. Called by sim_main.cpp:  node fake-api.mjs <command> [args...]  (binary or JSON on stdout)
import fs from 'node:fs';
import { loadCurriculum } from '../../../lib/curriculum.js';
import { deviceQuestion, asciiText } from '../../../lib/device.js';
import { renderKhmer, packImages } from '../../../lib/khmer-render.js';

const [cmd, ...args] = process.argv.slice(2);
const cur = loadCurriculum();
const out = (v) => process.stdout.write(typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v));

if (cmd === 'lessons') {
  out([...cur.lessons.values()].map((l) => ({
    id: l.id, km: l.title_km, title: asciiText(l.title_en), questions: l.questions.length,
    objectives: l.objectives.map(({ id, topics, title_km, title_en }) => ({ id, topics, title_km, title_en })),
    sections: l.sections.map(({ id, topics, title_km, title_en, note_page }) => ({
      id, topics, title_km, title_en, note_page,
      questions: l.questions.filter((q) => topics.includes(q.topic) && deviceQuestion(q)).length,
    })),
    notes: l.notes.map(({ page, title_km, text_en }) => ({ page, title_km, text_en })),
  })));
} else if (cmd === 'questions') {  // deterministic: first n (the server shuffles)
  const [lesson, n, sectionId = '-', topicsArg = '-', difficultyArg = '0', idsArg = '-', excludeArg = '-'] = args;
  const course = lesson === 'all' ? null : cur.lessons.get(lesson);
  const base = course ? course.questions : [...cur.questions.values()];
  const section = sectionId === '-' ? null : course?.sections.find((s) => s.id === sectionId);
  const topics = topicsArg === '-' ? [] : topicsArg.split(',');
  const ids = idsArg === '-' ? [] : idsArg.split(',');
  const exclude = excludeArg === '-' ? [] : excludeArg.split(',');
  const difficulty = Number(difficultyArg);
  const pool = base.filter((q) => (!section || section.topics.includes(q.topic))
    && (!topics.length || topics.includes(q.topic))
    && (!difficulty || (Number.isInteger(q.difficulty) ? q.difficulty : q.difficulty?.level ?? 1) === difficulty)
    && (!ids.length || ids.includes(q.id))
    && !exclude.includes(q.id));
  out(pool.map(deviceQuestion).filter(Boolean).slice(0, Number(n)));
} else if (cmd === 'answer') {
  const g = cur.grade(args[0], Number(args[1]));
  out({ correct: g.correct, say: g.correct ? 'ពូកែណាស់!' : 'សាកម្តងទៀត។', right: g.key?.answer });
} else if (cmd === 'hint') {
  out({ say: 'មើលខ្ទង់នីមួយៗ ចាប់ពីខាងឆ្វេង។ លេខ 4 នៅខ្ទង់ម៉ឺន ដូច្នេះវាមានតម្លៃ 40 000។' });
} else if (cmd === 'km') {
  const items = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  out(packImages(items.map((it) => renderKhmer({ text: it.text, width: it.w, size: it.size, weight: it.weight, align: it.align, maxLines: it.lines }))));
}
