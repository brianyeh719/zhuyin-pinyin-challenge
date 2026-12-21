import { ONLINE_CONFIG } from '../data/onlineConfig.js';
import { createRoomCode, normalizeRoomCode } from './roomCode.js';
import { computeGain, buildResults } from './raceScoring.js';

/**
 * 線上房間的「規則層」：誰是房主、誰過河了、什麼時候開賽、分數與排名。
 * 它不認識 3D、畫面或積分錢包，也不直接碰網路——所有傳輸都透過 transport 介面：
 *
 *   transport.join(roomId, { maxPlayers }) → Promise<channel>
 *   channel = { selfId, send(msg, targetId?), onMessage(fn(fromId,msg)), onPeerJoin(fn(id)),
 *               onPeerLeave(fn(id)), onError(fn({code,message})), leave() }
 *
 * 所以換傳輸層（WebRTC、BroadcastChannel、測試用的記憶體）完全不需要動這個檔案。
 *
 * 階段 phase：
 *   offline → lobby（練習、等大家過河）→ countdown（倒數）→ racing（比賽）→ ending（等最終分數）→ finished
 *   joining 是「正在找房間」的暫時狀態。
 *
 * 信任模型：沒有伺服器，所以分數是各玩家自己回報。房主決定階段與計時；
 * 其他人對「單次加分的上限」與「只在比賽中接受加分」做基本檢查，擋掉明顯不合理的數字，
 * 但不是防作弊系統（朋友之間的比賽適用）。
 */

class Emitter {
  constructor() { this._h = new Map(); }
  on(type, fn) {
    if (!this._h.has(type)) this._h.set(type, new Set());
    this._h.get(type).add(fn);
    return () => this._h.get(type)?.delete(fn);
  }
  emit(type, detail) {
    this._h.get(type)?.forEach((fn) => {
      try { fn(detail); } catch (err) { console.error('[RoomSession] handler error', type, err); }
    });
  }
}

export class RoomError extends Error {
  /** code: 'invalid-code' | 'not-found' | 'full' | 'locked' | 'transport' | 'cancelled' */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const sanitizeName = (name, max) => String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) || '玩家';
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

export class RoomSession extends Emitter {
  /**
   * @param {{ transport: object, config?: typeof ONLINE_CONFIG, now?: () => number }} opts
   */
  constructor({ transport, config = ONLINE_CONFIG, now = () => performance.now() }) {
    super();
    this.transport = transport;
    this.cfg = config;
    this.now = now;
    this._resetState();
  }

  /* ------------------------------ 狀態 ------------------------------ */

  _resetState() {
    this.channel = null;
    this.phase = 'offline';
    this.code = null;
    this.selfId = null;
    this.hostId = null;
    this.players = new Map(); // id → 玩家紀錄（含自己）
    this.duration = this.cfg.defaultDuration;
    this.matchId = null;
    this.raceStartAt = 0;
    this.deadline = 0;
    this.combo = 0;
    this.results = null;
    this._timers = new Set();
    this._lastSent = { t: 0, x: NaN, z: NaN, yaw: NaN, moving: null, zone: null };
    this._joinWaiter = null;
  }

  get active() { return this.phase !== 'offline' && this.phase !== 'joining'; }
  get isHost() { return this.active && this.hostId === this.selfId; }
  get me() { return this.players.get(this.selfId) || null; }
  /** 可以自由切換場景：比賽進行中，以及比賽結束後（練習與倒數期間不行） */
  get canTravel() { return this.phase === 'racing' || this.phase === 'finished'; }
  /** 計分中：比賽進行中且還沒到時間 */
  get scoring() { return this.phase === 'racing' && this.now() < this.deadline; }
  get remainingMs() {
    if (this.phase === 'racing') return Math.max(0, this.deadline - this.now());
    if (this.phase === 'countdown') return Math.max(0, this.deadline - this.raceStartAt);
    return 0;
  }
  get countdownMs() { return this.phase === 'countdown' ? Math.max(0, this.raceStartAt - this.now()) : 0; }
  get connectedPlayers() { return [...this.players.values()].filter((p) => !p.left); }
  get allCrossed() { const list = this.connectedPlayers; return list.length > 0 && list.every((p) => p.crossed); }

