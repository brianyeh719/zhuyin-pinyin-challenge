/**
 * 背景音樂管理器
 *
 * 規則：
 *   進入關卡 → 播放該關卡 BGM（淡出舊的、淡入新的）
 *   離開關卡 → 回到所在區域（學習區／夜市）的 BGM
 *   關卡沒有設定音檔，或檔案載入失敗 → 自動沿用區域 BGM
 *   瀏覽器擋住自動播放時 → 等玩家第一次點擊（click）／按鍵／觸控後自動開始
 */
import { BGM_CONFIG } from './bgmConfig.js';

const FADE_MS = 600;
const FADE_STEP_MS = 40;

class BgmManager {
  constructor() {
    this.muted = false;
    this.volume = BGM_CONFIG.volume; // 目前音量 0 ~ 1，預設值取自 bgmConfig.js
    this.zoneId = null;
    this.levelId = null;
    this.current = null; // { file, audio }
    this._cache = new Map(); // file -> HTMLAudioElement
    this._failed = new Set(); // 載入失敗的檔名
    this._blobs = new Map(); // file -> 預先下載好的 blob URL
    this._waitingGesture = false;
    this._token = 0;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.current) return;
        if (document.hidden) this.current.audio.pause();
        else if (!this.muted) this.current.audio.play().catch(() => {});
      });
    }
  }

  /* ---------- 對外 API ---------- */

  /** 切換地圖區域（learning / nightmarket） */
  playZone(zoneId) {
    this.zoneId = zoneId;
    this._apply();
  }

  /** 進入關卡（id 對應 stallsData.js 的 id） */
  playLevel(levelId) {
    this.levelId = levelId;
    this._apply();
  }

  /** 離開關卡，回到區域 BGM */
  leaveLevel() {
    this.levelId = null;
    this._apply();
  }

  /** 設定背景音樂音量（0 ~ 1），正在播放的那首會立刻跟著變 */
  setVolume(volume) {
    const v = Number(volume);
    this.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : BGM_CONFIG.volume;
    if (this.current) {
      const audio = this.current.audio;
      if (audio._fadeTimer) {
        clearInterval(audio._fadeTimer);
        audio._fadeTimer = null;
      }
      audio.volume = this.volume;
    }
  }

  setMuted(muted) {
    this.muted = muted;
    this._apply();
  }

  /**
   * 預先下載設定裡的所有 BGM。沒有放音檔的關卡直接記為缺檔，遊戲中不會再去要一次。
   * @param {(name: string, promise: Promise<unknown>) => Promise<unknown>} track 進度回報
   * @returns {Promise<unknown>[]}
   */
  preload(track) {
    const files = new Set([...Object.values(BGM_CONFIG.zones), ...Object.values(BGM_CONFIG.levels)].filter(Boolean));
    return [...files].map((file) => track(`bgm:${file}`, this._preloadFile(file)));
  }

  async _preloadFile(file) {
    const res = await fetch(this._fileUrl(file));
    const type = res.headers.get('content-type') || '';
    // 開發伺服器對不存在的檔案可能回傳 index.html
    if (res.status === 404 || type.includes('text/html')) {
      this._failed.add(file);
      return;
    }
    if (!res.ok) return; // 暫時性錯誤：保留給遊戲中再試
    this._blobs.set(file, URL.createObjectURL(await res.blob()));
    const audio = this._cache.get(file);
    // 已經建立但還沒開始播的元素，改用下載好的版本
    if (!audio) this._getAudio(file);
    else if (audio.paused) audio.src = this._blobs.get(file);
  }

  /* ---------- 內部實作 ---------- */

  _fileUrl(file) {
    const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
    return `${base}audio/bgm/${file}`;
  }

  _resolveFile() {
    const usable = (f) => f && !this._failed.has(f);
    const levelFile = this.levelId ? BGM_CONFIG.levels[this.levelId] : null;
    if (usable(levelFile)) return levelFile;
    const zoneFile = this.zoneId ? BGM_CONFIG.zones[this.zoneId] : null;
    return usable(zoneFile) ? zoneFile : null;
  }

  _apply() {
    const file = this.muted ? null : this._resolveFile();
    // 每次呼叫都換新 token，讓還在載入中的舊請求自動作廢
    const token = ++this._token;

    // 已經在播同一首：不重播（同首歌跨關卡也不會中斷）
    if (this.current && this.current.file === file) {
      if (this.current.audio.paused && !document.hidden) this.current.audio.play().catch(() => {});
      return;
    }

    const old = this.current;

    // 不需要任何 BGM（靜音或沒設定）：淡出目前這首
    if (!file) {
      if (old) {
        this.current = null;
        this._fade(old.audio, 0, () => old.audio.pause());
      }
      return;
    }

    // 先在旁邊試播新音檔；成功才淡出舊的、淡入新的。
    // 新音檔不存在或播放失敗時，舊的那首完全不受影響、繼續接著播。
    const audio = this._getAudio(file);
    audio.currentTime = 0;
    audio.volume = 0;

    audio
      .play()
      .then(() => {
        if (token !== this._token) {
          // 玩家已經又切換了，這個請求作廢。
          // 但若最新的請求其實用的是同一個 audio 元素（例如啟動時連續兩次 playZone），
          // 絕不能 pause，否則會把最新那次的 play() 打斷（AbortError）造成沒有聲音。
          const latest = this._resolveFile();
          if (!this.muted && latest && this._cache.get(latest) === audio) {
            if (!this.current || this.current.audio !== audio) {
              this.current = { file: latest, audio };
              this._fade(audio, this.volume);
            }
            return;
          }
          audio.pause();
          return;
        }
        this.current = { file, audio };
        if (old && old.audio !== audio) this._fade(old.audio, 0, () => old.audio.pause());
        this._fade(audio, this.volume);
      })
      .catch((err) => {
        // 瀏覽器尚未允許自動播放：等玩家第一次互動再開始。
        // 不論 token 是否已過期都要登記（登記本身是冪等的），避免最新請求的失敗被舊請求吞掉。
        if (err && err.name === 'NotAllowedError') {
          this._waitForGesture();
        } else if (err && err.name === 'AbortError' && token === this._token && !this.current) {
          // 播放請求被其他呼叫打斷：重新嘗試一次
          this._apply();
        }
        // 其他錯誤（檔案不存在等）由 audio 的 error 事件處理，會標記為失敗
      });
  }

  _getAudio(file) {
    let audio = this._cache.get(file);
    if (audio) return audio;

    audio = new Audio(this._blobs.get(file) || this._fileUrl(file));
    audio.loop = true;
    audio.preload = 'auto';
    audio.addEventListener('error', () => {
      // 檔案不存在或無法解碼：記下來，改用區域 BGM
      this._failed.add(file);
      this._cache.delete(file);
      this._apply(); // 重新判斷：會落回區域 BGM，而它正在播，所以不會中斷
    });
    this._cache.set(file, audio);
    return audio;
  }

  _waitForGesture() {
    if (this._waitingGesture || typeof window === 'undefined') return;
    this._waitingGesture = true;
    // 只有 click / pointerup / keydown / touchend 會被瀏覽器視為「使用者啟用」，
    // 滑鼠的 pointerdown 不算，所以不能用它來解鎖播放。用 capture 是避免被畫布或 UI 的 stopPropagation 擋掉。
    // 監聽器會一直保留，直到 BGM 真的開始播放為止（第一次互動若仍被瀏覽器拒絕，下一次互動會再試）。
    const events = ['click', 'pointerup', 'keydown', 'touchend'];
    const cleanup = () => {
      events.forEach((e) => window.removeEventListener(e, resume, true));
      this._waitingGesture = false;
    };
    const resume = () => {
      const file = this.muted ? null : this._resolveFile();
      if (!file) {
        // 目前不需要播放（靜音或沒設定音檔），不必再等
        cleanup();
        return;
      }
      const audio = this._getAudio(file);
      // 在使用者互動的事件處理器內「同步」呼叫 play()，才會被瀏覽器承認為使用者啟用
      audio.currentTime = 0;
      audio.volume = 0;
      const token = ++this._token;
      audio
        .play()
        .then(() => {
          cleanup();
          if (token !== this._token) {
            // 播放期間場景又切換了：重新依最新狀態套用
            audio.pause();
            this._apply();
            return;
          }
          const old = this.current;
          this.current = { file, audio };
          if (old && old.audio !== audio) this._fade(old.audio, 0, () => old.audio.pause());
          this._fade(audio, this.volume);
        })
        .catch((err) => {
          // NotAllowedError：這次互動不算數，保留監聽等下一次；其他錯誤則停止等待
          if (!err || err.name !== 'NotAllowedError') {
            cleanup();
            if (token === this._token) this._apply();
          }
        });
    };
    events.forEach((e) => window.addEventListener(e, resume, true));
  }

  _fade(audio, target, done) {
    if (audio._fadeTimer) clearInterval(audio._fadeTimer);
    const steps = Math.max(1, Math.round(FADE_MS / FADE_STEP_MS));
    const delta = (target - audio.volume) / steps;
    let n = 0;
    audio._fadeTimer = setInterval(() => {
      n += 1;
      audio.volume = Math.min(1, Math.max(0, audio.volume + delta));
      if (n >= steps) {
        clearInterval(audio._fadeTimer);
        audio._fadeTimer = null;
        audio.volume = target;
        if (done) done();
      }
    }, FADE_STEP_MS);
  }
}

export const bgmManager = new BgmManager();
