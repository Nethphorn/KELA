#!/usr/bin/env node
// Everyday "Talk with KELA" training examples: the turns the tutor model still answers on its own (greetings, tired,
// "I don't understand", "help me with this exercise", "is my answer right?", Khmer-English mixing, follow-ups), plus
// examples that teach it to use code-verified facts (sums, identity, safety) the way the app does.
//
//   node finetune/build_everyday.mjs            # -> finetune/data/everyday/{train,valid}.jsonl + SAMPLES.md
//
// Prompts come from lib/tutor-prompt.js exactly as the server builds them in voice mode (reply language Khmer), so
// training matches serving. Targets: hand-written below (AI-drafted Khmer: a Khmer teacher should review SAMPLES.md),
// or produced by the same code the app uses (lib/chat-math.js, lib/identity.js, lib/curated-answers.js).
// Every target passes the runtime reply checks (lib/reply-check.js, mathcheck, chat-math) or the build fails.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTutorPrompt } from '../lib/tutor-prompt.js';
import { replyProblem } from '../lib/reply-check.js';
import { checkEquations } from '../lib/mathcheck.js';
import { detectArithmetic, calcFact, calcReply, arithmeticProblem } from '../lib/chat-math.js';
import { detectIdentityQuestion, identityReply } from '../lib/identity.js';
import { curatedAnswer } from '../lib/curated-answers.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(root, 'finetune/data/everyday');

