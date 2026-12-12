/**
 * 夜市攤位多題目：把簡短的題目資料展開成答題視窗要用的完整設定。
 *
 * 題目只需要寫：{ word, pinyin, zhuyin, at }
 *   word   詞語（例：'糯米腸'）
 *   pinyin 整個詞的拼音（空格分開，例：'nuò mǐ cháng'）
 *   zhuyin 整個詞的注音（空格分開，輕聲的點寫在前或後都可以）
 *   at     目標字是詞裡的第幾個字（從 0 開始）
 *   point／tip（選填）手寫的「考察點」與「教學說明」；沒寫就依注音自動產生
 *   audioText（選填）語音朗讀用的文字。語音引擎把整個詞唸錯聲調時使用：
 *               ① 用標點把字隔開，例：'切、不、切'（一次朗讀，標點打斷詞庫判斷，停頓短；
 *                  停頓還是太長就改用空格 '切 不 切'，不夠分開再改用逗號 '切，不，切'）
 *               ② 用「|」拆成多次朗讀，例：'切|不|切'（最保險，但每段之間停頓最長）
 *               ③ 換成同音字，例：'打蛋珠'（打彈珠的「彈」會被唸成 ㄊㄢˊ）
 *
 * 目標字的注音會自動拆成：聲母／介母（ㄧㄨㄩ）／韻母／聲調，
 * 沒有的部分就是空字串（例如「王」ㄨㄤˊ 沒有聲母、「米」ㄇㄧˇ 沒有另外的韻母）。
 */
import {
  ZHUYIN_INITIALS,
  ZHUYIN_MEDIALS,
  ZHUYIN_FINALS_WITHOUT_MEDIALS,
  TONE_MARKS,
} from './zhuyinData.js';
import { toPinyin } from './syllableData.js';

const INITIAL_SET = new Set(ZHUYIN_INITIALS.map((x) => x.zhuyin));
const MEDIAL_SET = new Set(ZHUYIN_MEDIALS.map((x) => x.zhuyin));
const EMPTY_RHYME_INITIALS = ['ㄓ', 'ㄔ', 'ㄕ', 'ㄖ', 'ㄗ', 'ㄘ', 'ㄙ'];
const TONE_BY_MARK = { 'ˊ': '2', 'ˇ': '3', 'ˋ': '4', '˙': '5' };

// 干擾選項的候補（目標符號的易混淆符號用完後，依序補滿）
const INITIAL_FILLERS = ['ㄇ', 'ㄌ', 'ㄏ', 'ㄉ', 'ㄅ', 'ㄍ'];
const FINAL_FILLERS = ['ㄚ', 'ㄛ', 'ㄜ', 'ㄞ', 'ㄟ', 'ㄠ', 'ㄡ', 'ㄢ', 'ㄣ', 'ㄤ', 'ㄥ'];
const SELECTABLE_FINALS = new Set(FINAL_FILLERS);

/** 輕聲的點統一寫在字的前面（和雙拼積木實驗桌一致）；其他聲調不變 */
export function normalizeZhuyinSyllable(syl) {
  if (syl.includes('˙')) return `˙${syl.replace('˙', '')}`;
  return syl;
}

/** 'ㄇㄧㄢˋ' → { initial:'ㄇ', medial:'ㄧ', final:'ㄢ', tone:'4' } */
export function parseZhuyinSyllable(syl) {
  let tone = '1';
  let body = '';
  for (const ch of syl) {
    if (TONE_BY_MARK[ch]) tone = TONE_BY_MARK[ch];
    else body += ch;
  }
  let initial = '';
  let medial = '';
  if (body && INITIAL_SET.has(body[0])) {
    initial = body[0];
    body = body.slice(1);
  }
  if (body && MEDIAL_SET.has(body[0])) {
    medial = body[0];
    body = body.slice(1);
  }
  return { initial, medial, final: body, tone };
}

const pickDistractors = (target, confusable, fillers, valid, count) => {
  const out = [];
  const add = (x) => {
    if (x && x !== target && valid(x) && !out.includes(x) && out.length < count) out.push(x);
  };
  (confusable || []).forEach(add);
  fillers.forEach(add);
  return out;
};

function buildInitialChoices(initial) {
  const info = ZHUYIN_INITIALS.find((x) => x.zhuyin === initial);
  const distractors = pickDistractors(initial, info && info.confusable, INITIAL_FILLERS, (x) => INITIAL_SET.has(x), initial ? 3 : 4);
  return initial ? [initial, ...distractors] : distractors;
}

function buildFinalChoices(fin) {
  const info = ZHUYIN_FINALS_WITHOUT_MEDIALS.find((x) => x.zhuyin === fin);
  const distractors = pickDistractors(fin, info && info.confusable, FINAL_FILLERS, (x) => SELECTABLE_FINALS.has(x), fin ? 3 : 4);
  return fin ? [fin, ...distractors] : distractors;
}

const pinyinOf = (list, zhuyin, key = 'pinyin') => (list.find((x) => x.zhuyin === zhuyin) || {})[key] || '';

