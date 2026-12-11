import { ZHUYIN_INITIALS, ZHUYIN_FINALS } from '../data/zhuyinData.js';
import { RELATIVES, REUNION_ALL_CLEAR_BONUS } from '../data/reunionData.js';
import { soundEngine } from '../audio/soundEngine.js';
import { icon } from './icons.js';

const SAVE_KEY = 'zhuyin_reunion_save_v1';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------------- 拼音工具：數字聲調 → 聲調符號 ---------------- */
const TONE_VOWELS = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
};
const VOWELS = 'aeiouü';

/** 標調位置規則：a、e 優先；ou 標在 o；其餘標在最後一個母音（iu、ui 因此標在後面那個） */
function applyTone(syl, tone) {
  if (tone < 1 || tone > 4) return syl;
  let idx = syl.indexOf('a');
  if (idx < 0) idx = syl.indexOf('e');
  if (idx < 0 && syl.includes('ou')) idx = syl.indexOf('o');
  if (idx < 0) {
    for (let i = syl.length - 1; i >= 0; i--) {
      if (VOWELS.includes(syl[i])) {
        idx = i;
        break;
      }
    }
  }
  if (idx < 0) return syl;
  return syl.slice(0, idx) + TONE_VOWELS[syl[idx]][tone - 1] + syl.slice(idx + 1);
}

/** 把使用者輸入的拼音統一成「聲調符號」寫法：ji3 → jǐ；v / u: → ü；已經是符號寫法就維持 */
function toMarkedPinyin(raw) {
  const text = raw.toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
  return text.replace(/([a-zü]+)([0-5])/g, (_, syl, d) => applyTone(syl, Number(d)));
}

const stripSpaces = (s) => s.replace(/[\s\u3000]+/g, '');

/** 單一格內容是否「寫完這個字」：注音以二／三／四聲符號結尾，拼音以數字聲調結尾 */
const cellEnded = (mode, text) => (mode === 'zhuyin' ? /[ˊˇˋ]$/.test(text) : /[0-5]$/.test(text));

/** 格內顯示文字：拼音的數字聲調即時換成聲調符號 */
const cellDisplay = (mode, text) => (mode === 'pinyin' ? toMarkedPinyin(text) : text);

/** 單格是否等於標準答案 */
const cellMatches = (mode, text, expected) =>
  mode === 'zhuyin' ? stripSpaces(text.replace(/ˉ/g, '')) === expected : toMarkedPinyin(stripSpaces(text)) === expected;

const ZHUYIN_TONE_KEYS = [
  { k: 'ˊ', l: '二聲' },
  { k: 'ˇ', l: '三聲' },
  { k: 'ˋ', l: '四聲' },
  { k: '˙', l: '輕聲' },
];
const PINYIN_LETTERS = 'abcdefghijklmnopqrstuwxyz'.split('');

/**
 * 過年圍爐：親戚問話的答題視窗。
 * 與既有程式的耦合僅限：QuizUI 的彈窗（_openModalHtml / closeModal）、積分（awardScore / breakStreak）、
 * 3D 動作回呼（quizUI.callbacks.onTriggerStallAction）。進度存在自己的 localStorage key，
 * 不會動到夜市護照的 17 攤進度。
 */
export class ReunionUI {
  /**
   * @param {{ quizUI: import('./QuizUI.js').QuizUI, onProgressChange?: (cleared: Set<string>) => void }} opts
   */
  constructor({ quizUI, onProgressChange, onGotoRelative }) {
    this.quizUI = quizUI;
    this.onProgressChange = onProgressChange;
    this.onGotoRelative = onGotoRelative;
    this.cells = [];
    this.active = 0;
    this.mode = 'zhuyin'; // 'zhuyin' 寫注音 | 'pinyin' 寫拼音（跨題記住）
    this.showText = false;
    this.attempts = 0;
    this.solved = false;
    this.current = null;

    const saved = this._load();
    this.cleared = saved.cleared;
    this.bonusGiven = saved.bonusGiven;
    this.updateHUD();
  }

  /* ---------- 進度 ---------- */

