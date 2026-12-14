/**
 * 「過年圍爐」場景資料：14 位親戚、整句台詞（用語音播放）與關鍵字（玩家要寫出的注音／拼音）。
 *
 * 欄位說明
 * - sentence      ：親戚說的整句話（以語音朗讀；玩家可選擇是否顯示文字）
 * - keyword       ：玩家要寫出注音或拼音的關鍵字
 * - pinyin/zhuyin ：關鍵字的標準答案（用空白分隔每個字）
 * - model/height  ：3D 角色模型與身高（長輩較矮、小孩更矮）
 * - ring/slot     ：站位（inner = 內圈、outer = 外圈），座標由 layoutRelatives() 自動算出
 *
 * 想新增親戚：在 RELATIVES 加一筆即可，座標與場景會自動排列。
 */

const RAW_RELATIVES = [
  { id: 'rel_dabo', name: '大伯', sentence: '今年幾歲了？', keyword: '幾歲', pinyin: 'jǐ suì', zhuyin: 'ㄐㄧˇ ㄙㄨㄟˋ', model: 'male-a', height: 1.92, color: '#b45309' },
  { id: 'rel_sangu', name: '三姑', sentence: '去哪間學校讀書？', keyword: '學校', pinyin: 'xué xiào', zhuyin: 'ㄒㄩㄝˊ ㄒㄧㄠˋ', model: 'female-a', height: 1.76, color: '#be185d' },
  { id: 'rel_eryi', name: '二姨', sentence: '你主修讀什麼？', keyword: '主修', pinyin: 'zhǔ xiū', zhuyin: 'ㄓㄨˇ ㄒㄧㄡ', model: 'female-c', height: 1.74, color: '#7c3aed' },
  { id: 'rel_jiujiu', name: '舅舅', sentence: '談戀愛了嗎？', keyword: '戀愛', pinyin: 'liàn ài', zhuyin: 'ㄌㄧㄢˋ ㄞˋ', model: 'male-b', height: 1.86, color: '#0f766e' },
  { id: 'rel_waipo', name: '外婆', sentence: '薪水多少？', keyword: '薪水', pinyin: 'xīn shuǐ', zhuyin: 'ㄒㄧㄣ ㄕㄨㄟˇ', model: 'female-b', height: 1.52, color: '#9d174d' },
  { id: 'rel_tangge', name: '堂哥', sentence: '什麼時候結婚？', keyword: '結婚', pinyin: 'jié hūn', zhuyin: 'ㄐㄧㄝˊ ㄏㄨㄣ', model: 'male-c', height: 1.84, color: '#1d4ed8' },
  { id: 'rel_shushu', name: '叔叔', sentence: '打麻將三缺一，來一局？', keyword: '打麻將', pinyin: 'dǎ má jiàng', zhuyin: 'ㄉㄚˇ ㄇㄚˊ ㄐㄧㄤˋ', model: 'male-a', height: 1.8, color: '#15803d' },
  { id: 'rel_gupo', name: '姑婆', sentence: '新年快樂', keyword: '新年快樂', pinyin: 'xīn nián kuài lè', zhuyin: 'ㄒㄧㄣ ㄋㄧㄢˊ ㄎㄨㄞˋ ㄌㄜˋ', model: 'female-b', height: 1.48, color: '#b91c1c' },
  { id: 'rel_xiaozhinv', name: '小侄女', sentence: '恭喜發財', keyword: '恭喜發財', pinyin: 'gōng xǐ fā cái', zhuyin: 'ㄍㄨㄥ ㄒㄧˇ ㄈㄚ ㄘㄞˊ', model: 'female-a', height: 1.2, color: '#db2777' },
  { id: 'rel_biaoge', name: '表哥', sentence: '萬事如意', keyword: '萬事如意', pinyin: 'wàn shì rú yì', zhuyin: 'ㄨㄢˋ ㄕˋ ㄖㄨˊ ㄧˋ', model: 'male-b', height: 1.84, color: '#0369a1' },
  { id: 'rel_jiuma', name: '舅媽', sentence: '心想事成', keyword: '心想事成', pinyin: 'xīn xiǎng shì chéng', zhuyin: 'ㄒㄧㄣ ㄒㄧㄤˇ ㄕˋ ㄔㄥˊ', model: 'female-c', height: 1.72, color: '#c2410c' },
  { id: 'rel_biaojie', name: '表姐', sentence: '等一下看煙火嗎？', keyword: '煙火', pinyin: 'yān huǒ', zhuyin: 'ㄧㄢ ㄏㄨㄛˇ', model: 'female-a', height: 1.7, color: '#a21caf' },
  { id: 'rel_ama', name: '阿嬤', sentence: '來，幫阿嬤燒金紙。', keyword: '燒金紙', pinyin: 'shāo jīn zhǐ', zhuyin: 'ㄕㄠ ㄐㄧㄣ ㄓˇ', model: 'female-c', height: 1.5, color: '#92400e' },
  { id: 'rel_tangdi', name: '堂弟', sentence: '今晚搶頭香嗎？', keyword: '搶頭香', pinyin: 'qiǎng tóu xiāng', zhuyin: 'ㄑㄧㄤˇ ㄊㄡˊ ㄒㄧㄤ', model: 'male-c', height: 1.45, color: '#4d7c0f' },
];

