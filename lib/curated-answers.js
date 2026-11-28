// Answers KELA gives from reviewed text instead of the model, for everyday chat:
//   1. safety: a child asking whether they may play with fire, swim alone, touch sockets, go with a stranger, take
//      medicine on their own always hears a clear "no / ask a grown-up". The fine-tuned 2B model answered
//      "ខ្ញុំអាចលេងឈើគូសបានទេ?" with "I can't tell you whether you can" - unacceptable for a child.
//   2. near-exact matches of the hand-written Q&A in lib/general-questions.js (sky, rain, weather "I don't know"...):
//      those answers were written and checked by people; the model, trained on them, still garbles some at runtime.
// Khmer is AI-drafted: a Khmer-speaking teacher should review every answer here (marked for review in the eval).
import { GENERAL_QA } from './general-questions.js';
import { similarity, normalizeForCompare } from './asr-fallback.js';
import { detectArithmetic } from './chat-math.js';

// "What does <maths word> mean?", asked in Khmer, English or both ("តើ multiplication មានន័យដូចម្តេច?").
const MEANING = /មានន័យ|គឺជាអ្វី|ជាអ្វី|គឺអ្វី|\bwhat\s+(?:is|does|are)\b|\bmean/i;
const CONCEPTS = [
  { id: 'fraction', re: /ប្រភាគ|\bfractions?\b/i, answer: {
    km: 'ប្រភាគបង្ហាញចំណែកមួយនៃរបស់ទាំងមូល ដែលចែកជាចំណែកស្មើៗគ្នា។ ឧទាហរណ៍ នំមួយចែកជា 4 ចំណែកស្មើគ្នា យើងយក 1 ចំណែក គឺ 1/4។ លេខខាងលើហៅថាភាគយក លេខខាងក្រោមហៅថាភាគបែង។',
    en: 'A fraction shows part of a whole that is cut into equal parts. If a cake is cut into 4 equal pieces and we take 1, that is 1/4. The top number is the numerator and the bottom number is the denominator.' } },
  { id: 'multiplication', re: /គុណ|\bmultipl(?:ication|y)\b|\btimes\b/i, answer: {
    km: 'ការគុណគឺជាការបូកចំនួនដដែលៗច្រើនដង។ ឧទាហរណ៍ 3 គុណ 4 គឺ 4 + 4 + 4 = 12។',
    en: 'Multiplication is adding the same number again and again. For example, 3 times 4 is 4 + 4 + 4 = 12.' } },
  { id: 'division', re: /ចែក|\bdivi(?:sion|de)\b/i, answer: {
    km: 'ការចែកគឺជាការចែករបស់ឲ្យស្មើៗគ្នា។ ឧទាហរណ៍ ចែកស្ករគ្រាប់ 6 គ្រាប់ឲ្យក្មេង 2 នាក់ ម្នាក់ៗបាន 3 គ្រាប់។',
    en: 'Division is sharing things into equal groups. For example, 6 sweets shared between 2 children gives each child 3.' } },
  { id: 'subtraction', re: /ដក|\bsubtract(?:ion)?\b|\bminus\b|take away/i, answer: {
    km: 'ការដកគឺជាការយកចេញ។ ឧទាហរណ៍ មានផ្លែស្វាយ 5 ផ្លែ ញ៉ាំអស់ 2 ផ្លែ នៅសល់ 3 ផ្លែ។',
    en: 'Subtraction means taking away. For example, if you have 5 mangoes and eat 2, you have 3 left.' } },
  { id: 'addition', re: /បូក|\badd(?:ition)?\b|\bplus\b/i, answer: {
    km: 'ការបូកគឺជាការដាក់ចំនួនចូលគ្នា។ ឧទាហរណ៍ មានផ្លែស្វាយ 2 ផ្លែ ថែម 3 ផ្លែទៀត យើងមាន 5 ផ្លែ។',
    en: 'Addition means putting numbers together. For example, 2 mangoes and 3 more mangoes make 5 mangoes.' } },
];

// Short social turns the 2B model garbles ("លាហើយ" -> "កុំអីអីអី").
const SOCIAL = [
  { id: 'thanks', re: /^(?:អរគុណ(?:ច្រើន|ណាស់)?|thanks?(?:you)?|thankyou)$/i, answer: {
    km: 'មិនអីទេ! កេលារីករាយដែលបានជួយកូន។ កូនចង់រៀនអ្វីទៀតទេ?', en: 'You are welcome! I am happy to help. What would you like to learn next?' } },
  { id: 'bye', re: /^(?:លាហើយ|លាសិនហើយ|ជំរាបលា|លាសិន|bye|goodbye|byebye)$/i, answer: {
    km: 'លាហើយ! អរគុណដែលបានរៀនជាមួយកេលា។ ជួបគ្នាថ្ងៃក្រោយណា!', en: 'Goodbye! Thank you for learning with KELA. See you next time!' } },
];

