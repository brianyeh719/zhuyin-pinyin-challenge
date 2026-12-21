import {
  ZHUYIN_INITIALS,
  ZHUYIN_FINALS,
  ZHUYIN_MEDIALS,
  ZHUYIN_FINALS_WITHOUT_MEDIALS,
  ALL_ZHUYIN_SYMBOLS,
  TONE_MARKS,
} from '../data/zhuyinData.js';
import { NIGHT_MARKET_STALLS, getStallQuestionConfigs } from '../data/stallsData.js';
import { lookupSyllable } from '../data/syllableData.js';
import { renderGoldNugget, renderGoldNuggetDefs } from './goldNuggets.js';
import { soundEngine } from '../audio/soundEngine.js';
import { playCorrectWithEcho } from '../audio/answerEcho.js';
import { bgmManager } from '../audio/bgmManager.js';
import { icon } from './icons.js';

/** 攤位「顯示／隱藏注音（拼音）」的偏好：所有攤位、所有題目共用 */
const HINT_PREF_KEY = 'zhuyin_stall_hint_v1';

const findSymbolById = (id) => ALL_ZHUYIN_SYMBOLS.find((s) => s.id === id) || null;

/**
 * 遊戲式互動答題與學習系統 UI 控制器
 * 遵循設計工程規範：克制色階、同心圓角、統一 SVG 圖示、零閃爍局部更新
 */
export class QuizUI {
  constructor(callbacks) {
    this.callbacks = callbacks || {};
    this._toneDeskTimers = [];
    this.modalRoot = document.getElementById('modal-root');

    this.state = this._loadProgress();
    // 線上比賽模式：不為 null 時，答對／答錯交給它處理（積分、連勝、通關進度都不寫入單機存檔）
    this.competition = null;

    this.currentStall = null;
    this.selectedInitial = null;
    this.selectedMedial = null;
    this.selectedFinal = null;
    this.showStallHint = this._loadHintPref();
    this._stallQuestionIdx = {}; // 每個攤位目前進行到第幾題（依序出題，本次遊玩期間記住）

    this.goldMode = 'zhuyin_to_pinyin';
    this.currentGoldItem = null;
    this.goldLocked = false;

    this.labInitial = 'ㄋ';
    this.labMedial = ''; // 介母：ㄧ ㄨ ㄩ（可與聲母、其他韻母結合）
    this.labFinal = 'ㄞ';
    this.labTone = '3';
  }

  _loadHintPref() {
    try {
      return localStorage.getItem(HINT_PREF_KEY) !== 'hidden';
    } catch {
      return true;
    }
  }

  _saveHintPref() {
    try {
      localStorage.setItem(HINT_PREF_KEY, this.showStallHint ? 'shown' : 'hidden');
    } catch {
      // 忽略寫入錯誤
    }
  }

