import { formatClock } from '../network/raceScoring.js';
import { icon } from './icons.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * 線上模式的即時資訊（不是彈窗，不會暫停遊戲）：
 *  - 狀態列：練習提示／倒數／比賽剩餘時間
 *  - 排行榜：所有玩家目前的分數與名次（手機上收成一行，點一下展開）
 *  - 開賽倒數大數字、短暫提示（有人離開、換房主、無法切換場景…）
 *
 * 只讀 RoomSession 的 snapshot 與 remainingMs，自己用 requestAnimationFrame 更新時鐘，
 * 不認識引擎或測驗。沒有連線時整個隱藏，單機畫面完全不變。
 */
export class OnlineHUD {
  /** @param {{ session: import('../network/RoomSession.js').RoomSession, root?: HTMLElement }} opts */
  constructor({ session, root = document.getElementById('online-hud') }) {
    this.session = session;
    this.root = root;
    this.open = false; // 手機上排行榜是否展開
    this._raf = 0;
    this._toastTimer = 0;
    this._lastCountdown = null;
    if (!root) return;

    root.innerHTML = `
      <div class="online-status" id="online-status" role="status" aria-live="polite"></div>
      <section class="online-board" id="online-board" aria-label="即時排名">
        <button type="button" class="online-board__head" id="online-board-toggle" aria-expanded="false"></button>
        <ol class="online-board__list" id="online-board-list"></ol>
      </section>
      <p class="online-toast" id="online-toast" role="status" aria-live="polite" hidden></p>
    `;
    this.countdownEl = document.getElementById('online-countdown');
    this.statusEl = root.querySelector('#online-status');
    this.boardEl = root.querySelector('#online-board');
    this.toggleEl = root.querySelector('#online-board-toggle');
    this.listEl = root.querySelector('#online-board-list');
    this.toastEl = root.querySelector('#online-toast');

    this.toggleEl.onclick = () => {
      this.open = !this.open;
      this._render();
    };
    session.on('change', () => this._render());
    this._render();
  }

  /** 讓 HUD 顯示在上方導覽列的正下方（導覽列在不同螢幕寬度高度不同，用量測的比較準） */
  trackHeader(headerEl) {
    if (!headerEl || !this.root) return;
    const apply = () => {
      const bottom = headerEl.getBoundingClientRect().bottom;
      document.documentElement.style.setProperty('--online-top', `${Math.round(bottom + 8)}px`);
    };
    apply();
    if ('ResizeObserver' in window) new ResizeObserver(apply).observe(headerEl);
    window.addEventListener('resize', apply);
  }

