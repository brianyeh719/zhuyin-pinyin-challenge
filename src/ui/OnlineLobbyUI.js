import { ONLINE_CONFIG } from '../data/onlineConfig.js';
import { getSkin } from '../data/skinCatalog.js';
import { getPet } from '../data/petCatalog.js';
import { CODE_ZHUYIN, CODE_LETTERS, CODE_GROUPS, normalizeRoomCode, buildInviteUrl } from '../network/roomCode.js';
import { formatClock } from '../network/raceScoring.js';
import { soundEngine } from '../audio/soundEngine.js';
import { icon } from './icons.js';

const NAME_KEY = 'zhuyin_online_name_v1';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (id) => document.getElementById(id);

const ZONE_RULES = [
  ['九份學堂', ONLINE_CONFIG.zoneWeights.learning],
  ['夜市雙拼街', ONLINE_CONFIG.zoneWeights.nightmarket],
  ['過年圍爐', ONLINE_CONFIG.zoneWeights.reunion],
];

/**
 * 線上模式的彈窗：建立／加入房間（用注音＋英文房號）、房間大廳（玩家名單、房主設定時間並開賽）、結算排名。
 * 彈窗外殼沿用 QuizUI 的 _openModalHtml / closeModal（和商店、圍爐同一套），
 * 其餘只透過 RoomSession 的公開方法與 snapshot 運作，不認識 3D 引擎或網路細節。
 */
export class OnlineLobbyUI {
  /**
   * @param {{ quizUI, session: import('../network/RoomSession.js').RoomSession,
   *   getProfile: () => { skin: string, pet: string }, onEntered?: () => void }} opts
   */
  constructor({ quizUI, session, getProfile, onEntered }) {
    this.quizUI = quizUI;
    this.session = session;
    this.getProfile = getProfile;
    this.onEntered = onEntered;
    this.codeChars = [];
    this.busy = false;
    this.message = { text: '', kind: '' };
    this.leaveArmed = false;
    this.lastGranted = null; // { reward, balance } 最近一場比賽實際發出的獎勵
    session.on('change', () => this._refresh());
  }

  /* ------------------------------ 進入點 ------------------------------ */

  /** 依目前階段開啟對應的畫面；prefillCode 用於「邀請連結」進來的情況 */
  open({ prefillCode } = {}) {
    if (prefillCode) {
      const norm = normalizeRoomCode(prefillCode);
      this.codeChars = norm ? [...norm.replace(/-/g, '')] : [];
    }
    this._render();
  }

  /** 結算排名；granted 是這場實際入帳的積分（已領過就是 0） */
  openResults(granted) {
    this.lastGranted = granted ?? this.lastGranted;
    this.quizUI.closeModal();
    this._render();
  }

  isOpen() {
    return !!$('online-panel');
  }

  _refresh() {
    if (this.isOpen()) this._render();
  }

  _view() {
    const { phase } = this.session;
    if (phase === 'offline' || phase === 'joining') return 'menu';
    if (phase === 'finished') return 'results';
    return 'room';
  }

  _render() {
    const view = this._view();
    // 正在輸入自訂時間時不要重畫，避免打字被打斷
    if (view === 'room' && document.activeElement?.id === 'online-custom') return;
    const html = { menu: () => this._menuHtml(), room: () => this._roomHtml(), results: () => this._resultsHtml() }[view]();
    this.quizUI._openModalHtml(html);
    $('btn-close-modal').onclick = () => {
      soundEngine.playClick();
      this.quizUI.closeModal();
    };
    ({ menu: () => this._bindMenu(), room: () => this._bindRoom(), results: () => this._bindResults() })[view]();
  }

  _header(eyebrow, title, sub) {
    return `
      <div class="quiz-header">
        <div class="header-title-group">
          <div class="header-eyebrow"><span>${eyebrow}</span><span class="tabular-count">最多 ${ONLINE_CONFIG.maxPlayers} 人</span></div>
          <h2 id="modal-title">${title}</h2>
          ${sub ? `<p class="sub-focus">${sub}</p>` : ''}
        </div>
        <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
      </div>`;
  }

  _setMessage(text, kind = '') {
    this.message = { text, kind };
    const el = $('online-msg');
    if (el) {
      el.textContent = text;
      el.className = `online-msg ${kind}`;
    }
  }

