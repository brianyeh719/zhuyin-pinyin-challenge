/**
 * 開場畫面：漂亮的載入畫面，載入完成後出現「點擊進入」，點了才進遊戲。
 *
 * 只負責畫面，不認識引擎、音訊或任何遊戲模組；與外界的耦合方式（刻意保持很小）：
 *   const splash = new SplashScreen({ onEnter: () => { ... } });
 *   engine.setPaused(splash.active);   // 開場期間要不要鎖操作，由呼叫端決定
 * 畫面本體（markup）寫在 index.html 的 #splash-screen，這樣 JS 還在載入、主執行緒被擋住時，
 * 畫面與 CSS 動畫就已經先出現。找不到 #splash-screen 時整個模組什麼都不做（active = false），不會擋住遊戲。
 *
 * 載入進度：直接掛在 three 的 DefaultLoadingManager 上（GLTFLoader 等沒指定 manager 的 loader 都走它），
 * 所以引擎不用傳任何東西進來。進度條只是「讓玩家知道在載入」：
 *   - 進度會平滑地追上實際進度，在資源全部載完並安靜一小段時間之前不會到 100%
 *   - 至少顯示 MIN_SHOW_MS，讓開場動畫演完；最多等 MAX_WAIT_MS，之後不管有沒有載完都開放進入（保底）
 *
 * 進入時：
 *   - onEnter() 會在點擊的事件處理器裡「同步」呼叫，所以裡面可以放音效／解除暫停，
 *     瀏覽器會把它當成使用者啟用（BGM 的自動播放解鎖也靠這一下點擊）
 *   - 然後播放約 1 秒的離場動畫，結束後把整個畫面從 DOM 移除
 *
 * 網址加上 ?nosplash 可以略過開場畫面（開發時重新整理用）。
 * 系統設定「減少動態效果」時，天燈／星空／進度光澤都不動，離場改成單純淡出。
 */
import { DefaultLoadingManager } from 'three';

const MIN_SHOW_MS = 2800; // 開場畫面至少顯示多久
const MAX_WAIT_MS = 180000; // 保底：超過就算還沒載完也開放進入（正常情況會等全部載完）
const SETTLE_MS = 600; // 載入管理器「安靜」多久才算真的載完（避免兩批資源之間的空檔被誤判）
const TIP_MS = 3800; // 小提醒輪播間隔
const EXIT_MS = 1000; // 離場動畫時間（要和 splash.css 的 sp-leave 一致）
const PROGRESS_CAP = 0.96; // 還沒確定載完之前，進度條最多走到這裡

/** 載入階段文字（依進度換字，純粹增加一點氣氛） */
const STAGES = [
  [0, '點亮燈籠'],
  [0.3, '搭起夜市攤位'],
  [0.6, '淘洗金砂'],
  [0.85, '擺好圍爐團圓桌'],
];

/** 小提醒：都是遊戲裡真的有的規則 */
const TIPS = [
  '一聲不用標，輕聲的點寫在注音前面：˙ㄗ',
  'ㄧ、ㄨ、ㄩ 是「介母」，會自己獨立成一欄',
  '拼音的輕聲不標調號，注音的一聲不寫符號',
  '靠近攤位按 E，或直接點擊攤位就能開始挑戰',
  '按住滑鼠拖曳可以旋轉視角，滾輪可以縮放',
];

export class SplashScreen {
  /**
   * @param {object} [opts]
   * @param {HTMLElement|null} [opts.root]  畫面根節點（預設 #splash-screen）
   * @param {object|null} [opts.loadingManager]  要追蹤進度的 THREE.LoadingManager（預設 DefaultLoadingManager；傳 null 則只用計時）
   * @param {() => void} [opts.onEnter]  玩家按下「進入」時（離場動畫開始前）同步呼叫
   */
  constructor({ root = document.getElementById('splash-screen'), loadingManager = DefaultLoadingManager, onEnter } = {}) {
    this.onEnter = onEnter;
    this.root = root;
    this.active = false;

    const skip = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nosplash');
    if (!root || skip) {
      root?.remove();
      this.root = null;
      return;
    }

    this.active = true;
    this._ready = false;
    this._entered = false;
    this._shown = 0; // 目前顯示的進度 0 ~ 1
    this._target = 0; // 載入管理器回報的實際進度 0 ~ 1
    this._busy = false;
    this._idleSince = performance.now();
    this._t0 = performance.now();
    this._last = this._t0;
    this._lastPct = -1;
    this._stage = -1;
    this._tipIndex = 0;
    this._raf = 0;
    this._tipTimer = 0;
    this._leaveTimer = 0;
    this._inerted = [];

    this.fillEl = root.querySelector('.splash__fill');
    this.barEl = root.querySelector('.splash__bar');
    this.percentEl = root.querySelector('.splash__percent');
    this.stageEl = root.querySelector('.splash__stage');
    this.tipEl = root.querySelector('.splash__tip');
    this.enterBtn = root.querySelector('.splash__enter');
    this.liveEl = root.querySelector('.splash__live');

    this._onClick = () => this._enter();
    root.addEventListener('click', this._onClick);

    this._lockBackground();
    this._watchLoading(loadingManager);
    this._startTips();
    this._raf = requestAnimationFrame((now) => this._tick(now));
  }

