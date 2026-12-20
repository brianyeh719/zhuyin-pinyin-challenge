import { createRoomCode } from '../network/MultiplayerSession.js';

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

/** DOM-only online room and scoreboard UI; connection policy remains in MultiplayerSession. */
export class OnlineLobbyUI {
  constructor({ session, onModalToggle }) {
    this.session = session;
    this.onModalToggle = onModalToggle;
    this.root = document.getElementById('online-root');
    this.hud = document.getElementById('online-status');
    this.opened = false;
    this.lastMessage = '';
    this.session.addEventListener('change', (event) => this._onChange(event.detail));
    this.session.addEventListener('notice', (event) => this._notice(event.detail.message));
    this.session.addEventListener('finished', (event) => this.showResults(event.detail.ranking));
    this._ticker = setInterval(() => this._refreshTimer(), 500);
  }

  open() {
    this.opened = true;
    this.root.classList.remove('hidden');
    this.onModalToggle?.(true);
    if (this.session.connected) this.renderLobby();
    else this.renderEntry();
  }

  close() {
    this.opened = false;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    this.onModalToggle?.(false);
  }

  _onChange(state) {
    this.renderHud(state);
    if (this.opened && state.phase !== 'finished') {
      if (state.phase === 'offline') this.renderEntry();
      else this.renderLobby();
    }
  }

  renderEntry() {
    this.root.innerHTML = `
      <div class="online-backdrop"><section class="online-card" role="dialog" aria-modal="true" aria-labelledby="online-title">
        <button class="online-close" aria-label="關閉">×</button>
        <p class="online-kicker">WebRTC 點對點連線 · 最多 5 人</p>
        <h2 id="online-title">線上注音競賽</h2>
        <p class="online-help">建立房間後把「注音＋英文」房號傳給同學。連線成功後，彼此可看見角色與寵物。</p>
        <label class="online-field">顯示名稱<input id="online-name" maxlength="10" placeholder="例如：小安" value="${esc(localStorage.getItem('zhuyin_online_name') || '')}" /></label>
        <div class="online-entry-actions">
          <button class="primary-btn" id="online-create">建立房間</button>
          <span>或</span>
          <input id="online-room" aria-label="房號" placeholder="ㄅA-ㄇK-ㄕP" autocapitalize="characters" />
          <button class="secondary-pill" id="online-join">加入房間</button>
        </div>
        <p class="online-note">連線資料直接在玩家瀏覽器間傳輸；首次連線需要網路與 HTTPS。</p>
        <p id="online-message" class="online-message" role="status">${esc(this.lastMessage)}</p>
      </section></div>`;
    this.root.querySelector('.online-close').onclick = () => this.close();
    this.root.querySelector('#online-create').onclick = async () => {
      const name = this._name();
      const button = this.root.querySelector('#online-create');
      button.disabled = true; button.textContent = '建立中…';
      try { await this.session.host({ roomCode: createRoomCode(), name }); this.renderLobby(); }
      catch (error) { this._notice(error.message || '無法建立房間。'); button.disabled = false; button.textContent = '建立房間'; }
    };
    this.root.querySelector('#online-join').onclick = async () => {
      const roomCode = this.root.querySelector('#online-room').value;
      const button = this.root.querySelector('#online-join');
      button.disabled = true; button.textContent = '連線中…';
      try { await this.session.join({ roomCode, name: this._name() }); }
      catch (error) { this._notice(error.message || '無法加入房間。'); button.disabled = false; button.textContent = '加入房間'; }
    };
  }

  _name() {
    const value = this.root.querySelector('#online-name')?.value || '';
    localStorage.setItem('zhuyin_online_name', value);
    return value;
  }