  _msgHtml() {
    return `<p class="online-msg ${this.message.kind}" id="online-msg" role="status" aria-live="polite">${esc(this.message.text)}</p>`;
  }

  /* ------------------------------ 建立／加入 ------------------------------ */

  _menuHtml() {
    const savedName = (() => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } })();
    const name = $('online-name')?.value ?? savedName ?? `玩家${Math.floor(10 + Math.random() * 90)}`;
    const connecting = this.session.phase === 'joining' || this.busy;
    return `
      <div class="quiz-card online-card" id="online-panel" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${this._header('線上對戰', '和朋友一起比賽', '不需要註冊，也沒有伺服器；用房號就能連線，直接在瀏覽器之間傳送資料。')}
        <div class="online-body">
          <label class="online-field">
            <span>你的暱稱</span>
            <input id="online-name" class="online-input" type="text" maxlength="${ONLINE_CONFIG.maxNameLength}" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(name || `玩家${Math.floor(10 + Math.random() * 90)}`)}" ${connecting ? 'disabled' : ''} />
          </label>

          <button type="button" class="primary-btn online-create" id="online-create" ${connecting ? 'disabled' : ''}>${icon('users')}<span>建立房間（我是房主）</span></button>

          <div class="online-or"><span>或輸入朋友給你的房號加入</span></div>

          <div class="online-code" id="online-code" role="group" aria-label="房號，三組注音加英文字母"></div>
          <div class="online-palette" id="online-palette" ${connecting ? 'inert' : ''}></div>
          <div class="online-code-actions">
            <button type="button" class="secondary-btn compact" id="online-paste" ${connecting ? 'disabled' : ''}>${icon('copy')}<span>貼上房號</span></button>
            <button type="button" class="secondary-btn compact" id="online-clear" ${connecting ? 'disabled' : ''}>${icon('reset')}<span>清除</span></button>
          </div>

          <button type="button" class="primary-btn" id="online-join" disabled>${connecting ? '連線中…' : '加入房間'}</button>
          ${connecting ? '<button type="button" class="secondary-btn" id="online-cancel">取消</button>' : ''}
          ${this._msgHtml()}
        </div>
      </div>`;
  }

  _paintCode() {
    const cells = $('online-code');
    if (!cells) return;
    let html = '';
    for (let g = 0; g < CODE_GROUPS; g++) {
      html += `${g ? '<span class="code-dash" aria-hidden="true">-</span>' : ''}<span class="code-group">`;
      for (let c = 0; c < 2; c++) {
        const i = g * 2 + c;
        const ch = this.codeChars[i];
        html += `<span class="code-cell ${c === 0 ? 'is-zy' : 'is-en'}${ch ? ' is-filled' : ''}${i === this.codeChars.length ? ' is-next' : ''}">${ch || ''}</span>`;
      }
      html += '</span>';
    }
    cells.innerHTML = html;

    const full = this.codeChars.length >= CODE_GROUPS * 2;
    const nextIsZhuyin = this.codeChars.length % 2 === 0;
    const keys = full ? [] : nextIsZhuyin ? CODE_ZHUYIN : CODE_LETTERS;
    const palette = $('online-palette');
    palette.className = `online-palette ${nextIsZhuyin ? 'is-zy' : 'is-en'}`;
    palette.innerHTML = full
      ? '<p class="online-palette__done">房號輸入完成，按「加入房間」。</p>'
      : `<p class="online-palette__label">${nextIsZhuyin ? '點選注音' : '點選英文字母'}（第 ${Math.floor(this.codeChars.length / 2) + 1} 組）</p>
         <div class="online-keys">${keys.map((k) => `<button type="button" class="online-key" data-k="${k}">${k}</button>`).join('')}
         <button type="button" class="online-key is-back" data-back="1" aria-label="倒退一格" ${this.codeChars.length ? '' : 'disabled'}>${icon('backspace')}</button></div>`;
    palette.querySelectorAll('.online-key[data-k]').forEach((b) => {
      b.onclick = () => this._pushChar(b.dataset.k);
    });
    palette.querySelector('[data-back]')?.addEventListener('click', () => {
      soundEngine.playClick();
      this.codeChars.pop();
      this._paintCode();
    });
    const join = $('online-join');
    if (join && this.session.phase !== 'joining' && !this.busy) join.disabled = !full;
  }

  _pushChar(ch) {
    if (this.codeChars.length >= CODE_GROUPS * 2) return;
    soundEngine.playClick();
    this.codeChars.push(ch);
    this._paintCode();
  }

  _setCodeFromText(text) {
    const norm = normalizeRoomCode(text);
    if (!norm) return false;
    this.codeChars = [...norm.replace(/-/g, '')];
    this._paintCode();
    return true;
  }

  _bindMenu() {
    this._paintCode();
    const nameInput = $('online-name');
    nameInput?.addEventListener('change', () => this._saveName());

    $('online-create').onclick = () => this._enter('host');
    $('online-join').onclick = () => this._enter('join');
    $('online-clear').onclick = () => {
      soundEngine.playClick();
      this.codeChars = [];
      this._setMessage('');
      this._paintCode();
    };
    $('online-paste').onclick = async () => {
      soundEngine.playClick();
      try {
        const text = await navigator.clipboard.readText();
        if (!this._setCodeFromText(text)) this._setMessage('剪貼簿裡沒有看到房號（格式像 ㄅA-ㄇK-ㄕP）。', 'is-error');
        else this._setMessage('');
      } catch {
        this._setMessage('這個瀏覽器不允許讀取剪貼簿，請直接點選下面的按鍵輸入。', 'is-error');
      }
    };
    const cancel = $('online-cancel');
    if (cancel) {
      cancel.onclick = () => {
        soundEngine.playClick();
        this.session.leave('cancelled');
      };
    }
  }

  _name() {
    const raw = $('online-name')?.value ?? '';
    return raw.trim().slice(0, ONLINE_CONFIG.maxNameLength) || `玩家${Math.floor(10 + Math.random() * 90)}`;
  }

  _saveName() {
    try { localStorage.setItem(NAME_KEY, this._name()); } catch { /* 忽略 */ }
  }

  async _enter(mode) {
    if (this.busy) return;
    this._saveName();
    const profile = { name: this._name(), ...this.getProfile() };
    this.busy = true;
    this._setMessage(mode === 'host' ? '正在建立房間…' : '正在尋找房間…第一次連線可能要幾秒鐘。', 'is-info');
    $('online-create').disabled = true;
    $('online-join').disabled = true;
    try {
      const code = mode === 'host'
        ? await this.session.host({ profile })
        : await this.session.join({ profile, code: this.codeChars.join('') });
      soundEngine.playPortal();
      this.busy = false;
      this._setMessage('');
      this.onEntered?.(code, mode);
    } catch (err) {
      this.busy = false;
      if (err?.code === 'cancelled') {
        this._setMessage('');
      } else {
        soundEngine.playWrong();
        this._setMessage(err?.message || '連線失敗，請稍後再試。', 'is-error');
      }
      this._render();
    }
  }

  /* ------------------------------ 房間大廳 ------------------------------ */

  _playerRow(p, snap) {
    const skin = getSkin(p.skin);
    const pet = getPet(p.pet);
    const inLobby = snap.phase === 'lobby';
    const competing = snap.phase !== 'lobby';
    const status = competing
      ? `<strong class="online-score">${p.score}</strong>`
      : `<span class="online-tag ${p.crossed ? 'is-ok' : ''}">${p.crossed ? `${icon('check')}已過河` : '練習中'}</span>`;
    const kick = snap.isHost && inLobby && !p.isSelf
      ? `<button type="button" class="online-kick" data-kick="${p.id}" aria-label="請 ${esc(p.name)} 離開">${icon('close')}</button>` : '';
    return `
      <li class="online-player${p.isSelf ? ' is-self' : ''}${p.left ? ' is-left' : ''}">
        <span class="online-avatar" aria-hidden="true">${skin?.emoji || '🙂'}<small>${pet?.emoji || ''}</small></span>
        <span class="online-player__name">${esc(p.name)}${p.isSelf ? '（你）' : ''}${p.isHost ? `<span class="online-crown" title="房主">${icon('crown')}</span>` : ''}${p.left ? '（離線）' : ''}</span>
        ${status}${kick}
      </li>`;
  }

  _roomHtml() {
    const snap = this.session.snapshot();
    const crossedCount = snap.players.filter((p) => p.crossed).length;
    const lobby = snap.phase === 'lobby';
    const mins = (snap.duration / 60);
    const minsText = Number.isInteger(mins) ? `${mins}` : mins.toFixed(1);

    let control = '';
    if (lobby && snap.isHost) {
      const chips = ONLINE_CONFIG.durationOptions
        .map((s) => `<button type="button" class="online-chip${Math.abs(snap.duration - s) < 0.01 ? ' is-active' : ''}" data-sec="${s}">${s / 60} 分鐘</button>`)
        .join('');
      const blocker = snap.startBlocker;
      const label = blocker === 'need-players' ? `至少需要 ${ONLINE_CONFIG.minPlayersToStart} 位玩家`
        : blocker === 'not-all-crossed' ? `等待所有人過河（${crossedCount}/${snap.players.length}）`
        : '開始比賽';
      control = `
        <div class="online-section">
          <div class="online-section__title">${icon('clock')}<span>比賽時間（房主設定）</span></div>
          <div class="online-chips" id="online-chips">${chips}</div>
          <label class="online-custom">自訂 <input id="online-custom" type="number" inputmode="decimal" min="${ONLINE_CONFIG.minDuration / 60}" max="${ONLINE_CONFIG.maxDuration / 60}" step="0.5" value="${minsText}" /> 分鐘</label>
        </div>
        <button type="button" class="primary-btn" id="online-start" ${blocker ? 'disabled' : ''}>${icon('flag')}<span>${label}</span></button>`;
    } else if (lobby) {
      control = `<p class="online-wait">${icon('clock')}<span>比賽時間 ${minsText} 分鐘 · ${snap.allCrossed ? '等房主按下開始' : '先走過橋到北岸，等大家都過河'}</span></p>`;
    } else {
      control = `<p class="online-wait">${icon('flag')}<span>${snap.phase === 'ending' ? '時間到，正在結算…' : '比賽進行中，加油！'}</span></p>`;
    }

    const leaveLabel = this.leaveArmed ? '再按一次確定離開' : '離開房間';
    return `
      <div class="quiz-card online-card" id="online-panel" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${this._header('房間', `<span class="online-roomcode" id="online-roomcode">${esc(snap.code)}</span>`, lobby ? '把房號或邀請連結傳給朋友，最多 5 人一起玩。' : '')}
        <div class="online-body">
          ${lobby ? `
          <div class="online-share">
            <button type="button" class="secondary-btn compact" id="online-copy">${icon('copy')}<span>複製房號</span></button>
            <button type="button" class="secondary-btn compact" id="online-share">${icon('link')}<span>分享邀請連結</span></button>
          </div>` : ''}
          <ul class="online-players" aria-label="房間內的玩家">${snap.players.map((p) => this._playerRow(p, snap)).join('')}</ul>
          ${control}
          ${lobby ? `
          <details class="online-rules">
            <summary>比賽規則</summary>
            <ul>
              <li>先走過溪上的橋到北岸；全員過河前都是練習，<strong>不計分</strong>，也不能切換場景。</li>
              <li>房主開賽後可自由切換三個場景，答對得分：${ZONE_RULES.map(([n, w]) => `${n} ×${w}`).join('、')}，連續答對還有加成。</li>
              <li>時間到依分數排名，發放遊戲積分（第 1 名 ${ONLINE_CONFIG.rewards[0]}、第 2 名 ${ONLINE_CONFIG.rewards[1]}…），可到商店買角色與寵物。</li>
            </ul>
          </details>` : ''}
          ${this._msgHtml()}
          <button type="button" class="secondary-btn online-leave${this.leaveArmed ? ' is-armed' : ''}" id="online-leave">${icon('logout')}<span>${leaveLabel}</span></button>
        </div>
      </div>`;
  }

  _bindRoom() {
    const snap = this.session.snapshot();
    $('online-copy')?.addEventListener('click', async () => {
      soundEngine.playClick();
      this._setMessage((await this._copy(snap.code)) ? '房號已複製。' : '無法自動複製，請手動記下房號。', 'is-info');
    });
    $('online-share')?.addEventListener('click', async () => {
      soundEngine.playClick();
      const url = buildInviteUrl(snap.code);
      try {
        if (navigator.share) {
          await navigator.share({ title: '注音拼音挑戰', text: `來玩注音拼音挑戰！房號 ${snap.code}`, url });
          return;
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
      this._setMessage((await this._copy(url)) ? '邀請連結已複製，貼給朋友就能加入。' : '無法自動複製連結。', 'is-info');
    });
    document.querySelectorAll('#online-chips [data-sec]').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playClick();
        this.session.setDuration(Number(btn.dataset.sec));
      };
    });
    $('online-custom')?.addEventListener('change', (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v) && v > 0) this.session.setDuration(v * 60);
      this._render();
    });
    $('online-start')?.addEventListener('click', () => {
      soundEngine.playClick();
      const res = this.session.start();
      if (!res.ok) this._setMessage('還不能開始比賽。', 'is-error');
    });
    document.querySelectorAll('[data-kick]').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playClick();
        this.session.kick(btn.dataset.kick);
      };
    });
    $('online-leave').onclick = () => {
      soundEngine.playClick();
      const needConfirm = this.session.phase !== 'lobby';
      if (needConfirm && !this.leaveArmed) {
        this.leaveArmed = true;
        this._render();
        setTimeout(() => { this.leaveArmed = false; if (this.isOpen() && this._view() === 'room') this._render(); }, 3000);
        return;
      }
      this.leaveArmed = false;
      this.session.leave();
      this.quizUI.closeModal();
    };
  }

  async _copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  /* ------------------------------ 結算 ------------------------------ */

  _resultsHtml() {
    const snap = this.session.snapshot();
    const ranking = snap.results || [];
    const mine = ranking.find((r) => r.id === snap.selfId);
    const medal = (rank) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[rank] || `<span class="online-rank-num">${rank}</span>`);
    const rows = ranking
      .map((r) => `
        <li class="online-podium__row rank-${Math.min(r.rank, 4)}${r.id === snap.selfId ? ' is-self' : ''}${r.left ? ' is-left' : ''}">
          <span class="online-medal" aria-label="第 ${r.rank} 名">${medal(r.rank)}</span>
          <span class="online-podium__name">${esc(r.name)}${r.id === snap.selfId ? '（你）' : ''}${r.left ? '（中途離線）' : ''}<small>答對 ${r.correct} 題</small></span>
          <span class="online-podium__score"><strong>${r.score}</strong><small>分</small></span>
          <span class="online-reward${r.reward ? '' : ' is-none'}">${r.reward ? `+${r.reward}` : '—'}</span>
        </li>`)
      .join('');
    const granted = this.lastGranted;
    let rewardLine = '';
    if (mine?.reward && granted?.reward) {
      rewardLine = `<p class="online-reward-line">${icon('coins')}<span>你獲得 <strong>+${granted.reward}</strong> 遊戲積分，已存入錢包（目前共 ${granted.balance} 積分），可以到商店買角色或寵物。</span></p>`;
    } else if (mine?.reward) {
      rewardLine = `<p class="online-reward-line">${icon('coins')}<span>這場的獎勵 ${mine.reward} 積分已經領取過了。</span></p>`;
    } else if (ranking.length < ONLINE_CONFIG.minPlayersToStart) {
      rewardLine = '<p class="online-reward-line is-muted"><span>參賽人數不足，這場沒有獎勵。</span></p>';
    } else {
      rewardLine = '<p class="online-reward-line is-muted"><span>這場沒有得分，所以沒有獎勵。下一場加油！</span></p>';
    }
    return `
      <div class="quiz-card online-card online-results" id="online-panel" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${this._header('比賽結束', '最終排名', `比賽時間 ${formatClock(snap.duration)}`)}
        <div class="online-body">
          <div class="online-podium__head" aria-hidden="true"><span></span><span>玩家</span><span>得分</span><span>獎勵</span></div>
          <ol class="online-podium">${rows}</ol>
          ${rewardLine}
          <div class="online-result-actions">
            ${snap.isHost
              ? `<button type="button" class="primary-btn" id="online-rematch">${icon('reset')}<span>再來一局</span></button>`
              : `<p class="online-wait">${icon('clock')}<span>等房主決定要不要再來一局</span></p>`}
            <button type="button" class="secondary-btn" id="online-stay">${icon('check')}<span>先看看場景</span></button>
            <button type="button" class="secondary-btn" id="online-leave">${icon('logout')}<span>離開房間</span></button>
          </div>
        </div>
      </div>`;
  }

  _bindResults() {
    $('online-rematch')?.addEventListener('click', () => {
      soundEngine.playClick();
      this.session.rematch();
    });
    $('online-stay')?.addEventListener('click', () => {
      soundEngine.playClick();
      this.quizUI.closeModal();
    });
    $('online-leave')?.addEventListener('click', () => {
      soundEngine.playClick();
      this.session.leave();
      this.quizUI.closeModal();
    });
  }
}
