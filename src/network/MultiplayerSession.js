import Peer from 'peerjs';

const MAX_PLAYERS = 5;
const ROOM_ZHUYIN = ['ㄅ', 'ㄆ', 'ㄇ', 'ㄈ', 'ㄉ', 'ㄊ', 'ㄋ', 'ㄌ', 'ㄍ', 'ㄎ', 'ㄏ', 'ㄐ', 'ㄑ', 'ㄒ', 'ㄓ', 'ㄔ', 'ㄕ', 'ㄖ'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const REWARDS = [300, 220, 160, 100, 60];
const ZONE_MULTIPLIERS = { learning: 1, nightmarket: 2, reunion: 3 };

const normalizeName = (name) => String(name || '注音同學').trim().slice(0, 10) || '注音同學';
const clone = (value) => JSON.parse(JSON.stringify(value));

export function createRoomCode() {
  const pair = () => `${ROOM_ZHUYIN[Math.floor(Math.random() * ROOM_ZHUYIN.length)]}${LETTERS[Math.floor(Math.random() * LETTERS.length)]}`;
  return `${pair()}-${pair()}-${pair()}`;
}

function roomPeerId(roomCode) {
  // Peer IDs are ASCII-only on some public PeerServers; the displayed room code stays 注音 + English.
  const compact = roomCode.replace(/[^\u3100-\u312fA-Z]/g, '');
  return `zhuyin-room-${[...compact].map((char) => char.codePointAt(0).toString(36)).join('-')}`;
}

/**
 * Host-star WebRTC room. The public PeerJS service is used only for rendezvous;
 * game data moves through browser-to-browser data channels and is never persisted.
 */
export class MultiplayerSession extends EventTarget {
  constructor() {
    super();
    this.peer = null;
    this.hostConnection = null;
    this.connections = new Map();
    this.isHost = false;
    this.roomCode = null;
    this.localId = null;
    this.localProfile = null;
    this.players = new Map();
    this.phase = 'offline'; // offline | practice | ready | running | finished
    this.duration = 120;
    this.endsAt = 0;
    this._lastSent = 0;
    this._finishTimer = null;
  }

  get connected() { return this.phase !== 'offline'; }
  get canTravel() { return this.phase === 'running'; }
  get playerCount() { return this.players.size; }
  get allCrossed() {
    return this.players.size > 0 && [...this.players.values()].every((player) => player.crossed);
  }

  _emit(type, detail = {}) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  _snapshot() {
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      duration: this.duration,
      endsAt: this.endsAt,
      hostId: this.isHost ? this.localId : this.hostId,
      players: [...this.players.values()],
    };
  }
  _changed() { this._emit('change', this._snapshot()); }
  _send(connection, message) { if (connection?.open) connection.send(message); }
  _broadcast(message) { this.connections.forEach((connection) => this._send(connection, message)); }

  async host({ roomCode = createRoomCode(), name }) {
    this._reset();
    this.isHost = true;
    this.roomCode = roomCode.toUpperCase();
    this.localProfile = { name: normalizeName(name) };
    this.localId = roomPeerId(this.roomCode);
    await this._openPeer(this.localId);
    this.players.set(this.localId, this._newPlayer(this.localId, this.localProfile, true));
    this.phase = 'practice';
    this._changed();
    this.peer.on('connection', (connection) => this._accept(connection));
    return this.roomCode;
  }

  async join({ roomCode, name }) {
    this._reset();
    this.roomCode = String(roomCode || '').trim().toUpperCase();
    if (!this.roomCode) throw new Error('請輸入房號。');
    this.localProfile = { name: normalizeName(name) };
    await this._openPeer();
    const connection = this.peer.connect(roomPeerId(this.roomCode), { reliable: true });
    this.hostConnection = connection;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('找不到這個房間，請確認房號或請房主先建立。')), 12000);
      connection.on('open', () => { clearTimeout(timer); resolve(); });
      connection.on('error', (error) => { clearTimeout(timer); reject(error); });
    });
    this.localId = this.peer.id;
    this._wire(connection, false);
    this._send(connection, { type: 'hello', profile: this.localProfile });
  }

  _openPeer(id) {
    return new Promise((resolve, reject) => {
      this.peer = id ? new Peer(id) : new Peer();
      const timer = setTimeout(() => reject(new Error('連線服務沒有回應，請稍後再試。')), 12000);
      this.peer.once('open', () => { clearTimeout(timer); resolve(); });
      this.peer.once('error', (error) => { clearTimeout(timer); reject(error); });
      this.peer.on('disconnected', () => this._emit('notice', { message: '訊號連線暫時中斷，正在嘗試恢復。' }));
    });
  }

  _accept(connection) {
    if (this.playerCount >= MAX_PLAYERS) {
      connection.on('open', () => this._send(connection, { type: 'room-full' }));
      return;
    }
    connection.on('open', () => this._wire(connection, true));
  }

  _wire(connection, hostSide) {
    connection.on('data', (message) => this._receive(connection, message, hostSide));
    connection.on('close', () => {
      if (hostSide) this._removeRemote(connection.peer);
      else this.leave('房主已離開房間。');
    });
    connection.on('error', () => {
      if (!hostSide) this.leave('連線中斷。');
    });
  }

  _newPlayer(id, profile, host = false) {
    return { id, name: normalizeName(profile.name), host, zone: 'learning', x: 0, z: 11.5, yaw: Math.PI, moving: false, skin: 'boy', pet: 'crab', crossed: false, score: 0, joinedAt: Date.now() };
  }

  _receive(connection, message, hostSide) {
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'room-full') { this.leave('房間已滿（最多 5 人）。'); return; }
    if (hostSide) this._receiveHost(connection, message);
    else this._receiveGuest(message);
  }

  _receiveHost(connection, message) {
    const id = connection.peer;
    if (message.type === 'hello') {
      if (this.players.has(id)) return;
      if (this.phase === 'running' || this.phase === 'finished') {
        this._send(connection, { type: 'room-locked' }); connection.close(); return;
      }
      if (this.playerCount >= MAX_PLAYERS) { this._send(connection, { type: 'room-full' }); connection.close(); return; }
      const player = this._newPlayer(id, message.profile);
      this.players.set(id, player);
      this.connections.set(id, connection);
      this._send(connection, { type: 'snapshot', state: this._snapshot(), localId: id });
      this._broadcast({ type: 'player-upsert', player });
      this._changed();
      return;
    }
    if (!this.players.has(id)) return;
    if (message.type === 'state') {
      this._applyState(id, message.state);
      this._broadcast({ type: 'player-upsert', player: this.players.get(id) });
      this._changed();
    }
    if (message.type === 'correct' && this.phase === 'running') {
      const base = Math.max(1, Math.min(500, Number(message.base) || 0));
      const zone = ZONE_MULTIPLIERS[message.zone] ? message.zone : 'learning';
      this.players.get(id).score += Math.round(base * ZONE_MULTIPLIERS[zone]);
      this._broadcast({ type: 'score', id, score: this.players.get(id).score });
      this._changed();
    }
  }

  _receiveGuest(message) {
    if (message.type === 'snapshot') {
      this.localId = message.localId || this.localId;
      this._applySnapshot(message.state);
    } else if (message.type === 'room-locked') {
      this.leave('比賽已開始，這個房間暫時不開放加入。');
    } else if (message.type === 'player-upsert') {
      this.players.set(message.player.id, message.player); this._changed();
    } else if (message.type === 'player-left') {
      this.players.delete(message.id); this._changed();
    } else if (message.type === 'score') {
      const player = this.players.get(message.id); if (player) { player.score = message.score; this._changed(); }
    } else if (message.type === 'phase') {
      this.phase = message.phase; this.duration = message.duration; this.endsAt = message.endsAt || 0; this._changed();
    } else if (message.type === 'finished') {
      this.phase = 'finished'; this.endsAt = 0; this._emit('finished', message); this._changed();
    }
  }

  _applySnapshot(state) {
    this.roomCode = state.roomCode;
    this.phase = state.phase;
    this.duration = state.duration;
    this.endsAt = state.endsAt || 0;
    this.hostId = state.hostId;
    this.players = new Map((state.players || []).map((player) => [player.id, player]));
    this._changed();
  }

  _applyState(id, state) {
    const player = this.players.get(id);
    if (!player || !state) return;
    const allowedZones = ['learning', 'nightmarket', 'reunion'];
    if (this.phase !== 'running') state.zone = 'learning';
    if (!allowedZones.includes(state.zone)) state.zone = 'learning';
    Object.assign(player, {
      zone: state.zone,
      x: Number.isFinite(state.x) ? state.x : player.x,
      z: Number.isFinite(state.z) ? state.z : player.z,
      yaw: Number.isFinite(state.yaw) ? state.yaw : player.yaw,
      moving: Boolean(state.moving),
      skin: typeof state.skin === 'string' ? state.skin : player.skin,
      pet: typeof state.pet === 'string' ? state.pet : player.pet,
    });
    player.crossed = player.crossed || (player.zone === 'learning' && player.z < 0);
    if (this.phase === 'practice' && this.allCrossed) {
      this.phase = 'ready';
      this._broadcast({ type: 'phase', phase: this.phase, duration: this.duration });
    }
  }

  publishLocalState(state) {
    if (!this.connected || !this.localId) return;
    const now = performance.now();
    if (now - this._lastSent < 90) return;
    this._lastSent = now;
    if (this.isHost) {
      this._applyState(this.localId, state);
      this._broadcast({ type: 'player-upsert', player: this.players.get(this.localId) });
      this._changed();
    } else this._send(this.hostConnection, { type: 'state', state });
  }

  start(durationSeconds) {
    if (!this.isHost || this.phase !== 'ready') return false;
    this.duration = Math.max(30, Math.min(600, Math.round(Number(durationSeconds) || 120)));
    this.players.forEach((player) => { player.score = 0; });
    this.phase = 'running';
    this.endsAt = Date.now() + this.duration * 1000;
    this._broadcast({ type: 'phase', phase: this.phase, duration: this.duration, endsAt: this.endsAt });
    clearTimeout(this._finishTimer);
    this._finishTimer = setTimeout(() => this._finish(), this.duration * 1000 + 80);
    this._changed();
    return true;
  }

  reportCorrect(base, zone) {
    if (this.phase !== 'running') return;
    if (this.isHost) {
      const player = this.players.get(this.localId);
      if (!player) return;
      player.score += Math.round(Math.max(1, Math.min(500, base)) * (ZONE_MULTIPLIERS[zone] || 1));
      this._broadcast({ type: 'score', id: this.localId, score: player.score });
      this._changed();
    } else this._send(this.hostConnection, { type: 'correct', base, zone });
  }

  _finish() {
    if (!this.isHost || this.phase !== 'running') return;
    const ranking = [...this.players.values()]
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
      .map((player, index) => ({ ...clone(player), rank: index + 1, reward: REWARDS[index] || 40 }));
    this.phase = 'finished';
    this.endsAt = 0;
    const message = { type: 'finished', ranking };
    this._broadcast(message);
    this._emit('finished', message);
    this._changed();
  }

  _removeRemote(id) {
    if (!this.players.has(id)) return;
    this.players.delete(id);
    this.connections.delete(id);
    this._broadcast({ type: 'player-left', id });
    this._changed();
  }

  leave(message = '') {
    if (message) this._emit('notice', { message });
    this._reset();
    this._changed();
  }

  _reset() {
    clearTimeout(this._finishTimer);
    this.connections.forEach((connection) => connection.close());
    this.hostConnection?.close();
    this.peer?.destroy();
    this.peer = null; this.hostConnection = null; this.connections.clear(); this.players.clear();
    this.isHost = false; this.roomCode = null; this.localId = null; this.hostId = null; this.phase = 'offline'; this.endsAt = 0;
  }
}