  renderLobby() {
    const state = this.session._snapshot();
    const isHost = this.session.isHost;
    const ready = state.phase === 'ready';
    const status = state.phase === 'practice'
      ? '先在九份學堂過河；所有人都到對岸後，由房主開始。'
      : ready
        ? '全員已過河，房主可以設定時間並開始比賽。'
        : state.phase === 'running' ? '比賽進行中！各場景的答題分數會即時排行。' : '本局已結束。';
    this.root.innerHTML = `
      <div class="online-backdrop"><section class="online-card online-lobby-card" role="dialog" aria-modal="true" aria-labelledby="online-title">
        <button class="online-close" aria-label="關閉">×</button>
        <p class="online-kicker">${isHost ? '你是房主' : '已加入房間'}</p>
        <h2 id="online-title">房號 <strong class="room-code">${esc(state.roomCode)}</strong></h2>
        <div class="online-room-actions"><button class="secondary-pill" id="online-copy">複製房號</button><span>${state.players.length}/5 位玩家</span></div>
        <p class="online-phase">${status}</p>
        ${(ready || state.phase === 'running') ? '<p class="online-note">場景倍率：九份學堂 1× · 夜市雙拼街 2× · 過年圍爐 3×</p>' : ''}
        <ol class="online-player-list">${state.players.map((p) => `<li><span>${esc(p.name)}${p.host ? ' · 房主' : ''}</span><b>${p.crossed ? '已過河' : p.zone === 'learning' ? '練習中' : '等待中'}</b><em>${p.score} 分</em></li>`).join('')}</ol>
        ${isHost && ready ? `<label class="online-field duration-field">比賽時間<select id="online-duration"><option value="60">1 分鐘</option><option value="120" selected>2 分鐘</option><option value="180">3 分鐘</option><option value="300">5 分鐘</option></select></label><button class="primary-btn" id="online-start">開始比賽</button>` : ''}
        ${state.phase === 'running' ? '<p class="online-note">可關閉此面板繼續作答；上方排行榜會持續更新。</p>' : ''}
        <button class="online-leave" id="online-leave">離開線上房間</button>
        <p id="online-message" class="online-message" role="status">${esc(this.lastMessage)}</p>
      </section></div>`;
    this.root.querySelector('.online-close').onclick = () => this.close();
    this.root.querySelector('#online-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(state.roomCode); this._notice('房號已複製。'); }
      catch { this._notice(`請手動複製：${state.roomCode}`); }
    };
    this.root.querySelector('#online-start')?.addEventListener('click', () => this.session.start(this.root.querySelector('#online-duration').value));
    this.root.querySelector('#online-leave').onclick = () => { this.session.leave(); this.close(); };
  }

  showResults(ranking) {
    this.opened = true;
    this.root.classList.remove('hidden');
    this.onModalToggle?.(true);
    this.root.innerHTML = `
      <div class="online-backdrop"><section class="online-card online-results-card" role="dialog" aria-modal="true" aria-labelledby="online-title">
        <p class="online-kicker">時間到</p><h2 id="online-title">本局最終排名</h2>
        <ol class="online-ranking">${ranking.map((p) => `<li class="rank-${p.rank}"><strong>${p.rank}</strong><span>${esc(p.name)}${p.id === this.session.localId ? '（你）' : ''}</span><b>${p.score} 分</b><em>+${p.reward} 積分</em></li>`).join('')}</ol>
        <p class="online-note">名次獎勵已加入各自原本的遊戲積分，可用於購買角色與寵物。</p>
        <button class="primary-btn" id="online-results-close">回到遊戲</button>
      </section></div>`;
    this.root.querySelector('#online-results-close').onclick = () => this.close();
  }

  renderHud(state) {
    if (!this.hud) return;
    if (!state || state.phase === 'offline') { this.hud.classList.add('hidden'); this.hud.innerHTML = ''; return; }
    const ordered = [...state.players].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
    this.hud.classList.remove('hidden');
    this.hud.innerHTML = `<div class="online-hud-head"><span>線上 ${state.players.length}/5</span><b id="online-countdown">${state.phase === 'running' ? this._timeText(state.endsAt) : state.phase === 'ready' ? '等待房主開始' : '練習：全員過河'}</b></div>${ordered.map((p, i) => `<div class="online-hud-player ${p.id === this.session.localId ? 'is-me' : ''}"><span>${i + 1}. ${esc(p.name)}</span><strong>${p.score}</strong></div>`).join('')}`;
  }

  _refreshTimer() {
    if (this.session.phase !== 'running') return;
    const el = document.getElementById('online-countdown');
    if (el) el.textContent = this._timeText(this.session.endsAt);
  }
  _timeText(endsAt) {
    const total = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }
  _notice(message) {
    this.lastMessage = message || '';
    const el = this.root.querySelector('#online-message');
    if (el) el.textContent = message || '';
  }
}