  /** 同名玩家自動加上 2、3…（依 id 排序，所以每台裝置看到的結果一致） */
  _displayNames() {
    const byName = new Map();
    [...this.players.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).forEach((p) => {
      const n = (byName.get(p.name) || 0) + 1;
      byName.set(p.name, n);
      p.displayName = n > 1 ? `${p.name}${n}` : p.name;
    });
  }

  /** 給畫面用的快照（排序：房主在前，其餘依 id） */
  snapshot() {
    this._displayNames();
    const list = [...this.players.values()]
      .sort((a, b) => (a.id === this.hostId ? -1 : b.id === this.hostId ? 1 : a.id < b.id ? -1 : 1))
      .map((p) => ({
        id: p.id, name: p.displayName, skin: p.skin, pet: p.pet, crossed: p.crossed, score: p.score,
        correct: p.correct, left: p.left, isHost: p.id === this.hostId, isSelf: p.id === this.selfId, zone: p.zone,
      }));
    return {
      phase: this.phase, code: this.code, selfId: this.selfId, hostId: this.hostId, isHost: this.isHost,
      players: list, duration: this.duration, allCrossed: this.allCrossed,
      canStart: this.startBlocker() === null, startBlocker: this.startBlocker(),
      maxPlayers: this.cfg.maxPlayers, matchId: this.matchId, results: this.results, combo: this.combo,
    };
  }

  _changed() { this.emit('change', this.snapshot()); }
  _later(fn, ms) {
    const id = setTimeout(() => { this._timers.delete(id); fn(); }, Math.max(0, ms));
    this._timers.add(id);
    return id;
  }
  _cancel(id) { clearTimeout(id); this._timers.delete(id); }
  _newPlayer(id, profile = {}) {
    return {
      id, name: sanitizeName(profile.name, this.cfg.maxNameLength), skin: profile.skin || 'boy', pet: profile.pet || 'crab',
      crossed: false, score: 0, correct: 0, left: false, finalSeen: false,
      zone: 'learning', x: 0, z: 0, yaw: 0, moving: false,
    };
  }

  /* ------------------------------ 進出房間 ------------------------------ */

  /** 建立房間（目前的玩家成為房主）。回傳房號。 */
  async host({ profile, code } = {}) {
    if (this.phase !== 'offline') throw new RoomError('transport', '已經在房間裡了');
    const norm = code ? normalizeRoomCode(code) : createRoomCode();
    if (!norm) throw new RoomError('invalid-code', '房號格式不正確');
    await this._open(norm, profile);
    this.hostId = this.selfId;
    this.phase = 'lobby';
    this._changed();
    return norm;
  }

  /** 加入房間；找不到、客滿、比賽已開始都會丟出 RoomError。 */
  async join({ profile, code }) {
    if (this.phase !== 'offline') throw new RoomError('transport', '已經在房間裡了');
    const norm = normalizeRoomCode(code);
    if (!norm) throw new RoomError('invalid-code', '房號格式不正確，請輸入三組「注音＋英文字母」');
    this.phase = 'joining';
    const waiting = new Promise((resolve, reject) => {
      this._joinWaiter = { resolve, reject };
    });
    try {
      await this._open(norm, profile);
    } catch (err) {
      this._teardown();
      throw err;
    }
    const timer = this._later(() => this._failJoin(new RoomError('not-found', '找不到這個房間。請確認房號，並請房主先建立房間。')), this.cfg.joinTimeoutMs);
    try {
      await waiting;
    } finally {
      this._cancel(timer);
    }
    return norm;
  }

  _failJoin(err) {
    const waiter = this._joinWaiter;
    if (!waiter) return;
    this._joinWaiter = null;
    this._teardown();
    waiter.reject(err);
  }

  async _open(code, profile) {
    this.code = code;
    this.localProfile = {
      name: sanitizeName(profile?.name, this.cfg.maxNameLength),
      skin: profile?.skin || 'boy',
      pet: profile?.pet || 'crab',
    };
    let channel;
    try {
      channel = await this.transport.join(code, { maxPlayers: this.cfg.maxPlayers });
    } catch (err) {
      throw new RoomError('transport', '連線服務暫時無法使用，請稍後再試。');
    }
    this.channel = channel;
    this.selfId = channel.selfId;
    this.players.set(this.selfId, this._newPlayer(this.selfId, this.localProfile));
    channel.onPeerJoin((id) => this._onPeerJoin(id));
    channel.onPeerLeave((id) => this._onPeerLeave(id));
    channel.onMessage((from, msg) => this._onMessage(from, msg));
    channel.onError((err) => this._onTransportError(err));
    this._heartbeat = setInterval(() => this._sendState(true), this.cfg.heartbeatMs);
    this._heartbeat.unref?.();
  }

