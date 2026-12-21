/**
 * 房號：三組「注音聲母 + 英文字母」，例如  ㄅA-ㄇK-ㄕP
 * - 只用聲母與不易混淆的字母（排除 I、O），手機上用畫面按鍵就能輸入
 * - 輸入端很寬鬆：全形／半形、大小寫、有沒有連字號或空白都接受
 */
export const CODE_ZHUYIN = ['ㄅ', 'ㄆ', 'ㄇ', 'ㄈ', 'ㄉ', 'ㄊ', 'ㄋ', 'ㄌ', 'ㄍ', 'ㄎ', 'ㄏ', 'ㄐ', 'ㄑ', 'ㄒ', 'ㄓ', 'ㄔ', 'ㄕ', 'ㄖ', 'ㄗ', 'ㄘ', 'ㄙ'];
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('');
export const CODE_GROUPS = 3;

const ZHUYIN_SET = new Set(CODE_ZHUYIN);
const LETTER_SET = new Set(CODE_LETTERS);

/** 全形英文字母轉半形（Ａ→A） */
const toHalfWidth = (s) => s.replace(/[\uFF21-\uFF3A\uFF41-\uFF5A]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/**
 * 產生一組隨機房號。rand 可傳入自己的亂數函式（測試用），預設用 crypto。
 */
export function createRoomCode(rand = defaultRand) {
  const groups = [];
  for (let i = 0; i < CODE_GROUPS; i++) {
    groups.push(CODE_ZHUYIN[rand(CODE_ZHUYIN.length)] + CODE_LETTERS[rand(CODE_LETTERS.length)]);
  }
  return groups.join('-');
}

function defaultRand(n) {
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] % n;
  }
  return Math.floor(Math.random() * n);
}

/**
 * 把使用者輸入整理成標準房號；不合法回傳 null。
 * 「ㄅａ ㄇk-ㄕp」→ 「ㄅA-ㄇK-ㄕP」
 */
export function normalizeRoomCode(input) {
  const chars = [...toHalfWidth(String(input ?? '')).toUpperCase()].filter((c) => ZHUYIN_SET.has(c) || LETTER_SET.has(c));
  if (chars.length !== CODE_GROUPS * 2) return null;
  const groups = [];
  for (let i = 0; i < chars.length; i += 2) {
    if (!ZHUYIN_SET.has(chars[i]) || !LETTER_SET.has(chars[i + 1])) return null;
    groups.push(chars[i] + chars[i + 1]);
  }
  return groups.join('-');
}

/** 輸入到一半時的顯示用：把目前輸入的字元（最多 6 個）排成 ㄅA-ㄇK-ㄕP 的樣子，缺的以「·」補 */
export function formatPartialCode(chars) {
  const cells = Array.from({ length: CODE_GROUPS * 2 }, (_, i) => chars[i] || '·');
  const groups = [];
  for (let i = 0; i < cells.length; i += 2) groups.push(cells[i] + cells[i + 1]);
  return groups.join('-');
}

/** 分享連結：網址帶 ?room=房號（瀏覽器會自動做 URL 編碼） */
export function buildInviteUrl(code, base = globalThis.location?.href ?? 'https://example.com/') {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

/** 從目前網址讀出 ?room= 的房號（沒有或不合法回傳 null） */
export function readRoomFromUrl(href = globalThis.location?.href ?? '') {
  try {
    return normalizeRoomCode(new URL(href).searchParams.get('room'));
  } catch {
    return null;
  }
}