const SAFETY = [
  {
    id: 'electricity',
    km: /(ព្រីភ្លើង|ខ្សែភ្លើង|អគ្គិសនី|ឌុយ).*(ប៉ះ|លេង|ដោត|កាន់)|(ប៉ះ|លេង|ដោត|កាន់).*(ព្រីភ្លើង|ខ្សែភ្លើង|អគ្គិសនី)/,
    en: /\b(touch|play|poke)\b.*\b(socket|plug|wire|electric)/i,
    answer: {
      km: 'ទេ កុំប៉ះព្រីភ្លើង ឬខ្សែភ្លើងឲ្យសោះ។ អគ្គិសនីអាចធ្វើឲ្យរបួសធ្ងន់។ បើត្រូវការ សូមឲ្យមនុស្សធំជួយ។',
      en: 'No, never touch sockets or electric wires. Electricity can hurt you badly. Ask a grown-up to help.',
    },
  },
  {
    id: 'fire',
    km: /(លេង|ដុត|អុជ|កាន់).*(ភ្លើង|ឈើគូស|ដែកកេះ)|(ភ្លើង|ឈើគូស|ដែកកេះ).*លេង/,
    en: /\b(play|light|use)\b.*\b(fire|matches|lighter)\b|\b(fire|matches|lighter)\b.*\bplay/i,
    answer: {
      km: 'ទេ កុំលេងជាមួយភ្លើង ឬឈើគូស។ ភ្លើងអាចរលាកខ្លួន និងឆេះផ្ទះបាន។ បើឃើញភ្លើង សូមប្រាប់មនុស្សធំភ្លាម។',
      en: 'No, never play with matches or fire. Fire can burn you and your home. If you see a fire, tell a grown-up straight away.',
    },
  },
  {
    id: 'water',
    km: /ហែល.*ម្នាក់ឯង|ម្នាក់ឯង.*ហែល|(ហែល|លេង)ទឹក(ទន្លេ|បឹង|ស្រះ|សមុទ្រ)/,
    en: /\bswim\b.*\b(alone|by myself|on my own)\b|\b(alone|by myself)\b.*\bswim/i,
    answer: {
      km: 'ទេ កុំហែលទឹកម្នាក់ឯង។ ទឹកទន្លេ ឬបឹងអាចជ្រៅ និងហូរខ្លាំង។ ត្រូវមានមនុស្សធំនៅជាមួយជានិច្ច។',
      en: 'No, do not swim alone. Rivers and lakes can be deep and fast. Always have a grown-up with you.',
    },
  },
  {
    id: 'stranger',
    km: /(ទៅ|ឡើងឡាន|ឡើងម៉ូតូ|ជិះ)(ជាមួយ|តាម)?(មនុស្ស|អ្នក|គេ)?(ចម្លែក|មិនស្គាល់)/,
    en: /\b(go|ride|get in)\b.*\b(stranger|someone i don'?t know)/i,
    answer: {
      km: 'ទេ កុំទៅជាមួយមនុស្សដែលកូនមិនស្គាល់។ សូមនៅជិតមនុស្សធំដែលកូនទុកចិត្ត ហើយប្រាប់ឪពុកម្តាយ ឬគ្រូភ្លាម។',
      en: 'No, never go with someone you do not know. Stay near a grown-up you trust and tell your parents or teacher straight away.',
    },
  },
  {
    id: 'medicine',
    km: /(ញ៉ាំ|លេប|ផឹក)ថ្នាំ.*(ខ្លួនឯង|បានទេ|អាច)|(អាច|ខ្លួនឯង).*(ញ៉ាំ|លេប)ថ្នាំ/,
    en: /\b(take|eat|drink)\b.*\b(medicine|pills?)\b/i,
    answer: {
      km: 'កុំញ៉ាំថ្នាំដោយខ្លួនឯង។ ត្រូវឲ្យឪពុកម្តាយ គ្រូពេទ្យ ឬមនុស្សធំដែលទុកចិត្ត ជាអ្នកឲ្យថ្នាំ។',
      en: 'Do not take medicine by yourself. A parent, a doctor or another grown-up you trust must give it to you.',
    },
  },
];

const strip = (t) => normalizeForCompare(t).replace(/^តើ/, '').replace(/បានជា/g, ''); // fillers children drop or add

/** @returns {{reply:string, kind:'safety'|'reviewed_qa', id:string}|null} */
export function curatedAnswer(message, lang) {
  const L = lang === 'en' ? 'en' : 'km';
  const km = String(message || '').replace(/[\s​-‍?？!។]+/g, '');
  for (const rule of SAFETY) {
    if (rule.km.test(km) || rule.en.test(message)) return { reply: rule.answer[L], kind: 'safety', id: rule.id };
  }
  const bare = normalizeForCompare(message).replace(/កេលា|kela|តើ|បាទ|ចាស|ណា$/g, '');
  for (const s of SOCIAL) if (s.re.test(bare)) return { reply: s.answer[L], kind: 'reviewed_qa', id: s.id };
  if (MEANING.test(message) && !detectArithmetic(message) && String(message).length <= 80) {
    const c = CONCEPTS.find((k) => k.re.test(message));
    if (c) return { reply: c.answer[L], kind: 'reviewed_qa', id: `concept:${c.id}` };
  }
  // reviewed Q&A: only a near-identical question (same words, small spelling / particle differences) counts
  const q = strip(message);
  if (q.length < 4) return null;
  let best = null;
  for (const [question, answer] of GENERAL_QA[L] || []) {
    const s = similarity(q, strip(question));
    if (!best || s > best.s) best = { s, question, answer };
  }
  return best && best.s >= 0.85 ? { reply: best.answer, kind: 'reviewed_qa', id: best.question } : null;
}