/** 場景圓心（圍爐圓桌位置）與兩圈站位半徑 */
export const REUNION_CENTER = { x: 0, z: 0 };
const INNER_RADIUS = 4.4;
const OUTER_RADIUS = 7.4;

/**
 * 依序把親戚分到內圈／外圈（內外圈錯開，避免互相擋住；北方留給返回牌樓）。
 * 角度 a=0 為正南（鏡頭方向），朝順時針增加；x = r·sin(a)，z = r·cos(a)。
 */
function layoutRelatives(list) {
  const inner = list.filter((_, i) => i % 2 === 0);
  const outer = list.filter((_, i) => i % 2 === 1);
  const place = (arr, radius, offset) =>
    arr.map((item, i) => {
      const a = offset + (Math.PI * 2 * i) / arr.length;
      return { ...item, angle: a, radius, worldX: Math.sin(a) * radius, worldZ: Math.cos(a) * radius };
    });
  const placed = [...place(inner, INNER_RADIUS, 0), ...place(outer, OUTER_RADIUS, Math.PI / 7 + 0.25)];
  // 還原成原始順序（護照／進度顯示用）
  return list.map((r) => placed.find((p) => p.id === r.id));
}

export const RELATIVES = layoutRelatives(RAW_RELATIVES).map((r) => ({
  ...r,
  kind: 'relative', // 讓 main.js 判斷要開「圍爐答題」而不是攤位挑戰
  animType: 'relative',
  nameEn: 'Relative',
  actionVerb: `${r.name}開口說話了…`,
  audioText: r.sentence,
  iconEmoji: '🧧',
}));

export const REUNION_MODEL_URLS = {
  'male-a': '/models/character-male-a.glb',
  'male-b': '/models/character-male-b.glb',
  'male-c': '/models/character-male-c.glb',
  'female-a': '/models/character-female-a.glb',
  'female-b': '/models/character-female-b.glb',
  'female-c': '/models/character-female-c.glb',
};

/** 全部通關的額外獎勵積分 */
export const REUNION_ALL_CLEAR_BONUS = 300;

/** 答對後可以回給親戚的表情 */
export const REUNION_REACTIONS = [
  { emoji: '🙄', label: '翻白眼' },
  { emoji: '😛', label: '吐舌頭' },
  { emoji: '👍', label: '比讚' },
  { emoji: '👎', label: '比倒讚' },
  { emoji: '😠', label: '生氣' },
];