  _onTransportError(err) {
    if (err?.code === 'room-full') {
      if (this._joinWaiter) this._failJoin(new RoomError('full', '房間已滿（最多 5 人）。'));
      return;
    }
    if (err?.code === 'relay-failed' && this._joinWaiter) {
      this._failJoin(new RoomError('transport', '連線服務暫時無法使用，請稍後再試。'));
    }
  }

  /** 主動離開（會通知其他人） */
  leave(reason = 'left') {
    if (this.phase === 'offline') return;
    if (this._joinWaiter) {
      // 還在找房間時取消：讓等待中的 join() 結束，而不是一直等下去
      const waiter = this._joinWaiter;
      this._joinWaiter = null;
      this._teardown();
      waiter.reject(new RoomError('cancelled', '已取消加入。'));
      return;
    }
    this._teardown();
    this.emit('closed', { reason });
  }

  _teardown() {
    clearInterval(this._heartbeat);
    this._timers.forEach(clearTimeout);
    try { this.channel?.leave(); } catch { /* 忽略 */ }
    this._resetState();
    this._changed();
  }

  /* ------------------------------ 訊息收發 ------------------------------ */

  _send(msg, to) { this.channel?.send(msg, to); }
  _helloPayload() {
    const me = this.me;
    return {
      t: 'hello',
      profile: { name: me.name, skin: me.skin, pet: me.pet },
      host: this.isHost,
      count: this.players.size,
      phase: this.phase,
      duration: this.duration,
      matchId: this.matchId,
      remaining: this.remainingMs,
      countdown: this.countdownMs,
      crossed: me.crossed,
      score: me.score,
      correct: me.correct,
      st: { zone: me.zone, x: me.x, z: me.z, yaw: me.yaw, m: me.moving },
    };
  }

  _onPeerJoin(id) {
    // 新連線的人：把自己的資料直接寄給他（雙方都會這樣做，所以不需要另外的「歡迎」訊息）
    if (this.channel) this._send(this._helloPayload(), id);
  }

  _onPeerLeave(id) {
    const p = this.players.get(id);
    if (!p) return;
    this._removePlayer(p, 'left');
  }

  _removePlayer(p, why) {
    const racing = ['countdown', 'racing', 'ending'].includes(this.phase);
    if (racing) p.left = true; // 比賽中離開：分數保留在排名裡
    else this.players.delete(p.id);
    this.emit('notice', { kind: why === 'kicked' ? 'kicked-other' : 'peer-left', name: this._nameOf(p), id: p.id });
    if (p.id === this.hostId) this._electHost();
    if (this.isHost && this.phase === 'ending') this._maybeFinish();
    this._changed();
  }

  _nameOf(p) { this._displayNames(); return p.displayName || p.name; }

  /** 房主不見了：剩下的人中 id 最小的接任（每個人算出來都一樣，不需要投票） */
  _electHost() {
    const next = this.connectedPlayers.map((p) => p.id).sort()[0] || null;
    this.hostId = next;
    if (next === this.selfId) {
      this.emit('notice', { kind: 'you-are-host' });
      if (this.phase === 'ending') this._maybeFinish(true);
    } else if (next) {
      this.emit('notice', { kind: 'new-host', name: this._nameOf(this.players.get(next)) });
    }
  }

  _onMessage(from, msg) {
    if (!msg || typeof msg !== 'object' || !this.channel) return;
    switch (msg.t) {
      case 'hello': return this._onHello(from, msg);
      case 'st': return this._onState(from, msg);
      case 'profile': return this._onProfile(from, msg);
      case 'cross': return this._onCross(from, msg);
      case 'cfg': return this._onConfig(from, msg);
      case 'start': return this._onStart(from, msg);
      case 'score': return this._onScore(from, msg);
      case 'results': return this._onResults(from, msg);
      case 'rematch': return this._onRematch(from);
      case 'kick': return this._onKick(from, msg);
      default: return undefined;
    }
  }