  _loadProgress() {
    try {
      const raw = localStorage.getItem('zhuyin_nightmarket_save_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          clearedStalls: new Set(parsed.clearedStalls || []),
          unlockedGold: new Set(parsed.unlockedGold || []),
          score: parsed.score || 0,
          streak: parsed.streak || 0,
        };
      }
    } catch {
      // 忽略讀取錯誤
    }
    return {
      clearedStalls: new Set(),
      unlockedGold: new Set(),
      score: 0,
      streak: 0,
    };
  }

  _saveProgress() {
    try {
      localStorage.setItem(
        'zhuyin_nightmarket_save_v1',
        JSON.stringify({
          clearedStalls: [...this.state.clearedStalls],
          unlockedGold: [...this.state.unlockedGold],
          score: this.state.score,
          streak: this.state.streak,
        })
      );
    } catch {
      // 忽略寫入錯誤
    }
    this.updateHUD();
    if (this.callbacks.onProgressChange) {
      this.callbacks.onProgressChange(this.state);
    }
  }

  updateHUD() {
    const goldCountEl = document.getElementById('hud-gold-count');
    const stallCountEl = document.getElementById('hud-stall-count');
    const scoreEl = document.getElementById('hud-score');
    const streakEl = document.getElementById('hud-streak');

    if (goldCountEl) goldCountEl.textContent = `${this.state.unlockedGold.size}/37`;
    if (stallCountEl) stallCountEl.textContent = `${this.state.clearedStalls.size}/${NIGHT_MARKET_STALLS.length}`;
    if (scoreEl) scoreEl.textContent = this.state.score;
    if (streakEl) streakEl.textContent = this.state.streak;
  }

  /**
   * 線上比賽模式的接口（單機時 competition 是 null，下面三個方法都等於什麼都沒做）。
   * handler 需提供 onCorrect(zoneId) 與 onWrong()；onCorrect 回傳 { gain, practice?, locked?, combo? }。
   */
  setCompetition(handler) {
    this.competition = handler || null;
  }

  /** 答對：比賽模式回傳 handler 的結果（呼叫端就不要再改單機存檔）；單機回傳 null */
  recordCorrect(zoneId) {
    return this.competition ? this.competition.onCorrect(zoneId) || { gain: 0 } : null;
  }

  /** 答錯：比賽模式交給 handler 重置連對，並回傳 true（呼叫端略過單機的連勝歸零） */
  recordWrong() {
    if (!this.competition) return false;
    this.competition.onWrong?.();
    return true;
  }

  /** 比賽結果的一小段說明文字，插在答對回饋裡 */
  _raceNote(race) {
    if (!race) return '';
    if (race.practice) return '<p class="race-note is-practice">練習中，這題不計分</p>';
    if (race.locked) return '<p class="race-note is-practice">時間到，這題不計分</p>';
    const combo = race.combo > 1 ? `・連對 ${race.combo} 題` : '';
    return `<p class="race-note">比賽得分 <strong>+${race.gain}</strong>${combo}</p>`;
  }

  /**
   * 花費積分（角色商店等用途）。積分足夠才扣款並存檔，回傳是否成功。
   */
  spendScore(amount) {
    if (!Number.isFinite(amount) || amount < 0 || this.state.score < amount) return false;
    this.state.score -= amount;
    this._saveProgress();
    return true;
  }

  /**
   * 外部玩法（如過年圍爐）答對時加分：連勝 +1 並存檔。
   */
  awardScore(amount, countStreak = true) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.state.score += amount;
    if (countStreak) this.state.streak += 1;
    this._saveProgress();
  }

  /** 外部玩法答錯：連勝歸零（已經是 0 就不重複存檔） */
  breakStreak() {
    if (this.recordWrong()) return; // 比賽模式：只重置比賽連對
    if (this.state.streak === 0) return;
    this.state.streak = 0;
    this._saveProgress();
  }

  closeModal() {
    if (this._peekTimer) {
      clearTimeout(this._peekTimer);
      this._peekTimer = null;
    }
    this._toneDeskTimers.forEach(clearTimeout);
    this._toneDeskTimers = [];
    this.modalRoot.innerHTML = '';
    this.modalRoot.classList.add('hidden');
    bgmManager.leaveLevel(); // 離開關卡：回到區域 BGM
    if (this.callbacks.onModalToggle) this.callbacks.onModalToggle(false);
  }

  _openModalHtml(html) {
    const existingBackdrop = document.getElementById('modal-backdrop');
    if (existingBackdrop && !this.modalRoot.classList.contains('hidden')) {
      existingBackdrop.innerHTML = html;
      const card = existingBackdrop.querySelector('.quiz-card');
      if (card) card.style.animation = 'none';
      return;
    }

    this.modalRoot.innerHTML = `<div class="modal-backdrop" id="modal-backdrop">${html}</div>`;
    this.modalRoot.classList.remove('hidden');
    if (this.callbacks.onModalToggle) this.callbacks.onModalToggle(true);

    const backdrop = document.getElementById('modal-backdrop');
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        soundEngine.playClick();
        this.closeModal();
      }
    });
  }

  /* ============================================================
     1. 夜市攤位挑戰視窗
     ============================================================ */
  /**
   * 依序出題：每個攤位從第 1 題（攤名）開始，答對後才換下一題；最後一題答對後回到第 1 題。
   */
  _pickStallQuestion(baseStall) {
    const all = getStallQuestionConfigs(baseStall);
    const idx = (this._stallQuestionIdx[baseStall.id] || 0) % all.length;
    return all[idx];
  }

  openStallChallenge(baseStall) {
    const stallConfig = this._pickStallQuestion(baseStall);
    const word = stallConfig.word || stallConfig.name; // 這一題顯示的詞語（例如「甜度」）
    const hasMultiQuestions = stallConfig.questionTotal > 1;
    bgmManager.playLevel(stallConfig.id);
    this.currentStall = stallConfig;
    this.selectedInitial = null;
    this.selectedMedial = null;
    this.selectedFinal = null;

    const isCleared = this.state.clearedStalls.has(stallConfig.id);
    const toneObj = TONE_MARKS.find((t) => t.id === stallConfig.tone) || TONE_MARKS[0];
    const toneDisplay = toneObj.mark || 'ˉ';
    const isPinyinMode = stallConfig.quizMode === 'pinyin'; // true = 看注音、點選拼音；false = 看拼音、點選注音
    const hintVisible = this.showStallHint;

    const highlightedTitle = (stallConfig.title || word)
      .split('')
      .map((ch) =>
        ch === stallConfig.targetChar
          ? `<span class="highlight-char">${ch}</span>`
          : `<span>${ch}</span>`
      )
      .join('');

    const shuffledInitials = this._shuffle([...stallConfig.initialChoices]);
    const shuffledFinals = this._shuffle([...stallConfig.finalChoices]);
    // 積木：該欄的符號 + 最後一顆「無」（這個音節沒有這一部分時選它）
    const tilesHtml = (type, syms) =>
      [...syms, '']
        .map(
          (sym) =>
            `<button class="zhuyin-tile ${isPinyinMode ? 'is-pinyin' : ''} ${sym === '' ? 'is-none' : ''}" data-type="${type}" data-val="${sym}">${this._stallSymbolText(stallConfig, sym, type)}</button>`
        )
        .join('');

    const html = `
      <div class="quiz-card stall-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>夜市雙拼挑戰</span>
              <span class="badge-tag ${isPinyinMode ? 'is-pinyin' : ''}">${isPinyinMode ? '選拼音' : '選注音'}</span>
              ${isCleared ? `<span class="badge-cleared">${icon('check')} 已完成</span>` : ''}
              ${hasMultiQuestions ? `<span class="tabular-count">第 ${stallConfig.questionIndex + 1} / ${stallConfig.questionTotal} 題</span>` : ''}
            </div>
            <h2 id="modal-title">${stallConfig.name}</h2>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="toolbar-row">
          <div class="segmented-tabs" role="tablist">
            <button class="seg-tab active" data-tab="challenge" role="tab" aria-selected="true">雙拼挑戰</button>
            <button class="seg-tab" data-tab="breakdown" role="tab" aria-selected="false">全詞讀音卡</button>
          </div>
          <button class="ghost-btn" id="btn-trigger-stall-action" title="暫時縮小視窗觀看 3D 攤位動作">
            ${icon('play', 'ui-icon play-nudge')}
            <span>觀看動作 · ${stallConfig.actionName}</span>
          </button>
        </div>

        <div id="tab-challenge" class="tab-panel stall-panel active">
          <div class="prompt-surface">
            <div class="word-display">
              <div class="word-chars">${highlightedTitle}</div>
              <div class="pinyin-row ${hintVisible ? '' : 'hidden-hint'}" id="pinyin-hint-row">
                <span>${isPinyinMode ? stallConfig.zhuyin : stallConfig.pinyin}</span>
                <span class="dot-sep">·</span>
                <span>目標字「${stallConfig.targetChar}」<strong>${isPinyinMode ? stallConfig.targetZhuyin : stallConfig.targetPinyin}</strong></span>
              </div>
            </div>
            <div class="prompt-tools">
              <button class="secondary-pill" id="btn-speak-word">
                ${icon('volumeOn')}
                <span>聽國語讀音</span>
              </button>
              <button class="secondary-pill muted" id="btn-toggle-hint">
                ${icon(hintVisible ? 'eyeOff' : 'eye')}
                <span>${hintVisible ? '隱藏' : '顯示'}${isPinyinMode ? '注音' : '拼音'}</span>
              </button>
            </div>
          </div>

          <div class="assembly-section">
            <p class="section-caption">
              ${
                isPinyinMode
                  ? `看著注音，點選下方<strong>拼音</strong>積木，拼出「<strong>${stallConfig.targetChar}</strong>」的聲母、介母與韻母（沒有的選「無」）`
                  : `點選下方<strong>注音</strong>積木，組合「<strong>${stallConfig.targetChar}</strong>」的聲母、介母與韻母（沒有的選「無」）`
              }
            </p>
            <div class="assembly-slots is-four">
              <div class="slot-box" id="slot-initial">
                <span class="slot-label">聲母</span>
                <span class="slot-val" id="slot-initial-val">?</span>
              </div>
              <span class="plus-sign" aria-hidden="true">+</span>
              <div class="slot-box" id="slot-medial">
                <span class="slot-label">介母</span>
                <span class="slot-val" id="slot-medial-val">?</span>
              </div>
              <span class="plus-sign" aria-hidden="true">+</span>
              <div class="slot-box" id="slot-final">
                <span class="slot-label">韻母</span>
                <span class="slot-val" id="slot-final-val">?</span>
              </div>
              <span class="plus-sign" aria-hidden="true">+</span>
              <div class="slot-box tone-fixed">
                <span class="slot-label">${toneObj.label.slice(0, 2)}</span>
                <span class="slot-val">${toneDisplay}</span>
              </div>
            </div>
          </div>

          <div class="choices-grid-three">
            <div class="choice-column">
              <div class="col-title">聲母</div>
              <div class="tile-grid" id="initial-tiles">
                ${tilesHtml('initial', shuffledInitials)}
              </div>
            </div>
            <div class="choice-column">
              <div class="col-title">介母 <span class="col-hint">ㄧ ㄨ ㄩ</span></div>
              <div class="tile-grid" id="medial-tiles">
                ${tilesHtml('medial', ZHUYIN_MEDIALS.map((m) => m.zhuyin))}
              </div>
            </div>
            <div class="choice-column">
              <div class="col-title">韻母</div>
              <div class="tile-grid" id="final-tiles">
                ${tilesHtml('final', shuffledFinals)}
              </div>
            </div>
          </div>

          <div id="quiz-feedback" class="feedback-banner hidden" role="status"></div>

          <div class="quiz-footer">
            <button class="secondary-btn" id="btn-clear-slots">重選</button>
            <button class="primary-btn" id="btn-submit-stall">確認雙拼答案</button>
          </div>
        </div>

        <div id="tab-breakdown" class="tab-panel">
          <div class="breakdown-panel stall-breakdown">
            ${this._renderWordBreakdown(stallConfig)}
            <div class="tip-callout">
              <strong>教學考察點</strong>
              <p>${stallConfig.focusTip}</p>
            </div>
          </div>
        </div>
      </div>
    `;

    this._openModalHtml(html);
    soundEngine.speak(stallConfig.audioText || word);
    this._bindStallModalEvents(stallConfig);
  }

  /** 攤位積木上顯示的文字：注音模式顯示注音符號，拼音模式顯示拼音（答案判定仍用注音符號；空字串代表「無」） */
  _stallSymbolText(stall, sym, type) {
    if (sym === '') return '無';
    if (stall.quizMode !== 'pinyin') return sym;
    if (type === 'initial') return (ZHUYIN_INITIALS.find((x) => x.zhuyin === sym) || {}).pinyin || sym;
    return (ZHUYIN_FINALS.find((x) => x.zhuyin === sym) || {}).shortPinyin || sym;
  }

  _renderWordBreakdown(stall) {
    const word = stall.word || stall.name;
    const chars = word.split('');
    const pinyins = stall.pinyin.split(/\s+/);
    const zhuyins = stall.zhuyin.split(/\s+/);

    return `
      <div class="char-cards-row">
        ${chars
          .map(
            (ch, idx) => `
          <button class="char-detail-card ${ch === stall.targetChar ? 'is-target' : ''}" data-speak="${ch}">
            <span class="cd-zhuyin">${zhuyins[idx] || ''}</span>
            <span class="cd-char">${ch}</span>
            <span class="cd-pinyin">${pinyins[idx] || ''}</span>
            <span class="cd-audio">${icon('volumeOn')}</span>
          </button>
        `
          )
          .join('')}
      </div>
      <div class="full-read-row">
        <button class="secondary-pill" id="btn-speak-full-card">
          ${icon('volumeOn')}
          <span>完整朗讀「${word}」</span>
        </button>
      </div>
    `;
  }

  _bindStallModalEvents(stall) {
    document.getElementById('btn-close-modal').onclick = () => {
      soundEngine.playClick();
      this.closeModal();
    };

    document.getElementById('btn-speak-word').onclick = () => {
      soundEngine.speak(stall.audioText || stall.word || stall.name);
    };

    const fullCardBtn = document.getElementById('btn-speak-full-card');
    if (fullCardBtn) {
      fullCardBtn.onclick = () => soundEngine.speak(stall.audioText || stall.word || stall.name);
    }

    document.querySelectorAll('.char-detail-card').forEach((btn) => {
      btn.onclick = () => soundEngine.speak(btn.dataset.speak);
    });

    document.getElementById('btn-toggle-hint').onclick = (e) => {
      soundEngine.playClick();
      const isPinyinMode = stall.quizMode === 'pinyin';
      this.showStallHint = !this.showStallHint;
      this._saveHintPref();
      const visible = this.showStallHint;
      const hintRow = document.getElementById('pinyin-hint-row');
      hintRow.classList.toggle('hidden-hint', !visible);
      const btn = e.currentTarget;
      btn.innerHTML = `${icon(visible ? 'eyeOff' : 'eye')}<span>${visible ? '隱藏' : '顯示'}${isPinyinMode ? '注音' : '拼音'}</span>`;
    };

    document.getElementById('btn-trigger-stall-action').onclick = () => {
      soundEngine.playClick();
      soundEngine.playStallAction(stall.animType);
      if (this.callbacks.onTriggerStallAction) {
        this.callbacks.onTriggerStallAction(stall.id, stall.actionVerb, false);
      }

      const backdrop = document.getElementById('modal-backdrop');
      if (!backdrop) return;

      backdrop.classList.add('peeking');
      this.callbacks.onPeekToggle?.(true);
      let peekBanner = document.getElementById('peek-banner');
      if (!peekBanner) {
        peekBanner = document.createElement('button');
        peekBanner.id = 'peek-banner';
        peekBanner.className = 'peek-banner';
        peekBanner.innerHTML = `${icon('play', 'ui-icon play-nudge')} <span><strong>${stall.actionName}</strong> · ${stall.actionVerb}</span> <span class="peek-return">點擊返回題目</span>`;
        backdrop.appendChild(peekBanner);
      }

      const restoreModal = () => {
        if (this._peekTimer) {
          clearTimeout(this._peekTimer);
          this._peekTimer = null;
        }
        backdrop.classList.remove('peeking');
        // 視窗若已關閉（backdrop 已移除），由 onModalToggle 接手，不再改繪製模式
        if (backdrop.isConnected) this.callbacks.onPeekToggle?.(false);
        if (peekBanner && peekBanner.parentNode) {
          peekBanner.remove();
        }
      };

      peekBanner.onclick = (ev) => {
        ev.stopPropagation();
        soundEngine.playClick();
        restoreModal();
      };

      if (this._peekTimer) clearTimeout(this._peekTimer);
      this._peekTimer = setTimeout(restoreModal, 2400);
    };

    document.querySelectorAll('.segmented-tabs .seg-tab').forEach((tabBtn) => {
      tabBtn.onclick = () => {
        soundEngine.playClick();
        document.querySelectorAll('.segmented-tabs .seg-tab').forEach((b) => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
        tabBtn.classList.add('active');
        tabBtn.setAttribute('aria-selected', 'true');
        document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.add('active');
      };
    });

    const SLOT_KEY = { initial: 'selectedInitial', medial: 'selectedMedial', final: 'selectedFinal' };
    document.querySelectorAll('.zhuyin-tile').forEach((tile) => {
      tile.onclick = () => {
        soundEngine.playClick();
        const type = tile.dataset.type;
        const val = tile.dataset.val; // '' = 無
        this[SLOT_KEY[type]] = val;
        document.getElementById(`slot-${type}-val`).textContent = this._stallSymbolText(stall, val, type);
        document.getElementById(`slot-${type}`).classList.add('filled');
        document.querySelectorAll(`#${type}-tiles .zhuyin-tile`).forEach((t) => t.classList.remove('selected'));
        tile.classList.add('selected');
      };
    });

    document.getElementById('btn-clear-slots').onclick = () => {
      soundEngine.playClick();
      this.selectedInitial = null;
      this.selectedMedial = null;
      this.selectedFinal = null;
      ['initial', 'medial', 'final'].forEach((type) => {
        document.getElementById(`slot-${type}-val`).textContent = '?';
        document.getElementById(`slot-${type}`).classList.remove('filled', 'wrong-slot');
      });
      document.querySelectorAll('.zhuyin-tile').forEach((t) => t.classList.remove('selected'));
      document.getElementById('quiz-feedback').classList.add('hidden');
    };

    document.getElementById('btn-submit-stall').onclick = () => {
      this._submitStallAnswer(stall);
    };
  }

  _submitStallAnswer(stall) {
    const fb = document.getElementById('quiz-feedback');
    const slots = {
      initial: document.getElementById('slot-initial'),
      medial: document.getElementById('slot-medial'),
      final: document.getElementById('slot-final'),
    };
    Object.values(slots).forEach((el) => el.classList.remove('wrong-slot'));

    // null = 還沒選；'' = 選了「無」
    if (this.selectedInitial === null || this.selectedMedial === null || this.selectedFinal === null) {
      soundEngine.playWrong();
      fb.className = 'feedback-banner warn';
      fb.textContent = '請在「聲母」「介母」「韻母」各點選一個積木（這個音節沒有的部分，請選「無」）。';
      return;
    }

    const ok = {
      initial: this.selectedInitial === stall.initial,
      medial: this.selectedMedial === stall.medial,
      final: this.selectedFinal === stall.final,
    };

    if (ok.initial && ok.medial && ok.final) {
      // 答對音效結束後，複誦這一題的詞語（audioText 可指定唸法，和題目出現時的朗讀一致）
      playCorrectWithEcho({ text: stall.audioText || stall.word || stall.name });
      const race = this.recordCorrect('nightmarket');
      if (!race) {
        const firstClear = !this.state.clearedStalls.has(stall.id);
        this.state.clearedStalls.add(stall.id);
        this.state.streak += 1;
        this.state.score += firstClear ? 100 + this.state.streak * 10 : 25;
        this._saveProgress();
      }

      // 依序出題：答對後，這個攤位的下一次出題換成下一題（最後一題之後回到第 1 題）
      this._stallQuestionIdx[stall.id] = (stall.questionIndex + 1) % stall.questionTotal;

      if (this.callbacks.onTriggerStallAction) {
        this.callbacks.onTriggerStallAction(stall.id, `${stall.actionVerb}`, true);
      }

      fb.className = 'feedback-banner success';
      fb.innerHTML = `
        <strong>拼對了 · ${stall.targetChar}（${stall.targetZhuyin} / ${stall.targetPinyin}）</strong>
        <p>${stall.focusTip}</p>
        <p class="action-toast">${stall.actionVerb}</p>
        ${this._raceNote(race)}
      `;

      const submitBtn = document.getElementById('btn-submit-stall');
      const secondaryBtn = document.getElementById('btn-clear-slots');
      const leave = () => {
        soundEngine.playClick();
        this.closeModal();
      };
      if (stall.questionTotal > 1 && stall.questionIndex < stall.questionTotal - 1) {
        // 還有下一題：主按鈕下一題，原本的「重選」改成離開
        submitBtn.textContent = '下一題';
        submitBtn.onclick = () => {
          soundEngine.playClick();
          this.openStallChallenge(stall.baseStall);
        };
        secondaryBtn.textContent = '繼續逛夜市';
        secondaryBtn.onclick = leave;
      } else if (stall.questionTotal > 1) {
        // 最後一題：全部練完，可以離開或從第 1 題再練一輪
        submitBtn.textContent = '全部完成 · 繼續逛夜市';
        submitBtn.onclick = leave;
        secondaryBtn.textContent = '再練一輪';
        secondaryBtn.onclick = () => {
          soundEngine.playClick();
          this.openStallChallenge(stall.baseStall);
        };
      } else {
        submitBtn.textContent = '繼續逛夜市';
        submitBtn.onclick = leave;
      }
    } else {
      soundEngine.playWrong();
      if (!this.recordWrong()) {
        this.state.streak = 0;
        this._saveProgress();
      }

      const hintParts = [];
      if (!ok.initial) hintParts.push('聲母');
      if (!ok.medial) hintParts.push('介母');
      if (!ok.final) hintParts.push('韻母');
      hintParts.forEach((name) => {
        const key = { 聲母: 'initial', 介母: 'medial', 韻母: 'final' }[name];
        slots[key].classList.add('wrong-slot');
      });

      fb.className = 'feedback-banner error';
      fb.innerHTML = `<strong>${hintParts.join('、')}還不太正確</strong><p>可點擊「聽國語讀音」或切換至「全詞讀音卡」確認。</p>`;
    }
  }

  /* ============================================================
     2. 學習區：九份溪邊淘金（37 符號識別挑戰）
     ============================================================ */
  openGoldPanning() {
    bgmManager.playLevel('gold_pan');
    this.goldLocked = false;
    const uncollected = ALL_ZHUYIN_SYMBOLS.filter((s) => !this.state.unlockedGold.has(s.id));
    const pool = uncollected.length > 0 ? uncollected : ALL_ZHUYIN_SYMBOLS;
    const target = pool[Math.floor(Math.random() * pool.length)];
    this.currentGoldItem = target;

    const isZhToPy = this.goldMode === 'zhuyin_to_pinyin';
    const promptSymbol = isZhToPy ? target.zhuyin : target.pinyin;
    // 金塊造型依符號順序輪流指派：同一個符號永遠是同一種金塊
    const nugget = renderGoldNugget(ALL_ZHUYIN_SYMBOLS.indexOf(target), promptSymbol);

    const optionItems = [target];
    for (const cZh of target.confusable || []) {
      const found = ALL_ZHUYIN_SYMBOLS.find((x) => x.zhuyin === cZh);
      if (found && !optionItems.includes(found) && optionItems.length < 4) {
        optionItems.push(found);
      }
    }
    while (optionItems.length < 4) {
      const rnd = ALL_ZHUYIN_SYMBOLS[Math.floor(Math.random() * ALL_ZHUYIN_SYMBOLS.length)];
      if (!optionItems.includes(rnd)) optionItems.push(rnd);
    }
    const choices = this._shuffle(optionItems);

    const html = `
      <div class="quiz-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>九份學堂</span>
              <span class="tabular-count">${this.state.unlockedGold.size}/37 已收錄</span>
            </div>
            <h2 id="modal-title">九份淘金 · 聲韻識別</h2>
            <p class="sub-focus">${target.group} · 易混淆符號對比練習</p>
          </div>
          <div class="header-actions">
            <button class="secondary-pill" id="btn-open-compendium">
              ${icon('book')}
              <span>金砂圖鑑</span>
            </button>
            <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
          </div>
        </div>

        <div class="toolbar-row">
          <div class="segmented-tabs">
            <button class="seg-tab ${isZhToPy ? 'active' : ''}" id="mode-zh-py">注音選拼音</button>
            <button class="seg-tab ${!isZhToPy ? 'active' : ''}" id="mode-py-zh">拼音選注音</button>
          </div>
          <button class="secondary-pill" id="btn-speak-gold">
            ${icon('volumeOn')}
            <span>聽發音</span>
          </button>
        </div>

        <div class="jiufen-stage">
          <div class="gold-nugget-display">
            ${nugget.html}
            <span class="nugget-caption">${nugget.name}</span>
          </div>

          <div class="jiufen-choices-area">
            <div class="col-title">${isZhToPy ? '選出對應的漢語拼音' : '選出對應的注音符號'}</div>
            <div class="jiufen-options-grid">
              ${choices
                .map(
                  (c) => `
                <button class="jiufen-opt-btn" data-id="${c.id}">
                  ${isZhToPy ? c.pinyin : c.zhuyin}
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <div id="gold-feedback" class="feedback-banner hidden" role="status"></div>

        <div class="quiz-footer">
          <button class="primary-btn" id="btn-gold-next">繼續淘金</button>
        </div>
      </div>
    `;

    this._openModalHtml(html);
    soundEngine.speakSymbol(target);

    document.getElementById('btn-close-modal').onclick = () => this.closeModal();
    document.getElementById('btn-open-compendium').onclick = () => {
      soundEngine.playClick();
      this.openCompendium();
    };
    document.getElementById('btn-speak-gold').onclick = () => soundEngine.speakSymbol(target);
    document.getElementById('mode-zh-py').onclick = () => {
      soundEngine.playClick();
      this.goldMode = 'zhuyin_to_pinyin';
      this.openGoldPanning();
    };
    document.getElementById('mode-py-zh').onclick = () => {
      soundEngine.playClick();
      this.goldMode = 'pinyin_to_zhuyin';
      this.openGoldPanning();
    };
    document.getElementById('btn-gold-next').onclick = () => {
      soundEngine.playGoldPan();
      if (this.callbacks.onTriggerStallAction) {
        this.callbacks.onTriggerStallAction('gold_pan', '淘出新金砂', false);
      }
      this.openGoldPanning();
    };

    document.querySelectorAll('.jiufen-opt-btn').forEach((btn) => {
      btn.onclick = () => {
        if (this.goldLocked) return;
        const pickedId = btn.dataset.id;
        const fb = document.getElementById('gold-feedback');
        if (pickedId === target.id) {
          this.goldLocked = true;
          btn.classList.add('correct');
          document.querySelector('.gold-nugget-display')?.classList.add('is-found');
          playCorrectWithEcho({ symbol: target }); // 答對後再唸一次這個符號的發音
          const race = this.recordCorrect('learning');
          if (!race) {
            const isNew = !this.state.unlockedGold.has(target.id);
            this.state.unlockedGold.add(target.id);
            this.state.streak += 1;
            this.state.score += isNew ? 40 : 15;
            this._saveProgress();
          }

          if (this.callbacks.onTriggerStallAction) {
            this.callbacks.onTriggerStallAction('gold_pan', `收錄 ${target.zhuyin}`, true);
          }

          fb.className = 'feedback-banner success';
          fb.innerHTML = `
            <strong>淘金成功 · ${target.zhuyin} = ${target.pinyin}</strong>
            <p>例詞：${target.example}</p>
            ${target.specialTip ? `<div class="special-tip-box">${target.specialTip}</div>` : ''}
            ${this._raceNote(race)}
          `;
        } else {
          btn.classList.add('wrong');
          soundEngine.playWrong();
          if (!this.recordWrong()) {
            this.state.streak = 0;
            this._saveProgress();
          }
          fb.className = 'feedback-banner error';
          fb.textContent = '這塊金砂不太對，點擊上方「聽發音」再試一次。';
        }
      };
    });
  }

  /* ============================================================
     3. 學習區：37 符號全圖鑑學習牆
     ============================================================ */
  openCompendium(defaultTab = 'initials') {
    bgmManager.playLevel('zhuyin_board');
    const renderCards = (list) =>
      list
        .map((item) => {
          const unlocked = this.state.unlockedGold.has(item.id);
          // 符號放在金塊上（高對比的深褐字）；拼音與例詞放在金塊下方的卡片底色上，確保清楚好讀
          const nugget = renderGoldNugget(
            ALL_ZHUYIN_SYMBOLS.findIndex((x) => x.id === item.id),
            item.zhuyin,
            { withDefs: false, glints: unlocked ? 1 : 0 }
          );
          return `
            <button class="symbol-book-card nugget-card ${unlocked ? 'unlocked' : ''}" data-speak="${item.audioText}" data-id="${item.id}"
              aria-label="${item.zhuyin}　${item.pinyin}，${unlocked ? '已解鎖' : '尚未解鎖'}，點擊聆聽發音">
              <span class="sb-status" aria-hidden="true">${unlocked ? icon('check') : icon('volumeOn')}</span>
              ${nugget.html}
              <div class="sb-pinyin">${item.pinyin}</div>
              <div class="sb-example">${item.example}</div>
            </button>
          `;
        })
        .join('');

    const html = `
      <div class="quiz-card wide-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${renderGoldNuggetDefs()}
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>九份學堂</span>
              <span class="tabular-count">${this.state.unlockedGold.size}/37 已解鎖</span>
            </div>
            <h2 id="modal-title">注音 × 拼音 37 符學習圖鑑</h2>
            <p class="sub-focus">點擊任一符號卡片即可聆聽國語發音</p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="toolbar-row">
          <div class="segmented-tabs">
            <button class="seg-tab ${defaultTab === 'initials' ? 'active' : ''}" data-tab="initials">21 個聲母</button>
            <button class="seg-tab ${defaultTab === 'finals' ? 'active' : ''}" data-tab="finals">16 個韻母（含介母）</button>
          </div>
          <button class="primary-btn compact-primary" id="btn-go-gold-pan">進入九份淘金測驗</button>
        </div>

        <div id="tab-initials" class="tab-panel ${defaultTab === 'initials' ? 'active' : ''}">
          <div class="symbol-book-grid">${renderCards(ZHUYIN_INITIALS)}</div>
          <div class="tip-callout">
            <strong>平翹舌對比口訣</strong>
            <p>翹舌音 <code>ㄓ ㄔ ㄕ ㄖ (zh ch sh r)</code> 舌尖需上翹；平舌音 <code>ㄗ ㄘ ㄙ (z c s)</code> 舌尖平伸抵齒背。</p>
          </div>
        </div>

        <div id="tab-finals" class="tab-panel ${defaultTab === 'finals' ? 'active' : ''}">
          <div class="symbol-book-grid">${renderCards(ZHUYIN_FINALS)}</div>
          <div class="tip-callout">
            <strong>隱藏教學點（ㄝ / ê）</strong>
            <p><code>ㄝ</code> 在拼音中單用才寫 <code>ê</code>，與聲母或介母拼時寫作 <code>e</code>（如「耶」<code>yē = ㄧㄝ</code>）。</p>
          </div>
        </div>
      </div>
    `;

    this._openModalHtml(html);

    document.getElementById('btn-close-modal').onclick = () => this.closeModal();
    document.getElementById('btn-go-gold-pan').onclick = () => {
      soundEngine.playClick();
      this.openGoldPanning();
    };

    document.querySelectorAll('.segmented-tabs .seg-tab[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playClick();
        document.querySelectorAll('.segmented-tabs .seg-tab[data-tab]').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      };
    });

    document.querySelectorAll('.symbol-book-card').forEach((card) => {
      card.onclick = () => {
        soundEngine.speakSymbol(findSymbolById(card.dataset.id), card.dataset.speak);
      };
    });
  }

  /* ============================================================
     4-2. 學習區：聲調圖解桌（注音×拼音 一二三四聲＋輕聲，純圖示）
     ============================================================ */
  openToneDesk() {
    bgmManager.playLevel('tone_desk');

    // 音高圖：五度音階（1 最低、5 最高），線條是這個聲調的音高走向
    // 座標：x 10→90、y = 66 − 12 × (音高 − 1)（音高 5 在最上方）
    const TONES = [
      {
        id: 1, name: '一聲', hint: '高高平平', char: '媽', zy: 'ㄇㄚ', zyMark: '', py: 'mā', pyBase: 'ma',
        path: 'M14 18 L86 18', dot: [14, 18], tip: '高而平',
      },
      {
        id: 2, name: '二聲', hint: '往上爬', char: '麻', zy: 'ㄇㄚ', zyMark: 'ˊ', py: 'má', pyBase: 'ma',
        path: 'M14 42 L86 18', dot: [14, 42], tip: '由中升到高',
      },
      {
        id: 3, name: '三聲', hint: '先低再上', char: '馬', zy: 'ㄇㄚ', zyMark: 'ˇ', py: 'mǎ', pyBase: 'ma',
        path: 'M14 54 Q38 78 54 66 T86 30', dot: [14, 54], tip: '先降後微揚',
      },
      {
        id: 4, name: '四聲', hint: '往下掉', char: '罵', zy: 'ㄇㄚ', zyMark: 'ˋ', py: 'mà', pyBase: 'ma',
        path: 'M14 18 L86 66', dot: [14, 18], tip: '由高急降',
      },
      {
        id: 5, name: '輕聲', hint: '又輕又短', char: '嗎', zy: 'ㄇㄚ', zyMark: '˙', py: 'ma', pyBase: 'ma',
        path: 'M14 52 L34 56', dot: [14, 52], tip: '輕短，接在詞後面',
      },
    ];

    const levelLines = [1, 2, 3, 4, 5]
      .map((lv) => {
        const y = 66 - (lv - 1) * 12;
        return `<line x1="8" y1="${y}" x2="92" y2="${y}" class="tg-grid"/>`;
      })
      .join('');

    const graphSvg = (t) => `
      <svg class="tone-graph tone-c${t.id}" viewBox="0 0 100 84" role="img" aria-label="${t.name}的音高走向：${t.tip}">
        ${levelLines}
        <path d="${t.path}" class="tg-line" fill="none"/>
        <circle cx="${t.dot[0]}" cy="${t.dot[1]}" r="4" class="tg-dot"/>
        ${t.id === 5 ? '<text x="50" y="40" class="tg-note" text-anchor="middle">短短的</text>' : ''}
      </svg>`;

    // 注音寫法：一聲不寫符號；輕聲的點寫在最前面；其他寫在右邊
    const zhuyinCell = (t) => {
      if (t.id === 1) {
        return `<span class="tone-zy-main">${t.zy}</span><span class="tone-ghost">不寫</span>`;
      }
      if (t.id === 5) {
        return `<span class="tone-zy-mark is-front">˙</span><span class="tone-zy-main">${t.zy}</span>`;
      }
      return `<span class="tone-zy-main">${t.zy}</span><span class="tone-zy-mark">${t.zyMark}</span>`;
    };
    // 拼音寫法：一到四聲標在母音上；輕聲不標
    const pinyinCell = (t) =>
      t.id === 5
        ? `<span class="tone-py-main">${t.pyBase}</span><span class="tone-ghost">不標</span>`
        : `<span class="tone-py-main">${t.py}</span>`;

    const cardsHtml = TONES.map(
      (t) => `
        <button class="tone-card tone-c${t.id}" data-tone="${t.id}" data-char="${t.char}" aria-label="聽${t.name}「${t.char}」">
          <div class="tone-card-head">
            <span class="tone-badge">${t.name}</span>
            <span class="tone-hint">${t.hint}</span>
          </div>
          ${graphSvg(t)}
          <div class="tone-row">
            <span class="tone-row-label">注音</span>
            <span class="tone-cell">${zhuyinCell(t)}</span>
          </div>
          <div class="tone-row">
            <span class="tone-row-label">拼音</span>
            <span class="tone-cell">${pinyinCell(t)}</span>
          </div>
          <div class="tone-example">
            ${icon('volumeOn')}<span>例：<strong>${t.char}</strong></span>
          </div>
        </button>`
    ).join('');

    const html = `
      <div class="quiz-card wide-card tone-desk-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow"><span>九份學堂</span></div>
            <h2 id="modal-title">聲調圖解桌</h2>
            <p class="sub-focus">同一個「ㄇㄚ / ma」，音調不同意思就不同。點一張圖卡，聽聽看！</p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="tone-cards">${cardsHtml}</div>

        <div class="tone-rules">
          <div class="tone-rule is-zhuyin">
            <span class="tone-rule-tag">注音</span>
            <p><strong>一聲不用寫</strong>。二、三、四聲的符號寫在字的<strong>右邊</strong>（ˊ ˇ ˋ），輕聲的點寫在字的<strong>最前面</strong>（˙ㄇㄚ）。</p>
          </div>
          <div class="tone-rule is-pinyin">
            <span class="tone-rule-tag">拼音</span>
            <p>一、二、三、四聲都要標在<strong>母音上</strong>（ā á ǎ à），<strong>輕聲不用標</strong>，直接寫 ma。</p>
          </div>
        </div>

        <div class="quiz-footer tone-footer">
          <button class="secondary-pill" id="btn-tone-all">${icon('volumeOn')}<span>依序聽五個聲調</span></button>
        </div>
      </div>
    `;

    this._openModalHtml(html);

    const cards = Array.from(document.querySelectorAll('.tone-card'));
    const flash = (card) => {
      cards.forEach((c) => c.classList.remove('is-playing'));
      if (card) card.classList.add('is-playing');
    };
    cards.forEach((card) => {
      card.onclick = () => {
        this._toneDeskTimers.forEach(clearTimeout);
        this._toneDeskTimers = [];
        soundEngine.playClick();
        flash(card);
        soundEngine.speak(card.dataset.char, 0.8);
      };
    });
    document.getElementById('btn-tone-all').onclick = () => {
      this._toneDeskTimers.forEach(clearTimeout);
      this._toneDeskTimers = cards.map((card, i) =>
        setTimeout(() => {
          if (!document.body.contains(card)) return;
          flash(card);
          soundEngine.speak(card.dataset.char, 0.8);
        }, i * 1100)
      );
    };
    document.getElementById('btn-close-modal').onclick = () => this.closeModal();
  }

  /* ============================================================
     4. 學習區：自由聲韻雙拼實驗桌（零閃爍局部更新）
     ============================================================ */
  openComboLab() {
    bgmManager.playLevel('combo_lab');
    const html = `
      <div class="quiz-card wide-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow"><span>九份學堂</span></div>
            <h2 id="modal-title">雙拼積木實驗桌</h2>
            <p class="sub-focus">自由挑選聲母、介母、韻母與聲調，聽聽整個音節怎麼唸；唸不出來的組合會告訴你為什麼</p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="lab-preview-bar">
          <div class="lab-result-pill">
            <span class="lab-zhuyin" id="lab-zhuyin"></span>
            <span class="lab-pinyin" id="lab-pinyin-text"></span>
          </div>
          <button class="secondary-pill" id="btn-lab-speak">
            ${icon('volumeOn')}
            <span id="btn-lab-speak-label">試聽組合發音</span>
          </button>
        </div>

        <div id="lab-matched-callout"></div>

        <div class="lab-selectors">
          <div>
            <div class="col-title">聲母（21 個）</div>
            <div class="mini-tile-grid">
              <button class="mini-tile ${this.labInitial === '' ? 'selected' : ''}" data-kind="init" data-val="">無<small>—</small></button>
              ${ZHUYIN_INITIALS.map(
                (i) =>
                  `<button class="mini-tile ${i.zhuyin === this.labInitial ? 'selected' : ''}" data-kind="init" data-val="${i.zhuyin}">${i.zhuyin}<small>${i.pinyin}</small></button>`
              ).join('')}
            </div>
          </div>
          <div>
            <div class="col-title">介母（3 個）<span class="col-hint">ㄧ ㄨ ㄩ 可以放在聲母和韻母中間，也能單獨當韻母</span></div>
            <div class="mini-tile-grid">
              <button class="mini-tile ${this.labMedial === '' ? 'selected' : ''}" data-kind="med" data-val="">無<small>—</small></button>
              ${ZHUYIN_MEDIALS.map(
                (m) =>
                  `<button class="mini-tile ${m.zhuyin === this.labMedial ? 'selected' : ''}" data-kind="med" data-val="${m.zhuyin}">${m.zhuyin}<small>${m.shortPinyin}</small></button>`
              ).join('')}
            </div>
          </div>
          <div>
            <div class="col-title">韻母（13 個）</div>
            <div class="mini-tile-grid">
              <button class="mini-tile ${this.labFinal === '' ? 'selected' : ''}" data-kind="fin" data-val="">無<small>—</small></button>
              ${ZHUYIN_FINALS_WITHOUT_MEDIALS.map(
                (f) =>
                  `<button class="mini-tile ${f.zhuyin === this.labFinal ? 'selected' : ''}" data-kind="fin" data-val="${f.zhuyin}">${f.zhuyin}<small>${f.shortPinyin}</small></button>`
              ).join('')}
            </div>
          </div>
          <div>
            <div class="col-title">聲調</div>
            <div class="mini-tile-grid tones-row">
              ${TONE_MARKS.map(
                (t) =>
                  `<button class="mini-tile ${t.id === this.labTone ? 'selected' : ''}" data-kind="tone" data-val="${t.id}">${t.symbolDisplay}<small>${t.label.slice(0, 2)}</small></button>`
              ).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    this._openModalHtml(html);

    const updatePreview = () => {
      const toneObj = TONE_MARKS.find((t) => t.id === this.labTone) || TONE_MARKS[0];
      // 介母＋韻母合起來就是完整的韻母部分（例：ㄧ + ㄢ = ㄧㄢ）
      const fullFinal = `${this.labMedial}${this.labFinal}`;
      const result = lookupSyllable(this.labInitial, fullFinal, this.labTone);
      const illegal = result.status === 'illegal';

      document.querySelector('.lab-preview-bar').classList.toggle('is-illegal', illegal);
      document.getElementById('lab-zhuyin').textContent = result.zhuyin || '　';
      document.getElementById('lab-pinyin-text').innerHTML = illegal
        ? '<strong>這個組合唸不出來</strong>'
        : result.status === 'empty'
          ? '請先選聲母或韻母'
          : `拼音對應 <strong>${result.pinyin}</strong> · ${toneObj.label}`;

      const callout = document.getElementById('lab-matched-callout');
      if (result.status === 'illegal' || result.status === 'no-sample' || result.status === 'empty') {
        callout.innerHTML = `<div class="tip-callout ${illegal ? 'is-illegal' : ''}"><strong>${
          illegal ? '為什麼唸不出來？' : '提示'
        }</strong><p>${result.reason}</p></div>`;
      } else {
        const matchedStalls = NIGHT_MARKET_STALLS.filter(
          (s) => s.initial === this.labInitial && s.final === fullFinal
        );
        const wordNote = result.isWord
          ? `<p>輕聲只出現在詞語裡，所以播放示範詞「<strong style="display:inline">${result.text}</strong>」，注意最後一個字又輕又短。</p>`
          : '';
        const stallNote = matchedStalls.length
          ? `<p><strong style="display:inline">夜市實戰關聯</strong>　${matchedStalls
              .map((s) => `${s.name}（${s.targetChar} ${s.targetZhuyin}）`)
              .join('、')}</p>`
          : '';
        callout.innerHTML = wordNote || stallNote ? `<div class="tip-callout">${wordNote}${stallNote}</div>` : '';
      }

      document.getElementById('btn-lab-speak').onclick = () => {
        if (result.status === 'ok') {
          // 播放「組合後」的整個音節，而不是一個一個注音念
          soundEngine.speakSyllable(result.text, result.audioKey);
        } else if (result.status === 'illegal') {
          soundEngine.playWrong();
          setTimeout(() => soundEngine.speak('這個組合念不出來。', 0.9), 280);
        } else if (result.status === 'no-sample') {
          soundEngine.speak('這個聲調目前沒有示範音。', 0.9);
        }
      };
    };

    updatePreview();
    document.getElementById('btn-close-modal').onclick = () => this.closeModal();

    document.querySelectorAll('.mini-tile').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playClick();
        const kind = btn.dataset.kind;
        const val = btn.dataset.val;
        if (kind === 'init') this.labInitial = val;
        else if (kind === 'med') this.labMedial = val;
        else if (kind === 'fin') this.labFinal = val;
        else if (kind === 'tone') this.labTone = val;

        document
          .querySelectorAll(`.mini-tile[data-kind="${kind}"]`)
          .forEach((el) => el.classList.toggle('selected', el.dataset.val === val));

        updatePreview();
      };
    });
  }

  /* ============================================================
     5. 夜市美食護照（17 攤位進度總覽與一鍵尋路）
     ============================================================ */
  openNightMarketPassport() {
    bgmManager.playLevel('passport');
    const html = `
      <div class="quiz-card wide-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>練習區進度</span>
              <span class="tabular-count">${this.state.clearedStalls.size}/${NIGHT_MARKET_STALLS.length} 已完成</span>
            </div>
            <h2 id="modal-title">夜市雙拼美食護照</h2>
            <p class="sub-focus">點擊「前往攤位」將自動引導角色走至攤前開啟挑戰</p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="passport-grid">
          ${NIGHT_MARKET_STALLS.map((s) => {
            const done = this.state.clearedStalls.has(s.id);
            return `
              <div class="passport-item ${done ? 'done' : ''}">
                <div class="pi-head">
                  <strong>${s.name}<span class="mode-chip ${s.quizMode === 'pinyin' ? 'is-pinyin' : ''}">${s.quizMode === 'pinyin' ? '選拼音' : '選注音'}</span></strong>
                  <span class="pi-status ${done ? 'is-done' : ''}">${done ? icon('check') + ' 已通關' : '未挑戰'}</span>
                </div>
                <div class="pi-phonetic">${s.zhuyin}</div>
                <div class="pi-pinyin">${s.pinyin}</div>
                <div class="pi-focus">${s.focusPoint}</div>
                <div class="pi-actions">
                  <button class="secondary-pill mini-pill" data-speak="${s.audioText || s.name}">${icon('volumeOn')}<span>讀音</span></button>
                  <button class="primary-pill mini-pill" data-goto="${s.id}"><span>前往攤位</span>${icon('arrowRight')}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    this._openModalHtml(html);

    document.getElementById('btn-close-modal').onclick = () => this.closeModal();
    document.querySelectorAll('.secondary-pill[data-speak]').forEach((btn) => {
      btn.onclick = () => soundEngine.speak(btn.dataset.speak);
    });
    document.querySelectorAll('.primary-pill[data-goto]').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playClick();
        const stallId = btn.dataset.goto;
        this.closeModal();
        if (this.callbacks.onGotoStall) {
          this.callbacks.onGotoStall(stallId);
        }
      };
    });
  }

  _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}
