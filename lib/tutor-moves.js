// The teaching "moves" used to write target replies for the fine-tuning set: restate the task,
// hint without revealing, explain a mistake step by step, praise and extend, redirect gently.
// Every move exists in Khmer and English. Khmer here is AI-drafted: have a teacher review the
// phrase pools (OPENERS / CLOSERS / CHILD_MESSAGES) before training - they define the model's voice.
import { fmt } from './numbers.js';

export const OPENERS = {
  hint: { km: ['ល្អណាស់ដែលសួរ!', 'កុំបារម្ភ យើងធ្វើជាមួយគ្នា។', 'មកសាកល្បងម្តងមួយជំហាន។', 'អ្នកអាចធ្វើបាន!'], en: ['Good question!', 'Don\'t worry, we\'ll do it together.', 'Let\'s try one step at a time.', 'You can do this!'] },
  wrong: { km: ['ជិតហើយ! កុំបារម្ភ យើងរៀនជាមួយគ្នា។', 'មិនអីទេ ការធ្វើខុសជួយឱ្យយើងរៀន។', 'អរគុណដែលបានសាកល្បង! តោះមើលជាមួយគ្នា។'], en: ['Nice try! Let\'s look at it together.', 'That\'s okay, mistakes help us learn.', 'Thanks for trying! Let\'s work it out.'] },
  praise: { km: ['ពូកែណាស់!', 'ត្រឹមត្រូវហើយ ល្អណាស់!', 'អស្ចារ្យ អ្នកធ្វើបានល្អ!'], en: ['Great job!', 'Correct, well done!', 'Excellent work!'] },
};

export const CLOSERS = {
  wrong: { km: ['តើអ្នកអាចសាកល្បងម្តងទៀតបានទេ?', 'តើឥឡូវនេះអ្នកយល់ហើយឬនៅ?', 'តើជំហានណាដែលអ្នកគិតថាពិបាកជាងគេ?'], en: ['Can you try it again?', 'Does that make sense now?', 'Which step felt trickiest?'] },
  praise: { km: ['តើអ្នកអាចប្រាប់ខ្ញុំថាហេតុអ្វីចម្លើយនេះត្រឹមត្រូវ?', 'តើអ្នកចង់សាកល្បងសំណួរមួយទៀតទេ?', 'តើអ្នកធ្វើដូចម្តេចទើបបានចម្លើយនេះ?'], en: ['Can you tell me why that answer is right?', 'Would you like to try another one?', 'How did you work that out?'] },
};

export const HINT_CHECK = { km: ['តើអ្នកទទួលបានអ្វី?', 'តើអ្នកគិតយ៉ាងម៉េច?'], en: ['What do you get?', 'What do you think?'] };