  _onHello(from, m) {
    let p = this.players.get(from);
    const racingNow = ['countdown', 'racing', 'ending', 'finished'].includes(this.phase);

    // 我是新來的，正在等房主的回應
    if (this._joinWaiter && m.host) {
      if (m.phase !== 'lobby') return this._failJoin(new RoomError('locked', '這個房間的比賽已經開始，無法加入。'));
      if (m.count >= this.cfg.maxPlayers) return this._failJoin(new RoomError('full', '房間已滿（最多 5 人）。'));
      const waiter = this._joinWaiter;
      this._joinWaiter = null;
      this.hostId = from;
      this.phase = 'lobby';
      this.duration = num(m.duration, this.duration);
      waiter.resolve();
    }

    if (!p) {
      // 已經在比賽、或人數已滿時，不接受新面孔（他自己也會因為看到房主的 hello 而放棄加入）
      if (racingNow || this.players.size >= this.cfg.maxPlayers) return;
      p = this._newPlayer(from, m.profile);
      this.players.set(from, p);
    } else {
      const prof = this._newPlayer(from, m.profile);
      Object.assign(p, { name: prof.name, skin: prof.skin, pet: prof.pet, left: false });
    }
    p.crossed = !!m.crossed || p.crossed;
    p.score = Math.max(p.score, num(m.score));
    p.correct = Math.max(p.correct, num(m.correct));
    if (m.st) this._applyMotion(p, m.st);

    if (m.host && this.hostId !== from) {
      // 兩個人都自稱房主：id 小的保留
      if (this.isHost && this.selfId < from) { /* 我保留 */ } else this.hostId = from;
    }
    if (m.host && this.phase === 'lobby') this.duration = num(m.duration, this.duration);
    this._changed();
  }

  _onState(from, m) {
    const p = this.players.get(from);
    if (!p) return;
    this._applyMotion(p, { zone: m.zone, x: m.x, z: m.z, yaw: m.yaw, m: m.m });
  }

  _applyMotion(p, s) {
    p.zone = s.zone || p.zone;
    p.x = num(s.x, p.x);
    p.z = num(s.z, p.z);
    p.yaw = num(s.yaw, p.yaw);
    p.moving = !!s.m;
    p.updatedAt = this.now();
  }

  _onProfile(from, m) {
    const p = this.players.get(from);
    if (!p) return;
    if (m.name) p.name = sanitizeName(m.name, this.cfg.maxNameLength);
    if (m.skin) p.skin = String(m.skin).slice(0, 40);
    if (m.pet) p.pet = String(m.pet).slice(0, 40);
    this._changed();
  }

  _onCross(from, m) {
    const p = this.players.get(from);
    if (!p || this.phase !== 'lobby') return;
    p.crossed = !!m.crossed;
    this._changed();
  }

  _onConfig(from, m) {
    if (from !== this.hostId || this.phase !== 'lobby') return;
    this.duration = this._clampDuration(m.duration);
    this._changed();
  }

  _onStart(from, m) {
    if (from !== this.hostId || this.phase !== 'lobby') return;
    this._beginMatch({ matchId: String(m.matchId || ''), countdownMs: num(m.countdownMs), durationMs: num(m.durationMs, this.duration * 1000) });
  }

  _onScore(from, m) {
    const p = this.players.get(from);
    if (!p || !['racing', 'ending'].includes(this.phase)) return;
    const score = num(m.score, p.score);
    const gain = score - p.score;
    if (gain < 0 || gain > this.cfg.maxSingleGain) return; // 不合理的數字：忽略
    const gained = score > p.score;
    p.score = score;
    p.correct = Math.max(p.correct, num(m.correct, p.correct));
    if (m.final) p.finalSeen = true;
    if (gained) this.emit('celebrate', { id: from });
    if (this.isHost && this.phase === 'ending') this._maybeFinish();
    this._changed();
  }

  _onResults(from, m) {
    if (from !== this.hostId || this.phase === 'finished' || !Array.isArray(m.ranking)) return;
    if (m.matchId && this.matchId && m.matchId !== this.matchId) return;
    this._applyResults(m.ranking);
  }

  _onRematch(from) {
    if (from !== this.hostId || this.phase !== 'finished') return;
    this._toLobby();
  }

  _onKick(from, m) {
    if (from !== this.hostId) return;
    if (m.id === this.selfId) {
      this._teardown();
      this.emit('closed', { reason: 'kicked' });
    } else {
      const p = this.players.get(m.id);
      if (p) this._removePlayer(p, 'kicked');
    }
  }

