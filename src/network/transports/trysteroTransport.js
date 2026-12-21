/**
 * 正式使用的傳輸層：WebRTC 點對點（透過 Trystero，沒有自己的後端）。
 *
 * - 「同一個房號 = 同一個房間」：房號直接當作 Trystero 的 roomId。
 * - 連線建立時，Trystero 靠公開的 Nostr relay 讓雙方互相找到對方（只交換連線資訊，且經過加密）；
 *   之後所有遊戲資料都是瀏覽器之間直接傳送，不經過任何伺服器。
 * - 函式庫用動態 import：玩單機時完全不會載入，第一次按「線上」才下載。
 * - 想換 TURN 伺服器（讓嚴格防火牆也連得上）或自己的 relay，改下面的 CONNECTION_OPTIONS 就好。
 */
import { ONLINE_CONFIG } from '../../data/onlineConfig.js';
import { ChannelBase } from './channelBase.js';

/** 可在這裡加入自己的 TURN／relay：{ rtcConfig: { iceServers: [...] }, relayConfig: { urls: [...] } } */
export const CONNECTION_OPTIONS = {};

export function createTrysteroTransport(extra = {}) {
  return {
    name: 'trystero',
    async join(roomId, { maxPlayers = ONLINE_CONFIG.maxPlayers } = {}) {
      const { joinRoom } = await import('trystero');
      const room = joinRoom({ appId: ONLINE_CONFIG.appId, maxUsers: maxPlayers, ...CONNECTION_OPTIONS, ...extra }, roomId);
      const self = await room.getSelf();
      return new TrysteroChannel(room, self.peerId);
    },
  };
}

class TrysteroChannel extends ChannelBase {
  constructor(room, selfId) {
    super();
    this.room = room;
    this.selfId = selfId;

    const action = room.makeAction('zp');
    this.action = action;
    action.onMessage((data, ctx) => this._emit('message', ctx.peerId, data));
    room.onPeerJoin(({ peerId }) => this._emit('join', peerId), { replay: true });
    room.onPeerLeave(({ peerId }) => this._emit('leave', peerId));
    room.onError((err) => this._emit('error', { code: err.code, message: err.message }));
  }

  send(msg, targetId) {
    if (this.closed) return;
    this.action.send(msg, targetId ? { target: targetId } : undefined).catch(() => {
      /* 對方剛好離線：忽略，離線事件會另外通知 */
    });
  }

  leave() {
    if (this.closed) return;
    this.closed = true;
    this.room.leave().catch(() => {});
  }
}