/** 沒手寫說明時，依拆解結果自動產生「考察點」與「教學說明」 */
function autoNotes(char, zhuyin, pinyin, parts) {
  const { initial, medial, final: fin, tone } = parts;
  const iniPy = pinyinOf(ZHUYIN_INITIALS, initial);
  const medPy = pinyinOf(ZHUYIN_MEDIALS, medial, 'shortPinyin');
  const finPy = pinyinOf(ZHUYIN_FINALS_WITHOUT_MEDIALS, fin, 'shortPinyin');

  const structure = [
    initial ? '聲母' : '零聲母',
    medial ? '介母' : null,
    fin ? '韻母' : null,
  ]
    .filter(Boolean)
    .join('＋');
  const spelled = [iniPy, medPy, finPy].filter(Boolean).join(' + ');
  const point = !medial && !fin ? `${spelled}（空韻：只有聲母）` : `${spelled}（${structure}）`;

  const pieces = [
    initial ? `聲母 ${initial} (${iniPy})` : '沒有聲母',
    medial ? `介母 ${medial} (${medPy})` : null,
    fin ? `韻母 ${fin} (${finPy})` : medial ? '沒有另外的韻母' : '沒有韻母（空韻）',
  ].filter(Boolean);
  const toneObj = TONE_MARKS.find((t) => t.id === tone) || TONE_MARKS[0];

  const notes = [];
  if (!initial && medial) notes.push('沒有聲母時，漢語拼音要把 ㄧ 寫成 y、ㄨ 寫成 w、ㄩ 寫成 yu');
  if (['ㄐ', 'ㄑ', 'ㄒ'].includes(initial) && medial === 'ㄩ') notes.push('ㄐ ㄑ ㄒ 後面的 ü，拼音會省略兩點寫成 u');
  if (EMPTY_RHYME_INITIALS.includes(initial) && !medial && !fin) {
    notes.push(`${initial} 單獨就唸得出來（${toPinyin(initial, '', 1)}），所以介母和韻母都選「無」`);
  }
  if (['ㄓ', 'ㄔ', 'ㄕ', 'ㄖ'].includes(initial)) notes.push('這是翹舌音，別與平舌音 ㄗ ㄘ ㄙ 混淆');
  if (['ㄗ', 'ㄘ', 'ㄙ'].includes(initial)) notes.push('這是平舌音，別與翹舌音 ㄓ ㄔ ㄕ 混淆');
  if (['ㄢ', 'ㄣ'].includes(fin)) notes.push(`${fin} 是前鼻音，結尾是 n`);
  if (['ㄤ', 'ㄥ'].includes(fin)) notes.push(`${fin} 是後鼻音，結尾是 ng`);
  if (tone === '5') notes.push('輕聲又輕又短，注音的點寫在字的前面');

  const tip = `「${char}」唸 ${zhuyin}（${pinyin}），拆成：${pieces.join('、')}；${toneObj.label.slice(0, 2)}。${
    notes.length ? notes.slice(0, 2).join('；') + '。' : ''
  }`;
  return { point, tip };
}

/** 把一題展開成答題視窗用的完整設定（第一題的 base 用攤位原本的資料） */
function expand(stall, q, index, total, isBase) {
  const word = isBase ? stall.name : q.word;
  const pinyinList = (isBase ? stall.pinyin : q.pinyin).split(/\s+/);
  const zhuyinList = (isBase ? stall.zhuyin : q.zhuyin).split(/\s+/).map(normalizeZhuyinSyllable);
  const at = isBase ? Math.max(0, [...word].indexOf(stall.targetChar)) : q.at;
  const targetChar = [...word][at];

  // 攤位原本的題目以攤位自己寫的目標注音／拼音為準；新增題目取自詞語中的那個字
  const targetZhuyin = normalizeZhuyinSyllable(isBase ? stall.targetZhuyin : zhuyinList[at]);
  const targetPinyin = isBase ? stall.targetPinyin : pinyinList[at];
  const parts = parseZhuyinSyllable(targetZhuyin);
  const auto = autoNotes(targetChar, targetZhuyin, targetPinyin, parts);

  const { questions: _omit, ...baseFields } = stall;
  return {
    ...baseFields,
    // 攤名專用的朗讀字不套用到其他詞語；其他詞語可以在題目裡自己寫 audioText 指定朗讀方式
    ...(isBase ? {} : { audioText: q.audioText }),
    word,
    title: isBase ? undefined : q.title, // 選填：只改畫面上顯示的題目文字，不影響練習字與朗讀
    pinyin: pinyinList.join(' '),
    zhuyin: zhuyinList.join(' '),
    targetChar,
    targetPinyin,
    targetZhuyin,
    initial: parts.initial,
    medial: parts.medial,
    final: parts.final, // 這裡是「不含介母」的韻母；攤位原本的 final（含介母）只留在 baseStall 裡
    tone: parts.tone,
    initialChoices: buildInitialChoices(parts.initial),
    finalChoices: buildFinalChoices(parts.final),
    focusPoint: isBase ? stall.focusPoint : q.point || auto.point,
    focusTip: isBase ? stall.focusTip : q.tip || auto.tip,
    questionId: isBase ? `${stall.id}_base` : `${stall.id}_${index}`,
    questionIndex: index,
    questionTotal: total,
    baseStall: stall,
  };
}

/**
 * 取得某攤位的所有題目，依序排列。
 * 第一題一定是攤位本身（攤名）的原本題目，之後依 stall.questions 的順序。
 */
export function buildStallQuestionConfigs(stall) {
  const extras = Array.isArray(stall.questions) ? stall.questions : [];
  const total = 1 + extras.length;
  return [expand(stall, null, 0, total, true), ...extras.map((q, i) => expand(stall, q, i + 1, total, false))];
}
