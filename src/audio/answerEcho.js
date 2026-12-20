/**
 * 答對後的「複誦」：先播答對音效，等音效播完，再把剛剛答對的內容唸一遍。
 *
 * 各場景的測驗只要決定「要複誦什麼」（echo），其餘（音效、等待時間、被新題目取代時放棄）
 * 都在這裡處理；測驗本身不需要知道怎麼排程，也不需要知道語音引擎怎麼運作。
 *
 * echo 的寫法（擇一）：
 *   { symbol, text? }  單一注音符號：優先播預錄音檔，沒有檔案才退回語音合成（九份淘金）
 *   { text, rate? }    一段文字：用 zh-TW 語音合成朗讀，text 可用「|」拆段（夜市、過年圍爐）
 *   省略／null          只播答對音效，不複誦
 */
import { soundEngine } from './soundEngine.js';

/** 答對音效（playCorrect）約 0.52 秒；多留一點空檔，語音才不會壓在音效上 */
export const ECHO_DELAY_MS = 620;

function speakEcho(echo) {
  if (echo.symbol) soundEngine.speakSymbol(echo.symbol, echo.text);
  else if (echo.text) soundEngine.speak(echo.text, echo.rate);
}

/**
 * 播放答對音效，並在稍後複誦答案。
 * 等待期間若有別的朗讀開始（例如玩家按了「下一題」、新題目已經唸出題目），複誦就取消。
 * @param {{symbol?: object, text?: string, rate?: number} | null} [echo]
 * @param {number} [delayMs]
 */
export function playCorrectWithEcho(echo, delayMs = ECHO_DELAY_MS) {
  soundEngine.playCorrect();
  if (!echo) return;
  const seq = soundEngine.voiceSeq;
  setTimeout(() => {
    if (soundEngine.voiceSeq !== seq) return;
    speakEcho(echo);
  }, delayMs);
}