  toast(message, ms = 3200) {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => (this.toastEl.hidden = true), ms);
  }

  _statusHtml(snap, me) {
    switch (snap.phase) {
      case 'lobby':
        return me?.crossed
          ? `<span class="online-pill is-ok">${icon('check')}<span>已過河</span></span><span class="online-hint">等所有人過河，由房主開賽</span>`
          : `<span class="online-pill is-practice">${icon('flag')}<span>練習中</span></span><span class="online-hint">走過溪上的橋到北岸 ➜ 不計分</span>`;
      case 'countdown':
        return `<span class="online-pill is-go">${icon('flag')}<span>準備開賽</span></span>`;
      case 'racing':
        return `<span class="online-pill is-time">${icon('clock')}<strong class="online-clock" id="online-clock">0:00</strong></span><span class="online-hint">可自由切換場景，越後面的場景分數越高</span>`;
      case 'ending':
        return `<span class="online-pill is-time">${icon('clock')}<span>時間到！結算中…</span></span>`;
      case 'finished':
        return `<span class="online-pill is-ok">${icon('trophy')}<span>比賽結束</span></span><button type="button" class="online-link" id="online-open-results">看結果</button>`;
      default:
        return '';
    }
  }

  _render() {
    if (!this.root) return;
    const snap = this.session.snapshot();
    const on = snap.phase !== 'offline' && snap.phase !== 'joining';
    this.root.classList.toggle('is-on', on);
    document.body.classList.toggle('online-travel-locked', on && snap.phase !== 'racing' && snap.phase !== 'finished');
    if (!on) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._lastCountdown = null;
      if (this.countdownEl) this.countdownEl.classList.remove('is-on');
      return;
    }
    const me = snap.players.find((p) => p.isSelf);
    this.statusEl.innerHTML = this._statusHtml(snap, me);
    const resultsBtn = this.statusEl.querySelector('#online-open-results');
    if (resultsBtn) resultsBtn.onclick = () => this.onOpenResults?.();

    // 排行榜：比賽相關階段依分數排名；練習階段只列出名單與過河狀態
    const competing = ['countdown', 'racing', 'ending', 'finished'].includes(snap.phase);
    const rows = [...snap.players].sort((a, b) => (competing ? b.score - a.score : 0) || (a.isHost ? -1 : b.isHost ? 1 : 0));
    let rank = 0;
    let prev = null;
    const ranks = new Map();
    rows.forEach((p, i) => {
      if (p.score !== prev) rank = i + 1;
      prev = p.score;
      ranks.set(p.id, rank);
    });
    const mineRank = me ? ranks.get(me.id) : 0;
    this.listEl.innerHTML = rows
      .map((p) => {
        const right = competing ? `<strong class="online-score">${p.score}</strong>` : `<span class="online-tag ${p.crossed ? 'is-ok' : ''}">${p.crossed ? '已過河' : '練習中'}</span>`;
        const lead = competing ? `<span class="online-rank">${ranks.get(p.id)}</span>` : `<span class="online-rank">${p.isHost ? icon('crown') : ''}</span>`;
        return `<li class="online-row${p.isSelf ? ' is-self' : ''}${p.left ? ' is-left' : ''}">${lead}<span class="online-name">${esc(p.name)}${p.isSelf ? '（你）' : ''}${p.left ? '（離線）' : ''}</span>${right}</li>`;
      })
      .join('');

    const summary = competing
      ? `${icon('trophy')}<span>第 ${mineRank} 名</span><strong>${me?.score ?? 0} 分</strong>`
      : `${icon('users')}<span>${snap.players.length}/${snap.maxPlayers} 位玩家</span>`;
    this.toggleEl.innerHTML = `${summary}<span class="online-chevron">${icon('chevronDown')}</span>`;
    this.toggleEl.setAttribute('aria-expanded', String(this.open));
    this.boardEl.classList.toggle('is-open', this.open);

    if (!this._raf) this._tick();
  }

  /** 時鐘與倒數用 requestAnimationFrame 更新（只改文字，不重畫整個 HUD） */
  _tick = () => {
    const snap = this.session;
    const clock = document.getElementById('online-clock');
    if (clock) clock.textContent = formatClock(snap.remainingMs / 1000);
    const cd = this.countdownEl;
    if (cd) {
      if (snap.phase === 'countdown') {
        const n = Math.max(1, Math.ceil(snap.countdownMs / 1000));
        if (snap.countdownMs > 0 && this._lastCountdown !== n) {
          this._lastCountdown = n;
          cd.classList.remove('is-on');
          void cd.offsetWidth; // 重新觸發動畫
          cd.textContent = String(n);
          cd.classList.add('is-on');
        }
      } else if (snap.phase === 'racing' && this._lastCountdown !== 0) {
        this._lastCountdown = 0;
        cd.classList.remove('is-on');
        void cd.offsetWidth;
        cd.textContent = '開始！';
        cd.classList.add('is-on', 'is-go');
        setTimeout(() => cd.classList.remove('is-on', 'is-go'), 900);
      } else if (snap.phase !== 'racing') {
        cd.classList.remove('is-on');
      }
    }
    // 重新讀 phase：離線之後停止更新
    if (snap.active || snap.phase === 'countdown') this._raf = requestAnimationFrame(this._tick);
    else this._raf = 0;
  };
}
