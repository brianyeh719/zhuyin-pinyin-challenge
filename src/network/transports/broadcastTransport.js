/**
 * 同一個瀏覽器、同一個網站的多個分頁互相連線（BroadcastChannel）。
 * 不需要網路，用來在本機開兩三個分頁測試線上模式。網址加上 ?transport=local 啟用。
 */
import { ChannelBase } from './channelBase.js';

export function createBroadcastTransport() {
  return {
    name: 'broadcast',
    async join(roomId, { maxPlayers = 5 } = {}) {
      return new BroadcastRoomChannel(roomId, maxPlayers);
    },
  };
}

class BroadcastRoomChannel extends ChannelBase {
  constructor(roomId, maxPlayers) {
    super();
    this.selfId = 'tab-' + Math.random().toString(36).slice(2, 10);
    this.maxPlayers = maxPlayers;
    this.peers = new Set();
    this.bc = new BroadcastChannel('zhuyin-room:' + roomId);
    this.bc.onmessage = (e) => this._onRaw(e.data);
    this._onUnload = () => this.leave();
    window.addEventListener('pagehide', this._onUnload);
    queueMicrotask(() => this.bc.postMessage({ k: 'hi', from: this.selfId }));
  }

  _onRaw(m) {
    if (!m || m.from === this.selfId) return;
    if (m.to && m.to !== this.selfId) return;
    if (m.k === 'hi' || m.k === 'hi-ack') {
      const isNew = !this.peers.has(m.from);
      if (isNew && this.peers.size + 1 >= this.maxPlayers) {
        if (m.k === 'hi') this._emit('error', { code: 'room-full', message: 'room full' });
        return;
      }
      if (isNew) {
        this.peers.add(m.from);
        this._emit('join', m.from);
      }
      if (m.k === 'hi') this.bc.postMessage({ k: 'hi-ack', from: this.selfId, to: m.from });
    } else if (m.k === 'bye') {
      if (this.peers.delete(m.from)) this._emit('leave', m.from);
    } else if (m.k === 'data') {
      this._emit('message', m.from, m.data);
    }
  }

  send(msg, targetId) {
    this.bc.postMessage({ k: 'data', from: this.selfId, to: targetId || null, data: msg });
  }

  leave() {
    if (!this.bc) return;
    this.closed = true;
    this.bc.postMessage({ k: 'bye', from: this.selfId });
    this.bc.close();
    this.bc = null;
    window.removeEventListener('pagehide', this._onUnload);
  }
}
