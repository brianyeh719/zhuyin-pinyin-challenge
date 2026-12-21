const KEY = 'zhuyin_online_rewards_v1';
const KEEP = 30;

/**
 * 記錄「已領過獎勵的比賽」，同一場比賽（matchId）不會因為重複收到結果而重複發獎。
 * storage 預設為 localStorage，測試時可傳入假的。
 */
export class RewardLedger {
  constructor(storage = safeStorage()) {
    this.storage = storage;
  }

  _read() {
    try {
      const list = JSON.parse(this.storage?.getItem(KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  has(matchId) {
    return this._read().includes(matchId);
  }

  /** 標記已領取；已經領過回傳 false（呼叫端就不要再發獎勵） */
  claim(matchId) {
    if (!matchId) return false;
    const list = this._read();
    if (list.includes(matchId)) return false;
    list.push(matchId);
    try {
      this.storage?.setItem(KEY, JSON.stringify(list.slice(-KEEP)));
    } catch {
      // 寫入失敗時仍然發這一次獎勵（最壞情況是重新整理後能再領一次，不影響遊戲進行）
    }
    return true;
  }
}

function safeStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
