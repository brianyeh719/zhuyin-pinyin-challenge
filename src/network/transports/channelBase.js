/**
 * 三種傳輸層共用的小基底：把事件分發與「註冊前先暫存」做在一起。
 * 連線可能在 RoomSession 還沒來得及註冊處理器之前就已經有人加入／傳訊息來，
 * 暫存起來、等處理器註冊後依序補送，才不會漏掉第一批事件。
 */
export class ChannelBase {
  constructor() {
    this.handlers = { message: [], join: [], leave: [], error: [] };
    this._buffer = { message: [], join: [], leave: [], error: [] };
    this.closed = false;
  }

  _emit(type, ...args) {
    if (this.closed && type !== 'leave') return;
    if (this.handlers[type].length === 0) {
      this._buffer[type].push(args);
      return;
    }
    this.handlers[type].forEach((fn) => fn(...args));
  }

  _on(type, fn) {
    this.handlers[type].push(fn);
    const pending = this._buffer[type].splice(0);
    pending.forEach((args) => fn(...args));
  }

  onMessage(fn) { this._on('message', fn); }
  onPeerJoin(fn) { this._on('join', fn); }
  onPeerLeave(fn) { this._on('leave', fn); }
  onError(fn) { this._on('error', fn); }
}
