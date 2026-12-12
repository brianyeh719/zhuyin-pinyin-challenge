/**
 * 區域切換過場：圓形光圈收合 → 顯示區域名稱卡 → 光圈展開。
 *
 * 只負責畫面上的遮罩動畫，不認識引擎；與 GameEngine3D 的耦合方式（刻意保持很小）：
 *   new GameEngine3D(container, { transition: new ZoneTransition(), ... })
 * 引擎在 travelToZone() 裡依序呼叫：
 *   await transition.cover({ toZone, origin })   光圈收合，把畫面蓋住（origin = 光圈圓心的螢幕座標，通常是玩家）
 *   （引擎此時才真正切換場景）
 *   await transition.hold({ toZone })             名稱卡停留
 *   await transition.reveal({ origin })           光圈從新場景的玩家位置展開
 * 並用 coverMs / revealMs 讓鏡頭推進／拉回與遮罩同步。
 *
 * 系統設定「減少動態效果」時改成單純淡入淡出（沒有光圈與縮放）。
 */

const ZONE_CARDS = {
  learning: { emoji: '📖', title: '九份學堂', subtitle: 'Jiufen Study Hall', color: '#223b5e', glow: '#3d6aa3' },
  nightmarket: { emoji: '🏮', title: '夜市雙拼街', subtitle: 'Night Market', color: '#2b244d', glow: '#6a4fb3' },
  reunion: { emoji: '🧧', title: '過年圍爐', subtitle: 'Lunar New Year Reunion', color: '#3a1620', glow: '#a8353f' },
};

const FEATHER = 70; // 光圈邊緣的柔邊寬度（px）

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;

/** 以 rAF 驅動的補間；分頁在背景時 rAF 不會跑，所以另外用計時器保底，確保 Promise 一定會結束 */
function tween(ms, onFrame) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      onFrame(1);
      resolve();
    };
    const t0 = performance.now();
    const step = (now) => {
      if (finished) return;
      const t = Math.min(1, (now - t0) / ms);
      onFrame(t);
      if (t < 1) requestAnimationFrame(step);
      else finish();
    };
    requestAnimationFrame(step);
    setTimeout(finish, ms + 150);
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class ZoneTransition {
  /**
   * @param {object} [opts]
   * @param {HTMLElement} [opts.parent]  遮罩要加到哪裡（預設 body）
   * @param {object} [opts.cards]        各區域的名稱卡設定（預設見 ZONE_CARDS）
   */
  constructor({ parent = document.body, cards = ZONE_CARDS } = {}) {
    this.cards = cards;
    this.coverMs = 440;
    this.holdMs = 420;
    this.revealMs = 560;

    this.root = document.createElement('div');
    this.root.className = 'zone-transition';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = `
      <div class="zone-transition__iris"></div>
      <div class="zone-transition__card">
        <div class="zone-transition__emoji"></div>
        <div class="zone-transition__title"></div>
        <div class="zone-transition__line"></div>
        <div class="zone-transition__subtitle"></div>
      </div>`;
    parent.appendChild(this.root);

    this.iris = this.root.querySelector('.zone-transition__iris');
    this.card = this.root.querySelector('.zone-transition__card');
    this.emojiEl = this.root.querySelector('.zone-transition__emoji');
    this.titleEl = this.root.querySelector('.zone-transition__title');
    this.subtitleEl = this.root.querySelector('.zone-transition__subtitle');
  }

  get _reduced() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** 光圈圓心：沒給就用畫面中央 */
  _setOrigin(origin) {
    const x = origin && Number.isFinite(origin.x) ? origin.x : innerWidth / 2;
    const y = origin && Number.isFinite(origin.y) ? origin.y : innerHeight / 2;
    this.root.style.setProperty('--zt-ox', `${x}px`);
    this.root.style.setProperty('--zt-oy', `${y}px`);
    // 圓心到最遠角落的距離，光圈完全展開時要大於它
    this._maxR = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + FEATHER;
  }

  _setRadius(r) {
    this.root.style.setProperty('--zt-r', `${r}px`);
  }

  _prepare(toZone, origin) {
    const info = this.cards[toZone] || { emoji: '', title: '', subtitle: '', color: '#2b244d', glow: '#4b3f8f' };
    this.root.style.setProperty('--zt-c1', info.glow);
    this.root.style.setProperty('--zt-c2', info.color);
    this.emojiEl.textContent = info.emoji;
    this.titleEl.textContent = info.title;
    this.subtitleEl.textContent = info.subtitle;
    this.card.classList.remove('is-visible');
    this._setOrigin(origin);
  }

  /** 光圈收合，把畫面蓋住；結束時名稱卡淡入 */
  async cover({ toZone, origin } = {}) {
    this._prepare(toZone, origin);
    this.root.classList.add('is-active');

    if (this._reduced) {
      this.root.classList.add('is-fade');
      this._setRadius(-FEATHER);
      await tween(this.coverMs * 0.6, (t) => (this.root.style.opacity = String(t)));
    } else {
      this.root.classList.remove('is-fade');
      this.root.style.opacity = '1';
      const max = this._maxR;
      this._setRadius(max);
      await tween(this.coverMs, (t) => this._setRadius(lerp(max, -FEATHER, easeInOut(t))));
    }
    this.card.classList.add('is-visible');
  }

  /** 畫面已被蓋住、場景已切換：名稱卡停留一下，然後淡出 */
  async hold() {
    await wait(this._reduced ? this.holdMs * 0.6 : this.holdMs);
    this.card.classList.remove('is-visible');
    await wait(160); // 讓名稱卡淡出再開光圈
  }

  /** 光圈從（新場景的）origin 展開，露出畫面 */
  async reveal({ origin } = {}) {
    this._setOrigin(origin);
    if (this._reduced) {
      await tween(this.revealMs * 0.6, (t) => (this.root.style.opacity = String(1 - t)));
    } else {
      const max = this._maxR;
      await tween(this.revealMs, (t) => this._setRadius(lerp(-FEATHER, max, easeInOut(t))));
    }
    this.reset();
  }

  /** 還原成待命狀態（過場結束或中途出錯時都會呼叫） */
  reset() {
    this.root.classList.remove('is-active', 'is-fade');
    this.root.style.opacity = '';
    this.card.classList.remove('is-visible');
  }
}