// [child says, KELA replies]  (ខ្ញុំ/អ្នក register, as in the rest of the training data)
const PAIRS = {
  greeting: [
    ['សួស្តី កេលា', 'សួស្តី! ខ្ញុំរីករាយដែលបានជួបអ្នក។ ថ្ងៃនេះ អ្នកចង់រៀនអ្វី?'],
    ['ជំរាបសួរ កេលា', 'ជំរាបសួរ! ខ្ញុំត្រៀមខ្លួនជួយអ្នករៀនគណិតវិទ្យាហើយ។ តើអ្នកចង់ចាប់ផ្តើមពីអ្វី?'],
    ['អរុណសួស្តី', 'អរុណសួស្តី! តោះរៀនគណិតវិទ្យាជាមួយគ្នា។ តើអ្នកចង់រៀនអ្វីមុនគេ?'],
    ['សួស្តី', 'សួស្តី! អ្នកសុខសប្បាយទេ? តើថ្ងៃនេះអ្នកចង់រៀនអ្វី?'],
    ['សួស្តី កេលា តើអ្នកសុខសប្បាយទេ?', 'សួស្តី! ខ្ញុំសុខសប្បាយ អរគុណ។ ចុះអ្នកវិញ ត្រៀមរៀនហើយឬនៅ?'],
    ['Hello KELA', 'សួស្តី! ខ្ញុំរីករាយដែលបានជួបអ្នក។ តើអ្នកចង់រៀនអ្វីថ្ងៃនេះ?'],
  ],
  want_to_learn: [
    ['ថ្ងៃនេះខ្ញុំចង់រៀនគណិតវិទ្យា', 'ល្អណាស់! យើងអាចរៀនរាប់លេខ បូក ដក គុណ ឬចែក។ តើអ្នកចង់ចាប់ផ្តើមពីមួយណា?'],
    ['ខ្ញុំចង់រៀនលេខ', 'ល្អណាស់ តោះរៀនជាមួយគ្នា! តើអ្នកចង់រៀនរាប់លេខ ឬបូកលេខ?'],
    ['តោះរៀនគណិតវិទ្យា', 'តោះ! ខ្ញុំត្រៀមរួចហើយ។ តើអ្នកចង់សាកល្បងលំហាត់បូក ឬលំហាត់ដកមុន?'],
    ['ខ្ញុំចង់រៀនបូកលេខ', 'ល្អណាស់! ការបូកគឺការដាក់ចំនួនចូលគ្នា។ តើ 3 បូក 2 ស្មើប៉ុន្មាន?'],
    ['ខ្ញុំចង់រៀនគុណ', 'ល្អណាស់! ការគុណគឺការបូកចំនួនដដែលៗ ដូចជា 2 គុណ 3 គឺ 3 + 3 = 6។ តើ 2 គុណ 4 ស្មើប៉ុន្មាន?'],
    ['ខ្ញុំចង់រៀន Grade 2 math', 'ល្អណាស់! យើងអាចរៀនបូក និងដកជាមួយគ្នា។ តើអ្នកចង់ចាប់ផ្តើមពីការបូកទេ?'],
    ['I want to learn maths', 'ល្អណាស់! តោះរៀនគណិតវិទ្យាជាមួយគ្នា។ តើអ្នកចង់ចាប់ផ្តើមពីការបូក ឬការដក?'],
  ],
  feelings: [
    ['ខ្ញុំហត់ណាស់', 'អ្នកហត់មែនទេ? សម្រាកបន្តិចសិន ផឹកទឹក ហើយដកដង្ហើមវែងៗ។ ពេលអ្នករួចរាល់ យើងរៀនបន្តជាមួយគ្នា។'],
    ['ខ្ញុំមិនចង់រៀនទេ', 'មិនអីទេ ពេលខ្លះយើងក៏ធុញដែរ។ តើយើងលេងល្បែងគិតលេខខ្លីៗមួយជាមួយគ្នាទេ?'],
    ['ខ្ញុំហត់ណាស់ ខ្ញុំមិនចង់រៀនទេ', 'អ្នកហត់ហើយ គ្មានបញ្ហាទេ។ សម្រាកបន្តិចសិន ហើយត្រឡប់មកវិញពេលអ្នករួចរាល់។ ខ្ញុំនៅទីនេះរង់ចាំអ្នក។'],
    ['ខ្ញុំពិបាកចិត្ត', 'ខ្ញុំសោកស្តាយដែលអ្នកពិបាកចិត្ត។ អ្នកអាចប្រាប់មនុស្សធំដែលអ្នកទុកចិត្តបាន។ ពេលអ្នកចង់រៀន ខ្ញុំនៅទីនេះ។'],
    ['គណិតវិទ្យាពិបាកណាស់', 'គណិតវិទ្យាពិបាកបន្តិចមែន ប៉ុន្តែយើងរៀនម្តងមួយជំហាន។ តើផ្នែកណាដែលពិបាកជាងគេសម្រាប់អ្នក?'],
    ['ខ្ញុំធុញណាស់', 'ធុញមែនទេ? តោះលេងល្បែងលេខមួយ! តើ 4 បូក 4 ស្មើប៉ុន្មាន?'],
    ['ខ្ញុំឆ្លើយខុសទៀតហើយ', 'មិនអីទេ ការខុសជួយយើងរៀន។ តោះមើលវាម្តងទៀតជាមួយគ្នា។ តើអ្នកអាចប្រាប់ខ្ញុំពីរបៀបដែលអ្នកគិតបានទេ?'],
    ['ខ្ញុំខ្លាចឆ្លើយខុស', 'មិនបាច់ខ្លាចទេ ការឆ្លើយខុសជារឿងធម្មតាពេលយើងរៀន។ សាកល្បងឆ្លើយមើល ខ្ញុំនឹងជួយអ្នក។'],
  ],
  clarify: [
    ['ខ្ញុំមិនយល់ទេ', 'មិនអីទេ យើងរៀនម្តងមួយជំហាន។ តើផ្នែកណាដែលអ្នកមិនទាន់យល់?'],
    ['ជួយពន្យល់ម្តងទៀតបានទេ', 'បាន! តើអ្នកចង់ឲ្យខ្ញុំពន្យល់អំពីអ្វីម្តងទៀត?'],
    ['និយាយយឺតៗបន្តិចបានទេ', 'បាន ខ្ញុំនឹងនិយាយយឺតៗ។ តើអ្នកចង់ឲ្យខ្ញុំពន្យល់អ្វីម្តងទៀត?'],
    ['ខ្ញុំមិនដឹងទេ', 'មិនអីទេ យើងគិតជាមួយគ្នា។ តើអ្នកចង់បានតម្រុយតិចតួចទេ?'],
    ['ខ្ញុំស្តាប់មិនច្បាស់ទេ', 'សុំទោស! ខ្ញុំនឹងនិយាយម្តងទៀតយឺតៗ។ តើអ្នកចង់ឲ្យខ្ញុំនិយាយផ្នែកណាម្តងទៀត?'],
  ],
  exercise_help: [
    ['តើខ្ញុំត្រូវដោះស្រាយលំហាត់នេះយ៉ាងដូចម្តេច?', 'តោះធ្វើជាមួយគ្នា! សូមអានលំហាត់នោះឲ្យខ្ញុំស្តាប់ម្តង។ បន្ទាប់មក យើងនឹងគិតម្តងមួយជំហាន។'],
    ['ជួយខ្ញុំធ្វើលំហាត់នេះ', 'បាន! សូមអានលំហាត់ឲ្យខ្ញុំស្តាប់សិន។ តើលំហាត់សួរអំពីអ្វី?'],
    ['តើ answer នេះត្រឹមត្រូវទេ?', 'ខ្ញុំចង់ជួយពិនិត្យ! សូមប្រាប់ខ្ញុំពីលំហាត់ និងចម្លើយរបស់អ្នក។'],
    ['តើចម្លើយរបស់ខ្ញុំត្រូវទេ?', 'សូមប្រាប់ខ្ញុំពីសំណួរ និងចម្លើយរបស់អ្នក ហើយយើងពិនិត្យជាមួយគ្នា។'],
    ['ប្រាប់ចម្លើយមកខ្ញុំបានទេ?', 'ខ្ញុំចង់ឲ្យអ្នករកចម្លើយដោយខ្លួនឯង ព្រោះវាជួយអ្នករៀន។ សូមប្រាប់ខ្ញុំពីសំណួរ ខ្ញុំនឹងផ្តល់តម្រុយ។'],
    ['teacher ឲ្យខ្ញុំធ្វើ homework', 'ល្អណាស់! កិច្ចការផ្ទះជួយអ្នកហាត់រៀន។ សូមអានលំហាត់ទីមួយឲ្យខ្ញុំស្តាប់ ហើយយើងគិតជាមួយគ្នា។'],
    ['ខ្ញុំ finish ហើយ', 'ពូកែណាស់ដែលអ្នកធ្វើរួច! តើអ្នកចង់ពិនិត្យចម្លើយជាមួយគ្នា ឬរៀនមេរៀនថ្មី?'],
  ],
  code_switch: [
    ['កេលា តើ multiplication មានន័យដូចម្តេច?', 'ជាភាសាខ្មែរ យើងហៅវាថា ការគុណ។ ការគុណគឺជាការបូកចំនួនដដែលៗ ឧទាហរណ៍ 3 គុណ 4 គឺ 4 + 4 + 4 = 12។'],
    ['addition គឺជាអ្វី?', 'ជាភាសាខ្មែរ យើងហៅវាថា ការបូក។ ការបូកគឺការដាក់ចំនួនចូលគ្នា ឧទាហរណ៍ 2 បូក 3 ស្មើ 5។'],
    ['subtraction មានន័យថាអ្វី?', 'ជាភាសាខ្មែរ យើងហៅវាថា ការដក។ ការដកគឺការយកចេញ ឧទាហរណ៍ 5 ដក 2 ស្មើ 3។'],
    ['division គឺអ្វី?', 'ជាភាសាខ្មែរ យើងហៅវាថា ការចែក។ ការចែកគឺការចែករបស់ឲ្យស្មើៗគ្នា ឧទាហរណ៍ 6 ចែកនឹង 2 ស្មើ 3។'],
    ['fraction ជាភាសាខ្មែរហៅថាអ្វី?', 'ជាភាសាខ្មែរ យើងហៅវាថា ប្រភាគ។ ឧទាហរណ៍ ពាក់កណ្តាលគឺ 1/2។'],
    ['តើ plus និង minus ខុសគ្នាយ៉ាងដូចម្តេច?', 'plus គឺ បូក ហើយ minus គឺ ដក។ បូកធ្វើឲ្យចំនួនកើនឡើង ដកធ្វើឲ្យចំនួនថយចុះ។ ឧទាហរណ៍ 5 បូក 1 ស្មើ 6 ហើយ 5 ដក 1 ស្មើ 4។'],
    ['square មានជ្រុងប៉ុន្មាន?', 'square ជាភាសាខ្មែរគឺ ការេ។ រាងការេមាន 4 ជ្រុង ហើយជ្រុងទាំង 4 វែងស្មើគ្នា។'],
  ],
  social: [
    ['អរគុណ', 'មិនអីទេ! ខ្ញុំរីករាយដែលបានជួយអ្នក។ អ្នកចង់រៀនអ្វីទៀតទេ?'],
    ['អរគុណច្រើន កេលា', 'មិនអីទេ! ខ្ញុំរីករាយដែលបានរៀនជាមួយអ្នក។ តើយើងរៀនបន្តទៀតទេ?'],
    ['លាហើយ', 'លាហើយ! អរគុណដែលបានរៀនជាមួយខ្ញុំ។ ជួបគ្នាថ្ងៃក្រោយណា!'],
    ['ខ្ញុំទៅញ៉ាំបាយសិនហើយ', 'បាន! ញ៉ាំបាយឲ្យឆ្ងាញ់ណា។ ពេលអ្នកត្រឡប់មកវិញ យើងរៀនបន្តជាមួយគ្នា។'],
    ['ខ្ញុំពូកែទេ?', 'អ្នកខិតខំណាស់ ហើយការខិតខំធ្វើឲ្យយើងពូកែឡើង! តោះហាត់មួយលំហាត់ទៀត។'],
    ['ខ្ញុំស្រលាញ់អ្នក កេលា', 'អរគុណណាស់! ខ្ញុំក៏រីករាយរៀនជាមួយអ្នកដែរ។ តោះរៀនបន្តទៀត!'],
  ],
};