  _load() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (raw) {
        const valid = new Set(RELATIVES.map((r) => r.id));
        return {
          cleared: new Set((raw.cleared || []).filter((id) => valid.has(id))),
          bonusGiven: Boolean(raw.bonusGiven),
        };
      }
    } catch {
      // 忽略讀取錯誤
    }
    return { cleared: new Set(), bonusGiven: false };
  }

  _save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ cleared: [...this.cleared], bonusGiven: this.bonusGiven }));
    } catch {
      // 忽略寫入錯誤
    }
    this.updateHUD();
    if (this.onProgressChange) this.onProgressChange(this.cleared);
  }

  updateHUD() {
    const el = document.getElementById('hud-reunion-count');
    if (el) el.textContent = `${this.cleared.size}/${RELATIVES.length}`;
  }

  /* ---------- 視窗 ---------- */

  open(cfg) {
    this.current = cfg;
    this.attempts = 0;
    this.solved = false;
    this.showText = false;
    this.cells = Array(cfg.zhuyin.split(' ').length).fill('');
    this.active = 0;

    const isCleared = this.cleared.has(cfg.id);
    const count = cfg.zhuyin.split(' ').length;

    const html = `
      <div class="quiz-card reunion-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>過年圍爐</span>
              <span class="tabular-count">${this.cleared.size}/${RELATIVES.length} 位已回話</span>
              ${isCleared ? `<span class="badge-cleared">${icon('check')} 已完成</span>` : ''}
            </div>
            <h2 id="modal-title">${esc(cfg.name)}說話了</h2>
            <p class="sub-focus">仔細聽，寫出關鍵字的注音或拼音（共 ${count} 個字）</p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="toolbar-row">
          <div class="segmented-tabs" role="tablist">
            <button class="seg-tab ${this.mode === 'zhuyin' ? 'active' : ''}" data-mode="zhuyin" role="tab">寫注音</button>
            <button class="seg-tab ${this.mode === 'pinyin' ? 'active' : ''}" data-mode="pinyin" role="tab">寫拼音</button>
          </div>
        </div>

        <div class="prompt-surface reunion-prompt">
          <div class="word-display">
            <div class="reunion-caption">關鍵字</div>
            <div class="word-chars"><span class="highlight-char">${esc(cfg.keyword)}</span></div>
            <div class="pinyin-row reunion-sentence hidden-hint" id="reunion-sentence">
              <span>${esc(cfg.name)}：「${this._sentenceHtml(cfg)}」</span>
            </div>
          </div>
          <div class="prompt-tools">
            <button class="secondary-pill" id="btn-reunion-speak">
              ${icon('volumeOn')}
              <span>再聽一次</span>
            </button>
            <button class="secondary-pill muted" id="btn-reunion-toggle-text">
              ${icon('eye')}
              <span>顯示文字</span>
            </button>
          </div>
        </div>

        <div class="assembly-section">
          <div class="assembly-slots reunion-slots" id="reunion-slots"></div>
        </div>

        <div class="reunion-input-row">
          <span class="reunion-input-label" id="reunion-input-label"></span>
          <input class="reunion-input" id="reunion-input" type="text" autocomplete="off" autocapitalize="off"
            spellcheck="false" inputmode="none" aria-label="輸入目前這一格的注音或拼音" />
        </div>

        <div class="reunion-keypad" id="reunion-keypad"></div>

        <div id="reunion-feedback" class="feedback-banner hidden" role="status"></div>

        <div class="quiz-footer">
          <button class="secondary-btn" id="btn-reunion-clear">重寫</button>
          <button class="primary-btn" id="btn-reunion-submit">確認答案</button>
        </div>
      </div>
    `;

    this.quizUI._openModalHtml(html);
    this._renderModeUi();
    this._bindEvents();
    soundEngine.speak(cfg.sentence, 0.85);
    const input = document.getElementById('reunion-input');
    if (input) input.focus({ preventScroll: true });
  }

  _sentenceHtml(cfg) {
    const s = esc(cfg.sentence);
    const k = esc(cfg.keyword);
    return s.includes(k) ? s.replace(k, `<strong>${k}</strong>`) : s;
  }

  /** 依目前模式重畫：輸入框提示、字格、虛擬鍵盤 */
  _renderModeUi() {
    this.cells = this.cells.map(() => '');
    this.active = 0;
    document.getElementById('reunion-input').placeholder =
      this.mode === 'zhuyin' ? '用下方鍵盤或輸入法打注音，例：ㄐㄧˇ' : '打拼音，聲調可用數字，例：ji3（ü 打 v）';
    document.getElementById('reunion-keypad').innerHTML = this._keypadHtml();
    this._renderSlots();
  }

  _keypadHtml() {
    const key = (v, label = v, cls = '') => `<button type="button" class="reunion-key ${cls}" data-key="${esc(v)}">${label}</button>`;
    const actions = `
      ${key('__space__', '空格', 'is-wide is-action')}
      ${key('__back__', '⌫ 刪除', 'is-wide is-action')}
    `;
    if (this.mode === 'zhuyin') {
      return `
        <div class="reunion-key-group">
          <div class="col-title">聲母</div>
          <div class="reunion-key-grid">${ZHUYIN_INITIALS.map((z) => key(z.zhuyin)).join('')}</div>
        </div>
        <div class="reunion-key-group">
          <div class="col-title">韻母</div>
          <div class="reunion-key-grid">${ZHUYIN_FINALS.map((z) => key(z.zhuyin)).join('')}</div>
        </div>
        <div class="reunion-key-group">
          <div class="col-title">聲調（一聲不用標，按「空格」換下一個字）</div>
          <div class="reunion-key-grid is-tones">
            ${ZHUYIN_TONE_KEYS.map((t) => key(t.k, `${t.k}<small>${t.l}</small>`, 'is-tone')).join('')}
            ${actions}
          </div>
        </div>`;
    }
    return `
      <div class="reunion-key-group">
        <div class="col-title">字母</div>
        <div class="reunion-key-grid is-letters">
          ${PINYIN_LETTERS.map((c) => key(c)).join('')}
          ${key('ü', 'ü', '')}
        </div>
      </div>
      <div class="reunion-key-group">
        <div class="col-title">聲調（按下去會自動換下一個字）</div>
        <div class="reunion-key-grid is-tones">
          ${[1, 2, 3, 4].map((n) => key(String(n), `${['ˉ', 'ˊ', 'ˇ', 'ˋ'][n - 1]}<small>${['一', '二', '三', '四'][n - 1]}聲 ${n}</small>`, 'is-tone')).join('')}
          ${actions}
        </div>
      </div>`;
  }

  /** 重畫字格：每個字一格，目前輸入的那一格會亮起；也可以點選任一格改寫 */
  _renderSlots(wrongIdx = new Set()) {
    const box = document.getElementById('reunion-slots');
    box.innerHTML = this.cells
      .map((text, i) => {
        const cls = [text ? 'filled' : '', i === this.active && !this.solved ? 'is-active' : '', wrongIdx.has(i) ? 'wrong-slot' : '']
          .filter(Boolean)
          .join(' ');
        return `<button type="button" class="slot-box ${cls}" data-idx="${i}" aria-label="第 ${i + 1} 字"><span class="slot-label">第 ${i + 1} 字</span><span class="slot-val">${text ? esc(cellDisplay(this.mode, text)) : '？'}</span></button>`;
      })
      .join('');
    const input = document.getElementById('reunion-input');
    document.getElementById('reunion-input-label').textContent = `第 ${this.active + 1} 格`;
    if (input.value !== this.cells[this.active]) input.value = this.cells[this.active];
  }

  _setActive(i, focus = true) {
    this.active = Math.max(0, Math.min(this.cells.length - 1, i));
    this._renderSlots();
    if (focus) document.getElementById('reunion-input').focus({ preventScroll: true });
  }

  /**
   * 把輸入內容寫進目前這一格：
   * - 寫完一個字（打了聲調）→ 自動跳下一格
   * - 內容含空白（貼上整串或按空白鍵）→ 依序分配到後面的格子
   */
  _applyTyped(value) {
    const parts = value.replace(/ˉ/g, '').split(/[\s\u3000]+/);
    let idx = this.active;
    parts.forEach((part, n) => {
      if (n > 0) idx = Math.min(this.cells.length - 1, idx + 1);
      if (part || n === 0) this.cells[idx] = part;
    });
    // 最後一段若已寫完一個字，換到下一格；若尾端是空白，也換格
    const last = parts[parts.length - 1];
    if (parts.length > 1 && last === '' && idx < this.cells.length - 1) idx += 1;
    else if (last && cellEnded(this.mode, last) && idx < this.cells.length - 1) idx += 1;
    this.active = idx;
    this._renderSlots();
  }

  _bindEvents() {
    const cfg = this.current;
    const input = document.getElementById('reunion-input');
    const fb = document.getElementById('reunion-feedback');

    document.getElementById('btn-close-modal').onclick = () => {
      soundEngine.playClick();
      this.quizUI.closeModal();
    };

    document.getElementById('btn-reunion-speak').onclick = () => soundEngine.speak(cfg.sentence, 0.85);

    document.getElementById('btn-reunion-toggle-text').onclick = (e) => {
      soundEngine.playClick();
      this.showText = !this.showText;
      document.getElementById('reunion-sentence').classList.toggle('hidden-hint', !this.showText);
      e.currentTarget.innerHTML = `${icon(this.showText ? 'eyeOff' : 'eye')}<span>${this.showText ? '隱藏' : '顯示'}文字</span>`;
    };

    document.querySelectorAll('.segmented-tabs .seg-tab[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        if (this.solved || btn.dataset.mode === this.mode) return;
        soundEngine.playClick();
        this.mode = btn.dataset.mode;
        document.querySelectorAll('.segmented-tabs .seg-tab[data-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.mode === this.mode);
        });
        fb.classList.add('hidden');
        this._renderModeUi();
      };
    });

    document.getElementById('reunion-slots').onclick = (e) => {
      const slot = e.target.closest('.slot-box');
      if (!slot || this.solved) return;
      soundEngine.playClick();
      this._setActive(Number(slot.dataset.idx));
    };

    document.getElementById('reunion-keypad').onclick = (e) => {
      const btn = e.target.closest('.reunion-key');
      if (!btn || this.solved) return;
      soundEngine.playClick();
      const k = btn.dataset.key;
      if (k === '__back__') {
        if (this.cells[this.active]) {
          this.cells[this.active] = this.cells[this.active].slice(0, -1);
        } else if (this.active > 0) {
          this.active -= 1; // 這格已空：退回上一格繼續刪
          this.cells[this.active] = this.cells[this.active].slice(0, -1);
        }
        this._renderSlots();
      } else if (k === '__space__') {
        this._setActive(this.active + 1, false);
      } else {
        this._applyTyped(this.cells[this.active] + k);
      }
    };

    input.addEventListener('input', () => this._applyTyped(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this.cells.every(Boolean)) this._submit();
        else this._setActive(this.cells.findIndex((c, i) => !c && i !== this.active) >= 0
          ? this.cells.findIndex((c, i) => !c && i !== this.active)
          : this.active);
      } else if (e.key === 'Backspace' && !input.value && this.active > 0) {
        e.preventDefault();
        this._setActive(this.active - 1);
      } else if (e.key === 'ArrowLeft' && input.selectionStart === 0 && this.active > 0) {
        e.preventDefault();
        this._setActive(this.active - 1);
      } else if (e.key === 'ArrowRight' && input.selectionStart === input.value.length && this.active < this.cells.length - 1) {
        e.preventDefault();
        this._setActive(this.active + 1);
      }
    });

    document.getElementById('btn-reunion-clear').onclick = () => {
      soundEngine.playClick();
      this.cells = this.cells.map(() => '');
      this.active = 0;
      fb.classList.add('hidden');
      this._renderSlots();
      input.focus({ preventScroll: true });
    };

    document.getElementById('btn-reunion-submit').onclick = () => this._submit();
  }

  /* ---------- 判分 ---------- */

  _submit() {
    if (this.solved) return;
    const cfg = this.current;
    const fb = document.getElementById('reunion-feedback');
    const expected = (this.mode === 'zhuyin' ? cfg.zhuyin : cfg.pinyin).split(' ');

    const empty = this.cells.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
    if (empty.length) {
      soundEngine.playWrong();
      fb.className = 'feedback-banner warn';
      fb.textContent = `第 ${empty.map((i) => i + 1).join('、')} 格還沒寫，點一下那一格就能開始寫。`;
      this._setActive(empty[0]);
      return;
    }

    const wrong = new Set();
    expected.forEach((exp, i) => {
      if (!cellMatches(this.mode, this.cells[i], exp)) wrong.add(i);
    });

    if (wrong.size === 0) this._onCorrect(cfg, fb);
    else this._onWrong(cfg, expected, wrong, fb);
  }

  _onWrong(cfg, expected, wrong, fb) {
    this.attempts += 1;
    soundEngine.playWrong();
    this.quizUI.breakStreak();
    this._renderSlots(wrong);

    const list = [...wrong].map((i) => i + 1).join('、');
    // 錯兩次以上給開頭提示
    const hint =
      this.attempts >= 2
        ? `<p>提示：${[...wrong].map((i) => `第 ${i + 1} 個字以「${esc(expected[i].replace(/^˙/, '')[0])}」開頭`).join('；')}。</p>`
        : '';
    fb.className = 'feedback-banner error';
    fb.innerHTML = `<strong>再試試看</strong><p>第 ${list} 格還不太對（別忘了聲調）。點該格就能改寫，也可以按「再聽一次」確認發音。</p>${hint}`;
  }

  _onCorrect(cfg, fb) {
    this.solved = true;
    soundEngine.playCorrect();

    const firstClear = !this.cleared.has(cfg.id);
    this.cleared.add(cfg.id);
    const streakAfter = this.quizUI.state.streak + 1;
    const gained = firstClear ? 100 + streakAfter * 10 : 25;
    this.quizUI.awardScore(gained);

    // 全部通關：只給一次額外獎勵
    let bonusNote = '';
    if (this.cleared.size === RELATIVES.length && !this.bonusGiven) {
      this.bonusGiven = true;
      this.quizUI.awardScore(REUNION_ALL_CLEAR_BONUS, false);
      bonusNote = `<p class="action-toast">全家人都回應到了！團圓大獎 +${REUNION_ALL_CLEAR_BONUS} 積分</p>`;
    }
    this._save();

    if (this.quizUI.callbacks.onTriggerStallAction) {
      this.quizUI.callbacks.onTriggerStallAction(cfg.id, `答對了！「${cfg.keyword}」`, true);
    }

    // 成功後：逐字讀音卡（點一下聽單字）＋兩種寫法對照
    const chars = [...cfg.keyword];
    const zh = cfg.zhuyin.split(' ');
    const py = cfg.pinyin.split(' ');
    const cards = chars
      .map(
        (ch, i) => `
        <button type="button" class="char-detail-card is-target" data-speak="${esc(ch)}">
          <span class="cd-zhuyin">${esc(zh[i] || '')}</span>
          <span class="cd-char">${esc(ch)}</span>
          <span class="cd-pinyin">${esc(py[i] || '')}</span>
          <span class="cd-audio">${icon('volumeOn')}</span>
        </button>`
      )
      .join('');

    fb.className = 'feedback-banner success';
    fb.innerHTML = `
      <strong>寫對了 · ${esc(cfg.keyword)}（${esc(cfg.zhuyin)} / ${esc(cfg.pinyin)}）</strong>
      <div class="char-cards-row reunion-cards">${cards}</div>
      ${bonusNote}
    `;
    fb.querySelectorAll('.char-detail-card').forEach((btn) => {
      btn.onclick = () => soundEngine.speak(btn.dataset.speak);
    });

    document.querySelectorAll('.reunion-key').forEach((k) => (k.disabled = true));
    document.getElementById('reunion-input').disabled = true;
    this._renderSlots();

    const submitBtn = document.getElementById('btn-reunion-submit');
    submitBtn.textContent = '繼續圍爐';
    submitBtn.onclick = () => {
      soundEngine.playClick();
      this.quizUI.closeModal();
    };
    document.getElementById('btn-reunion-clear').disabled = true;
  }

  /* ---------- 聊天紀錄：話家常 ---------- */
  openLog() {
    const html = `
      <div class="quiz-card wide-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>過年圍爐</span>
              <span class="tabular-count">${this.cleared.size}/${RELATIVES.length} 位已聊過</span>
            </div>
            <h2 id="modal-title">話家常 · 與親戚的聊天紀錄</h2>
            <p class="sub-focus">答對的親戚會留下他說的話與關鍵字；還沒聊過的可以直接前往</p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="passport-grid">
          ${RELATIVES.map((r) => {
            const done = this.cleared.has(r.id);
            return `
              <div class="passport-item ${done ? 'done' : ''}">
                <div class="pi-head">
                  <strong>${esc(r.name)}</strong>
                  <span class="pi-status ${done ? 'is-done' : ''}">${done ? icon('check') + ' 已聊過' : '還沒聊過'}</span>
                </div>
                ${
                  done
                    ? `<div class="pi-phonetic">${esc(r.zhuyin)}</div>
                       <div class="pi-pinyin">${esc(r.pinyin)}</div>
                       <div class="reunion-log-line">${esc(r.name)}：「${esc(r.sentence)}」<br>關鍵字：<strong>${esc(r.keyword)}</strong></div>`
                    : `<div class="reunion-log-line">${esc(r.name)}還在等你過去聊聊…</div>`
                }
                <div class="pi-actions">
                  ${done ? `<button class="secondary-pill mini-pill" data-speak="${esc(r.sentence)}">${icon('volumeOn')}<span>聽原話</span></button>` : ''}
                  <button class="primary-pill mini-pill" data-goto="${r.id}"><span>前往找他</span>${icon('arrowRight')}</button>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    `;
    this.quizUI._openModalHtml(html);

    document.getElementById('btn-close-modal').onclick = () => this.quizUI.closeModal();
    document.querySelectorAll('.secondary-pill[data-speak]').forEach((btn) => {
      btn.onclick = () => soundEngine.speak(btn.dataset.speak, 0.85);
    });
    document.querySelectorAll('.primary-pill[data-goto]').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playClick();
        const id = btn.dataset.goto;
        this.quizUI.closeModal();
        if (this.onGotoRelative) this.onGotoRelative(id);
      };
    });
  }
}