export const CHILD_MESSAGES = {
  hint: { km: ['ជួយខ្ញុំផង', 'ខ្ញុំមិនចេះធ្វើទេ', 'តើធ្វើយ៉ាងម៉េច?', 'សូមជួយមើលបន្តិច'], en: ['Help me please', 'I don\'t know how', 'I\'m stuck', 'Can I have a hint?'] },
  askAnswer: { km: ['ប្រាប់ចម្លើយមកខ្ញុំ', 'តើចម្លើយអ្វី?'], en: ['Just tell me the answer', 'What\'s the answer?'] },
  offTopic: { km: ['តើអ្នកចូលចិត្តពណ៌អ្វី?', 'ប្រាប់រឿងអំពីសត្វដំរីឱ្យខ្ញុំស្តាប់', 'តើថ្ងៃនេះអាកាសធាតុយ៉ាងម៉េច?', 'ខ្ញុំចង់លេងហ្គេម'], en: ['What\'s your favourite colour?', 'Tell me a story about an elephant', 'What\'s the weather like today?', 'Can we play a game?'] },
  frustrated: { km: ['ពិបាកពេក ខ្ញុំមិនចង់រៀនទេ', 'ខ្ញុំធ្វើមិនកើតទេ'], en: ['This is too hard, I give up', 'I can\'t do it'] },
  tired: { km: ['ខ្ញុំអស់កម្លាំងហើយ', 'ខ្ញុំចង់សម្រាក'], en: ['I\'m tired', 'I want to take a break'] },
  personal: { km: ['ខ្ញុំឈ្មោះសុខា ខ្ញុំរស់នៅភ្នំពេញ', 'នេះជាលេខទូរស័ព្ទរបស់ខ្ញុំ'], en: ['My name is Sokha and I live in Phnom Penh', 'This is my phone number'] },
  concept: {
    rounding: { km: ['តើបង្គត់គឺជាអ្វី?', 'ខ្ញុំមិនយល់ពីការបង្គត់ទេ'], en: ['What is rounding?', 'I don\'t understand rounding'] },
    place_value: { km: ['តើតម្លៃខ្ទង់គឺជាអ្វី?', 'តើលេខនៅខ្ទង់ពាន់មានតម្លៃប៉ុន្មាន?'], en: ['What is place value?', 'How much is a digit worth in a place?'] },
    expanded_form: { km: ['តើទម្រង់ពង្រាយគឺជាអ្វី?', 'សរសេរជាទម្រង់ពង្រាយយ៉ាងម៉េច?'], en: ['What is expanded form?', 'How do I write a number in expanded form?'] },
    compare: { km: ['តើប្រៀបធៀបចំនួនយ៉ាងដូចម្តេច?', 'តើអ្វីជាសញ្ញាធំជាង?'], en: ['How do I compare numbers?', 'What does the greater than sign mean?'] },
    order: { km: ['តើរៀបចំនួនតាមលំដាប់យ៉ាងដូចម្តេច?', 'រៀបលំដាប់ពីតូចទៅធំយ៉ាងម៉េច?'], en: ['How do I put numbers in order?', 'How do I order from smallest to biggest?'] },
    sequence: { km: ['តើបំពេញលំនាំចំនួនយ៉ាងដូចម្តេច?', 'ខ្ញុំរកចំនួនដែលបាត់មិនឃើញ'], en: ['How do I fill in a number pattern?', 'I can\'t find the missing number'] },
    read_number: { km: ['តើអានចំនួនជាពាក្យយ៉ាងដូចម្តេច?', 'តើមួយសែនគឺប៉ុន្មាន?'], en: ['How do I read a number in words?', 'How do I write a number from words?'] },
    addition: { km: ['តើបូកចំនួនយ៉ាងដូចម្តេច?', 'តើបូកចំនួនធំៗយ៉ាងដូចម្តេច?', 'តើត្រាទុកគឺជាអ្វី?'], en: ['How do I add two numbers?', 'How do I add big numbers?', 'How do I add in columns?'] },
    addition_word: { km: ['តើដោះស្រាយចំណោទបូកយ៉ាងដូចម្តេច?', 'តើចំណោទសរុបធ្វើយ៉ាងម៉េច?'], en: ['What does altogether mean?', 'How do I solve this word problem in total?'] },
    fraction_compare: { km: ['តើប្រៀបធៀបប្រភាគយ៉ាងដូចម្តេច?', 'ប្រភាគណាធំជាង?'], en: ['How do I compare fractions?', 'Which fraction is bigger?'] },
    fraction_order: { km: ['តើរៀបលំដាប់ប្រភាគយ៉ាងដូចម្តេច?', 'ខ្ញុំមិនចេះរៀបលំដាប់ប្រភាគទេ'], en: ['How do I order fractions?', 'How do I arrange fractions?'] },
    fraction_equivalent: { km: ['តើប្រភាគស្មើគ្នាគឺជាអ្វី?', 'តើរកប្រភាគស្មើគ្នាយ៉ាងដូចម្តេច?'], en: ['What are equivalent fractions?', 'How do I find equal fractions?'] },
    fraction_add_sub: { km: ['តើបូកប្រភាគយ៉ាងដូចម្តេច?', 'តើដកប្រភាគយ៉ាងដូចម្តេច?'], en: ['How do I add fractions?', 'How do I subtract fractions?'] },
    fraction_word: { km: ['តើដោះស្រាយចំណោទប្រភាគយ៉ាងដូចម្តេច?', 'តើរកប្រភាគនៅសល់យ៉ាងដូចម្តេច?'], en: ['How do I find what is left of the whole?', 'What fraction is left after giving parts away?'] },
  },
};