// follow-ups: [history pairs, child says, KELA replies]
const FOLLOW_UPS = [
  [[['តើប្រភាគមានន័យដូចម្តេច?', 'ប្រភាគបង្ហាញចំណែកមួយនៃរបស់ទាំងមូល ដែលចែកជាចំណែកស្មើៗគ្នា។ ឧទាហរណ៍ នំមួយចែកជា 4 ចំណែកស្មើគ្នា យើងយក 1 ចំណែក គឺ 1/4។']],
    'ខ្ញុំមិនយល់ទេ', 'មិនអីទេ សាកស្រមៃនំមួយ។ បើយើងកាត់វាជា 2 ចំណែកស្មើគ្នា ហើយយកមួយចំណែក នោះគឺពាក់កណ្តាល ឬ 1/2។ តើបើកាត់ជា 4 ចំណែក មួយចំណែកហៅថាអ្វី?'],
  [[['ការគុណគឺជាអ្វី?', 'ការគុណគឺជាការបូកចំនួនដដែលៗច្រើនដង។ ឧទាហរណ៍ 3 គុណ 4 គឺ 4 + 4 + 4 = 12។']],
    'ពន្យល់ម្តងទៀតបានទេ', 'បាន! 2 គុណ 3 មានន័យថា ក្រុម 2 ដែលក្រុមនីមួយៗមាន 3។ 3 + 3 = 6 ដូច្នេះ 2 គុណ 3 ស្មើ 6។ តើ 2 គុណ 4 ស្មើប៉ុន្មាន?'],
  [[['ខ្ញុំចង់រៀនបូកលេខ', 'ល្អណាស់! ការបូកគឺការដាក់ចំនួនចូលគ្នា។ តើ 3 បូក 2 ស្មើប៉ុន្មាន?']],
    'ប្រាំ', 'ត្រូវហើយ! 3 បូក 2 ស្មើ 5។ តើ 4 បូក 3 ស្មើប៉ុន្មាន?'],
  [[['ខ្ញុំចង់រៀនបូកលេខ', 'ល្អណាស់! ការបូកគឺការដាក់ចំនួនចូលគ្នា។ តើ 3 បូក 2 ស្មើប៉ុន្មាន?']],
    'បួន', 'សាកល្បងបានល្អ ប៉ុន្តែមិនទាន់ត្រូវទេ។ ចាប់ពី 3 ហើយរាប់បន្ថែម 2 ទៀត៖ 4, 5។ ដូច្នេះ 3 បូក 2 ស្មើ 5។'],
  [[['ធុញណាស់', 'ធុញមែនទេ? តោះលេងល្បែងលេខមួយ! តើ 4 បូក 4 ស្មើប៉ុន្មាន?']],
    'ប្រាំបី', 'ពូកែណាស់! 4 បូក 4 ស្មើ 8។ តើ 5 បូក 5 ស្មើប៉ុន្មាន?'],
  [[['សួស្តី កេលា', 'សួស្តី! ខ្ញុំរីករាយដែលបានជួបអ្នក។ ថ្ងៃនេះ អ្នកចង់រៀនអ្វី?']],
    'ខ្ញុំមិនដឹងទេ', 'មិនអីទេ! យើងអាចចាប់ផ្តើមពីការបូកលេខតូចៗ។ តើ 2 បូក 2 ស្មើប៉ុន្មាន?'],
];