  /* ------------------------------ 本機動作 ------------------------------ */

  /** 引擎每一幀呼叫：自己的位置與動作。只在有變化時依 stateHz 送出；靜止時由心跳補送。 */
  updateLocal({ zone, x, z, yaw, moving }) {
    const me = this.me;
    if (!me) return;
    me.zone = zone; me.x = x; me.z = z; me.yaw = yaw; me.moving = !!moving;
    this._sendState(false);
  }

  _sendState(force) {
    const me = this.me;
    if (!me || !this.channel) return;
    const t = this.now();
    const last = this._lastSent;
    const zoneChanged = last.zone !== me.zone;
    const moved = Math.abs(me.x - last.x) > 0.02 || Math.abs(me.z - last.z) > 0.02 || Math.abs(me.yaw - last.yaw) > 0.05 || me.moving !== last.moving;
    if (!force && !zoneChanged && (!moved || t - last.t < 1000 / this.cfg.stateHz)) return;
    if (force && !zoneChanged && !moved && t - last.t < this.cfg.heartbeatMs * 0.8) return;
    this._lastSent = { t, x: me.x, z: me.z, yaw: me.yaw, moving: me.moving, zone: me.zone };
    const r = (v) => Math.round(v * 100) / 100;
    this._send({ t: 'st', zone: me.zone, x: r(me.x), z: r(me.z), yaw: r(me.yaw), m: me.moving ? 1 : 0 });
  }

  /** 造型、寵物或暱稱改變時呼叫 */
  setProfile(patch) {
    const me = this.me;
    if (!me) return;
    Object.assign(me, {
      ...(patch.name ? { name: sanitizeName(patch.name, this.cfg.maxNameLength) } : {}),
      ...(patch.skin ? { skin: patch.skin } : {}),
      ...(patch.pet ? { pet: patch.pet } : {}),
    });
    this._send({ t: 'profile', ...patch });
    this._changed();
  }

  /** 本機偵測到玩家過河了（只在練習階段有意義；過河後不會再變回未過河） */
  setCrossed(crossed) {
    const me = this.me;
    if (!me || this.phase !== 'lobby' || me.crossed === !!crossed) return;
    me.crossed = !!crossed;
    this._send({ t: 'cross', crossed: me.crossed });
    this._changed();
  }

  /* ------------------------------ 房主動作 ------------------------------ */

  _clampDuration(sec) {
    const v = num(+sec, this.cfg.defaultDuration);
    return Math.min(this.cfg.maxDuration, Math.max(this.cfg.minDuration, v));
  }

  setDuration(sec) {
    if (!this.isHost || this.phase !== 'lobby') return false;
    this.duration = this._clampDuration(sec);
    this._send({ t: 'cfg', duration: this.duration });
    this._changed();
    return true;
  }

  /** 還不能開賽的原因；可以開賽回傳 null */
  startBlocker() {
    if (!this.isHost) return 'not-host';
    if (this.phase !== 'lobby') return 'wrong-phase';
    if (this.connectedPlayers.length < this.cfg.minPlayersToStart) return 'need-players';
    if (!this.allCrossed) return 'not-all-crossed';
    return null;
  }