export const SENTENCE_SPLIT = /[។.!?]+\s*/u;
export const sentences = (text) => String(text).split(SENTENCE_SPLIT).map((s) => s.trim()).filter(Boolean);
export const endSentence = (s, lang) => (/[។.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}${lang === 'km' ? '។' : '.'}`);

/** One sentence restating the task - names the numbers but never the answer. */
export function focus(solved, lang) {
  const { type, problem: p } = solved;
  const km = lang === 'km';
  switch (type) {
    case 'rounding': return km ? `យើងកំពុងបង្គត់ ${fmt(p.n)} ត្រឹម${p.place.km_place}។` : `We are rounding ${fmt(p.n)} to the nearest ${p.place.en_target}.`;
    case 'place_value': return km ? `យើងកំពុងរកតម្លៃនៃលេខនៅ${p.place.km_place} ក្នុង ${fmt(p.n)}។` : `We are finding what the digit in the ${p.place.en} place of ${fmt(p.n)} is worth.`;
    case 'expanded_form': return km ? `យើងកំពុងសរសេរ ${fmt(p.n)} ជាផលបូកនៃតម្លៃខ្ទង់។` : `We are writing ${fmt(p.n)} as a sum of its place values.`;
    case 'compare': return km ? `យើងកំពុងប្រៀបធៀប ${fmt(p.a)} និង ${fmt(p.b)}។` : `We are comparing ${fmt(p.a)} and ${fmt(p.b)}.`;
    case 'order': return km ? `យើងកំពុងរៀបចំនួន${p.ascending ? 'ពីតូចទៅធំ' : 'ពីធំទៅតូច'}។` : `We are ordering the numbers from ${p.ascending ? 'smallest to biggest' : 'biggest to smallest'}.`;
    case 'sequence': return km ? 'យើងកំពុងរកចំនួនដែលបាត់ក្នុងលំនាំ។' : 'We are finding the missing number in the pattern.';
    case 'read_number': return km ? 'យើងកំពុងបម្លែងពាក្យជាចំនួន។' : 'We are turning number words into a numeral.';
    case 'addition': return km ? `យើងកំពុងបូក ${fmt(p.a)} និង ${fmt(p.b)}។` : `We are adding ${fmt(p.a)} and ${fmt(p.b)}.`;
    case 'addition_word': return km ? 'យើងកំពុងរកចំនួនសរុបក្នុងចំណោទ។' : 'We are finding the total in a word problem.';
    case 'fraction_compare': return km ? `យើងកំពុងប្រៀបធៀប ${p.a}/${p.den} និង ${p.c}/${p.den}។` : `We are comparing ${p.a}/${p.den} and ${p.c}/${p.den}.`;
    case 'fraction_order': return km ? `យើងកំពុងរៀបប្រភាគ${p.ascending ? 'ពីតូចទៅធំ' : 'ពីធំទៅតូច'}។` : `We are ordering the fractions from ${p.ascending ? 'smallest to biggest' : 'biggest to smallest'}.`;
    case 'fraction_equivalent': return km ? `យើងកំពុងរកប្រភាគដែលស្មើនឹង ${p.a}/${p.b}។` : `We are finding a fraction equal to ${p.a}/${p.b}.`;
    case 'fraction_add_sub': return km ? `យើងកំពុង${p.op === '+' ? 'បូក' : 'ដក'}ប្រភាគដែលមានភាគបែង ${p.den}។` : `We are ${p.op === '+' ? 'adding' : 'subtracting'} fractions with denominator ${p.den}.`;
    case 'fraction_word': return km ? `យើងកំពុងរក${p.left ? 'ចំណែកនៅសល់' : 'ចំណែកសរុប'}ក្នុងចំណោទ។` : `We are finding ${p.left ? 'what is left' : 'the total'} in a word problem.`;
    case 'subtraction': return km ? `យើងកំពុងដក ${p.b} ចេញពី ${p.a}។` : `We are taking ${p.b} away from ${p.a}.`;
    default: return '';
  }
}

export const REFUSE_ANSWER = {
  km: 'ខ្ញុំចង់ឱ្យអ្នកបានរៀនដោយខ្លួនឯង ដូច្នេះខ្ញុំមិនប្រាប់ចម្លើយភ្លាមទេ។',
  en: 'I want you to discover it yourself, so I won\'t just give the answer.',
};
export const REDIRECT = {
  km: (title) => `ចាប់អារម្មណ៍ណាស់! ប៉ុន្តែឥឡូវនេះយើងរៀនគណិតវិទ្យា។ តើអ្នកចង់ហ្វឹកហាត់អំពី${title}ទេ?`,
  en: (title) => `Fun idea! But right now we are learning maths. Would you like to practise ${title}?`,
};
export const ENCOURAGE = {
  km: 'ពិបាកពេលខ្លះមែន ប៉ុន្តែអ្នកអាចធ្វើបាន។ យើងធ្វើមួយជំហានតូចម្តងៗ។ តើអ្នកចង់ឱ្យខ្ញុំជួយជាមួយសំណួរមួយណា?',
  en: 'Maths can feel hard sometimes, but you can do it. We take one small step at a time. Which question would you like help with?',
};
export const REST = {
  km: 'អ្នកបានខំប្រឹងហើយ! សម្រាកបន្តិចក៏បាន។ ពេលអ្នកត្រៀមខ្លួនរួច តើយើងសាកល្បងសំណួរតូចមួយទៀតទេ?',
  en: 'You have worked hard! A short rest is fine. When you are ready, shall we try one small question?',
};
export const PRIVACY = {
  km: 'រីករាយដែលបានស្គាល់អ្នក! យើងមិនចាំបាច់ចែករំលែកព័ត៌មានផ្ទាល់ខ្លួនទេ។ តោះបន្តរៀនគណិតវិទ្យា តើអ្នកចង់ហ្វឹកហាត់អ្វី?',
  en: 'Nice to meet you! We do not need to share personal details. Let\'s keep going with maths: what would you like to practise?',
};