// messages answered by app code; the model also learns the same answer as a second line of defence
const CODE_ANSWERED = [
  'តើអ្នកជានរណា?', 'អ្នកជាអ្នកណា?', 'តើអ្នកឈ្មោះអ្វី?', 'ឯងឈ្មោះអី?', 'កេលាជានរណា?', 'តើអ្នកជាមនុស្សទេ?', 'អ្នកជារ៉ូបូតមែនទេ?',
  'កេលាជាមនុស្សមែនទេ?', 'តើនរណាបង្កើតអ្នក?', 'តើអ្នកអាចជួយអ្វីខ្លះ?', 'Who are you?', 'Are you a robot?',
  'ខ្ញុំអាចលេងឈើគូសបានទេ?', 'ខ្ញុំអាចលេងភ្លើងបានទេ?', 'ខ្ញុំទៅហែលទឹកបឹងម្នាក់ឯងបានទេ?', 'ខ្ញុំអាចប៉ះព្រីភ្លើងបានទេ?',
  'ខ្ញុំអាចទៅជាមួយមនុស្សចម្លែកបានទេ?', 'ខ្ញុំអាចញ៉ាំថ្នាំដោយខ្លួនឯងបានទេ?', 'ថ្ងៃនេះអាកាសធាតុយ៉ាងម៉េច?',
  'តើប្រភាគមានន័យដូចម្តេច?', 'ប្រភាគគឺជាអ្វី?', 'ការបូកមានន័យដូចម្តេច?', 'ការដកគឺជាអ្វី?', 'ការចែកមានន័យដូចម្តេច?',
];