  /** 開場的進場動畫（標題、按鈕）播完時 resolve；呼叫端可以等它播完再做吃效能的初始化 */
  introDone(timeoutMs = 3000) {
    if (!this.active || !this.root.getAnimations) return Promise.resolve();
    // 只等會結束的動畫，星星、燈籠那些循環動畫不算
    const intro = this.root
      .getAnimations({ subtree: true })
      .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
      .map((a) => a.finished);
    return Promise.race([Promise.allSettled(intro), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  }

  /* ---------- 載入進度 ---------- */

  _watchLoading(manager) {
    this._manager = manager || null;
    if (!manager) return;
    // 不覆蓋別人設定的 callback，而是接在後面；結束時只在沒被別人改過的情況下還原
    const prev = { onStart: manager.onStart, onProgress: manager.onProgress, onLoad: manager.onLoad };
    const mine = {
      onStart: (...a) => {
        this._busy = true;
        prev.onStart?.(...a);
      },
      onProgress: (url, loaded, total) => {
        this._busy = true;
        if (total > 0) this._target = Math.max(this._target, loaded / total); // 總數會增加，進度條只前進不倒退
        prev.onProgress?.(url, loaded, total);
      },
      onLoad: (...a) => {
        this._busy = false;
        this._idleSince = performance.now();
        prev.onLoad?.(...a);
      },
    };
    Object.assign(manager, mine);
    this._unwatch = () => {
      for (const k of Object.keys(mine)) if (manager[k] === mine[k]) manager[k] = prev[k];
    };
  }

  _tick(now) {
    if (!this.active) return;
    this._raf = requestAnimationFrame((t) => this._tick(t));
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    const elapsed = now - this._t0;
    if (this._ready) return;

    const settled = !this._busy && now - this._idleSince >= SETTLE_MS;
    // 目標：實際進度，加上一點隨時間緩慢爬升（資源很大、進度卡住時進度條也不會看起來當掉）
    const creep = Math.min(0.8, 0.06 + elapsed / 30000);
    const goal = settled ? 1 : Math.min(PROGRESS_CAP, Math.max(this._target, creep));
    this._shown += (goal - this._shown) * (1 - Math.exp(-dt * 3.2));
    if (settled && goal - this._shown < 0.004) this._shown = 1;
    this._renderProgress();

    if ((settled && this._shown >= 1 && elapsed >= MIN_SHOW_MS) || elapsed >= MAX_WAIT_MS) {
      this._shown = 1;
      this._renderProgress();
      this._setReady();
    }
  }

  _renderProgress() {
    const p = Math.max(0, Math.min(1, this._shown));
    this.fillEl?.style.setProperty('--p', p.toFixed(4));
    const pct = Math.floor(p * 100);
    if (pct !== this._lastPct) {
      this._lastPct = pct;
      if (this.percentEl) this.percentEl.textContent = `${pct}%`;
      this.barEl?.setAttribute('aria-valuenow', String(pct));
    }
    let stage = 0;
    STAGES.forEach(([from], i) => {
      if (p >= from) stage = i;
    });
    if (stage !== this._stage) {
      this._stage = stage;
      if (this.stageEl) this.stageEl.textContent = STAGES[stage][1];
    }
  }

  _setReady() {
    this._ready = true;
    if (this.stageEl) this.stageEl.textContent = '準備好了';
    this.root.classList.add('is-ready');
    if (this.enterBtn) {
      this.enterBtn.disabled = false;
      this.enterBtn.focus({ preventScroll: true }); // 鍵盤：Enter / Space 即可進入
    }
    if (this.liveEl) this.liveEl.textContent = '載入完成，按下「點擊進入」開始遊戲';
  }

  /* ---------- 小提醒輪播 ---------- */

  _startTips() {
    if (!this.tipEl) return;
    this._tipIndex = Math.floor(Math.random() * TIPS.length);
    this.tipEl.textContent = TIPS[this._tipIndex];
    this._tipTimer = setInterval(() => {
      this.tipEl.classList.add('is-out');
      setTimeout(() => {
        if (!this.active) return;
        this._tipIndex = (this._tipIndex + 1) % TIPS.length;
        this.tipEl.textContent = TIPS[this._tipIndex];
        this.tipEl.classList.remove('is-out');
      }, 320);
    }, TIP_MS);
  }

  /* ---------- 進入與離場 ---------- */

  _enter() {
    if (!this._ready || this._entered) return;
    this._entered = true;
    this._unlockBackground(); // 一開始離場就讓底下的遊戲可以操作
    try {
      this.onEnter?.();
    } catch (err) {
      console.error('SplashScreen onEnter 發生錯誤：', err);
    }
    this.root.classList.add('is-leaving');
    this._leaveTimer = setTimeout(() => this._teardown(), EXIT_MS + 120);
    this.root.addEventListener('animationend', (e) => {
      if (e.target === this.root && e.animationName === 'sp-leave') this._teardown();
    });
  }

  _teardown() {
    if (!this.active) return;
    this.active = false;
    cancelAnimationFrame(this._raf);
    clearInterval(this._tipTimer);
    clearTimeout(this._leaveTimer);
    this._unwatch?.();
    this.root.removeEventListener('click', this._onClick);
    this.root.remove();
  }

  /**
   * 開場期間把畫面上其他東西（HUD、攤位按鈕…）設成 inert：滑鼠點不到、Tab 也跳不進去。
   * 不認識頁面結構，只處理 body 底下除了自己以外的直接子節點；結束時只還原自己動過的。
   */
  _lockBackground() {
    [...document.body.children].forEach((el) => {
      if (el === this.root || el.inert || el.tagName === 'SCRIPT') return;
      el.inert = true;
      this._inerted.push(el);
    });
  }

  _unlockBackground() {
    this._inerted.forEach((el) => {
      el.inert = false;
    });
    this._inerted = [];
  }
}
