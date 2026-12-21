/**
 * 記憶體內的傳輸層：同一個 JS 環境裡的多個「玩家」互相傳訊。
 * 只用在自動化測試（與開發時的快速實驗），不會被正式遊戲打包進去。
 * 介面與其他傳輸層相同，見 transports/README（在 RoomSession.js 的註解）。
 */
import { ChannelBase } from './channelBase.js';

export class MemoryHub {
  constructor({ latencyMs = 0 } = {}) {
    this.rooms = new Map(); // roomId -> Map(peerId -> channel)
    this.latencyMs = latencyMs;
    this.counter = 0;
  }

  /** 建立一個「玩家」專屬的 transport（呼叫它的 join 才會進房） */
  createTransport(label = '') {
    const hub = this;
    const peerId = `${label || 'p'}${++this.counter}`;
    return {
      name: 'memory',
      async join(roomId, { maxPlayers = 5 } = {}) {
        let room = hub.rooms.get(roomId);
        if (!room) hub.rooms.set(roomId, (room = new Map()));
        return new MemoryChannel(hub, room, peerId, maxPlayers);
      },
    };
  }
}

class MemoryChannel extends ChannelBase {
  constructor(hub, room, selfId, maxPlayers) {
    super();
    this.hub = hub;
    this.room = room;
    this.selfId = selfId;
    this._defer(() => {
      if (room.size >= maxPlayers) {
        this._emit('error', { code: 'room-full', message: 'room full' });
        return;
      }
      room.forEach((peer) => {
        if (peer.closed) return;
        this._emit('join', peer.selfId);
        peer._defer(() => peer._emit('join', selfId));
      });
      room.set(selfId, this);
    });
  }

  _defer(fn) {
    if (this.hub.latencyMs > 0) setTimeout(fn, this.hub.latencyMs);
    else queueMicrotask(fn);
  }

  send(msg, targetId) {
    if (this.closed) return;
    const data = JSON.parse(JSON.stringify(msg)); // 模擬網路：只傳可序列化的內容
    const targets = targetId ? [this.room.get(targetId)] : [...this.room.values()].filter((p) => p !== this);
    targets.forEach((peer) => {
      if (peer && !peer.closed) peer._defer(() => peer._emit('message', this.selfId, data));
    });
  }

  leave() {
    if (this.closed) return;
    this.closed = true;
    this.room.delete(this.selfId);
    this.room.forEach((peer) => peer._defer(() => peer._emit('leave', this.selfId)));
  }
}