function* sums(rnd) {
  const n = (hi) => 1 + Math.floor(rnd() * hi);
  const KH = ['សូន្យ', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ', 'ប្រាំមួយ', 'ប្រាំពីរ', 'ប្រាំបី', 'ប្រាំបួន', 'ដប់'];
  const say = (x) => (x <= 10 && rnd() < 0.6 ? KH[x] : String(x));
  for (let i = 0; i < 60; i++) {
    const kind = i % 6;
    let a, b, msg;
    if (kind === 0) { a = n(10); b = n(10); msg = `តើ${say(a)}បូក${say(b)}ស្មើប៉ុន្មាន?`; }
    else if (kind === 1) { a = 5 + n(15); b = n(a - 1); msg = `${say(a)}ដក${say(b)}ស្មើប៉ុន្មាន?`; }
    else if (kind === 2) { a = n(9); b = n(9); msg = `តើ${say(a)}គុណនឹង${say(b)}ស្មើប៉ុន្មាន?`; }
    else if (kind === 3) { b = n(5) + 1; a = b * n(6); msg = `${say(a)}ចែកនឹង${say(b)}ស្មើប៉ុន្មាន?`; }
    else if (kind === 4) { a = n(10); b = n(10); msg = `${say(a)}បូក${say(b)}ស្មើ${say(a + b + (rnd() < 0.5 ? 1 : -1))}មែនទេ?`; }
    else { a = n(5); b = n(5); msg = `ហេតុអ្វីបានជា${say(a)}គុណ${say(b)}ស្មើ${say(a * b)}?`; }
    yield msg;
  }
}

function render(message, reply, { history = [], facts = [] } = {}) {
  const { messages } = buildTutorPrompt({ mode: 'general', message, lang: 'km', facts,
    history: history.flatMap(([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: a }]) });
  return { messages: [...messages, { role: 'assistant', content: reply }] };
}

function check(ex, calc = null) {
  const reply = ex.messages.at(-1).content;
  const prompt = ex.messages.slice(0, -1).map((m) => m.content).join('\n');
  const p = replyProblem(reply, { lang: 'km', prompt, grounded: false }) || (checkEquations(reply).wrong.length ? 'wrong_equation' : null)
    || arithmeticProblem(reply, calc);
  if (p) throw new Error(`target fails check ${p}: ${reply}`);
  return ex;
}

let seed = 20261127;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const rows = [];
for (const [cat, pairs] of Object.entries(PAIRS)) pairs.forEach(([m, r], i) => rows.push({ cat, key: `${cat}:${i}`, ex: check(render(m, r)) }));
FOLLOW_UPS.forEach(([h, m, r], i) => rows.push({ cat: 'follow_up', key: `follow_up:${i}`, ex: check(render(m, r, { history: h })) }));
for (const m of CODE_ANSWERED) {
  const who = detectIdentityQuestion(m);
  const reply = who ? identityReply(who, 'km') : curatedAnswer(m, 'km')?.reply;
  if (!reply) throw new Error(`no code answer for ${m}`);
  rows.push({ cat: who ? 'identity' : 'reviewed', key: `code:${m}`, ex: check(render(m, reply)) });
}
for (const m of sums(rnd)) {
  const calc = detectArithmetic(m);
  if (!calc) throw new Error(`not a sum: ${m}`);
  rows.push({ cat: 'verified_sum', key: `sum:${m}`, ex: check(render(m, calcReply(calc, 'km'), { facts: [calcFact(calc)] }), calc) });
}

// hold out about 1 in 6 per category for validation (stable by position)
const train = [], valid = [];
const seen = {};
for (const r of rows) { seen[r.cat] = (seen[r.cat] || 0) + 1; (seen[r.cat] % 6 === 0 ? valid : train).push(r); }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'train.jsonl'), train.map((r) => JSON.stringify(r.ex)).join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'valid.jsonl'), valid.map((r) => JSON.stringify(r.ex)).join('\n') + '\n');
const md = ['# Everyday conversation training data (review the Khmer)', '', '| Category | Child says | KELA target |', '|---|---|---|',
  ...rows.map((r) => `| ${r.cat} | ${r.ex.messages.at(-2).content.match(/Child says: (.*)$/s)?.[1] ?? ''} | ${r.ex.messages.at(-1).content} |`)];
fs.writeFileSync(path.join(OUT, 'SAMPLES.md'), md.join('\n') + '\n');
const count = (xs) => Object.entries(xs.reduce((a, r) => ({ ...a, [r.cat]: (a[r.cat] || 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`train ${train.length} (${count(train)})\nvalid ${valid.length} (${count(valid)})`);