  start() {
    const blocker = this.startBlocker();
    if (blocker) return { ok: false, reason: blocker };
    const matchId = `${this.code}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const msg = { t: 'start', matchId, countdownMs: this.cfg.countdownSec * 1000, durationMs: this.duration * 1000 };
    this._send(msg);
    this._beginMatch(msg);
    return { ok: true };
  }

  kick(id) {
    if (!this.isHost || id === this.selfId || this.phase !== 'lobby') return false;
    const p = this.players.get(id);
    if (!p) return false;
    this._send({ t: 'kick', id });
    this._removePlayer(p, 'kicked');
    return true;
  }

  rematch() {
    if (!this.isHost || this.phase !== 'finished') return false;
    this._send({ t: 'rematch' });
    this._toLobby();
    return true;
  }

  /* ------------------------------ 比賽流程 ------------------------------ */

  _beginMatch({ matchId, countdownMs, durationMs }) {
    this.matchId = matchId;
    this.results = null;
    this.combo = 0;
    this.players.forEach((p) => { p.score = 0; p.correct = 0; p.finalSeen = false; });
    this.duration = durationMs / 1000;
    this.raceStartAt = this.now() + countdownMs;
    this.deadline = this.raceStartAt + durationMs;
    this.phase = 'countdown';
    this._changed();
    this.emit('countdown', { ms: countdownMs });
    this._later(() => {
      if (this.phase !== 'countdown') return;
      this.phase = 'racing';
      this._changed();
      this.emit('raceStart', { durationMs });
    }, countdownMs);
    this._later(() => this._endLocal(), countdownMs + durationMs);
  }

  _endLocal() {
    if (this.phase !== 'racing' && this.phase !== 'countdown') return;
    this.phase = 'ending';
    const me = this.me;
    me.finalSeen = true;
    this._send({ t: 'score', score: me.score, correct: me.correct, final: true });
    this._changed();
    this.emit('raceEnd', {});
    // 房主：等大家的最終分數；其他人：等房主公布；都有保底計時，避免卡住
    if (this.isHost) {
      this._finishTimer = this._later(() => this._maybeFinish(true), this.cfg.finalGraceMs);
      this._maybeFinish(); // 其他人可能比我早回報完
    } else {
      this._finishTimer = this._later(() => this._finishLocally(), this.cfg.finalGraceMs * 2 + 1000);
    }
  }

  _maybeFinish(force = false) {
    if (!this.isHost || this.phase !== 'ending') return;
    const waiting = this.connectedPlayers.some((p) => !p.finalSeen);
    if (waiting && !force) return;
    const ranking = buildResults(this._rankInput(), this.cfg);
    this._send({ t: 'results', matchId: this.matchId, ranking: ranking.map((r) => ({ id: r.id, score: r.score, correct: r.correct })) });
    this._applyResults(ranking);
  }

  _finishLocally() {
    if (this.phase !== 'ending') return;
    this._applyResults(buildResults(this._rankInput(), this.cfg));
  }

  _rankInput() {
    this._displayNames();
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.displayName, score: p.score, correct: p.correct, left: p.left }));
  }

  _applyResults(ranking) {
    if (this.phase === 'finished') return;
    this._cancel(this._finishTimer);
    // 房主公布的名單只帶分數；獎勵與名次在這裡用同一套規則重算，每台裝置得到一樣的結果
    const known = ranking.map((r) => {
      const p = this.players.get(r.id);
      return { id: r.id, name: p ? p.displayName || p.name : '玩家', score: num(r.score), correct: num(r.correct), left: !!p?.left };
    });
    this.players.forEach((p) => { if (!known.some((k) => k.id === p.id)) known.push({ id: p.id, name: p.displayName || p.name, score: p.score, correct: p.correct, left: p.left }); });
    known.forEach((k) => { const p = this.players.get(k.id); if (p) p.score = k.score; });
    this.results = buildResults(known, this.cfg);
    this.phase = 'finished';
    this._changed();
    const mine = this.results.find((r) => r.id === this.selfId) || null;
    this.emit('results', { matchId: this.matchId, ranking: this.results, mine });
  }

  _toLobby() {
    this.players.forEach((p) => { p.crossed = false; p.score = 0; p.correct = 0; p.finalSeen = false; });
    [...this.players.values()].filter((p) => p.left).forEach((p) => this.players.delete(p.id));
    this.phase = 'lobby';
    this.matchId = null;
    this.results = null;
    this.combo = 0;
    this._changed();
    this.emit('rematch', {});
  }

  /* ------------------------------ 計分（給測驗畫面用） ------------------------------ */

  /**
   * 玩家答對一題。回傳 { gain, practice, locked, combo, score }：
   * - 比賽中：加分並通知所有人
   * - 練習（比賽前）：gain 0、practice true
   * - 倒數／結束後：gain 0、locked true
   */
  recordCorrect(zoneId) {
    const me = this.me;
    if (!me) return null;
    if (this.phase === 'lobby') return { gain: 0, practice: true, combo: 0, score: me.score };
    if (!this.scoring) return { gain: 0, locked: true, combo: 0, score: me.score };
    const gain = computeGain(zoneId, this.combo, this.cfg);
    this.combo += 1;
    me.score += gain;
    me.correct += 1;
    this._send({ t: 'score', score: me.score, correct: me.correct });
    this._changed();
    return { gain, combo: this.combo, score: me.score };
  }

  recordWrong() {
    if (this.combo === 0) return;
    this.combo = 0;
    this._changed();
  }
}
