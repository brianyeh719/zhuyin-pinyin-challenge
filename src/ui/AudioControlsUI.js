/**
 * 右上角音量控制：背景音樂 / 遊戲音效 兩顆按鈕，點擊後彈出各自的音量滑桿。
 *
 * - 只依賴 soundEngine 與 bgmManager 的公開 API（setVolume / setMuted），不碰遊戲引擎。
 * - 音量與靜音狀態存在 localStorage，重新整理後會記得。
 * - 「音效」頻道同時控制操作音效與注音朗讀（與原本的靜音鈕範圍相同）。
 */
import { ICONS } from './icons.js';

const SAVE_KEY = 'zhuyin_audio_settings_v1';

const CHANNELS = {
  bgm: {
    label: '背景音樂',
    btnId: 'btn-bgm',
    iconOn: 'music',
    iconOff: 'musicOff',
    defaultVolume: null, // 由 engine.volume（bgmConfig.js）決定
  },
  sfx: {
    label: '遊戲音效',
    btnId: 'btn-sfx',
    iconOn: 'volumeOn',
    iconOff: 'volumeOff',
    defaultVolume: null,
  },
};

export class AudioControlsUI {
  /**
   * @param {{ bgm: object, sfx: object }} engines
   *   bgm：bgmManager、sfx：soundEngine（需有 volume / muted / setVolume / setMuted）
   * @param {{ onPreview?: () => void }} [options]
   *   onPreview：音效滑桿放開時播放一小段試聽
   */
  constructor(engines, options = {}) {
    this.engines = engines;
    this.onPreview = options.onPreview || null;
    this.openKey = null;
    this.ui = {}; // key -> { wrap, btn, iconSlot, pop, slider, value, muteBtn }

    const saved = this._load();
    Object.keys(CHANNELS).forEach((key) => {
      const engine = this.engines[key];
      const s = saved[key] || {};
      if (typeof s.volume === 'number') engine.setVolume(s.volume);
      if (typeof s.muted === 'boolean') engine.setMuted(s.muted);
      this._build(key);
      this._render(key);
    });

    document.addEventListener('pointerdown', (e) => {
      if (this.openKey && !this.ui[this.openKey].wrap.contains(e.target)) this._close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.openKey) {
        const btn = this.ui[this.openKey].btn;
        this._close();
        btn.focus();
      }
    });
  }

  /* ---------- 建立 DOM ---------- */

  _build(key) {
    const cfg = CHANNELS[key];
    const btn = document.getElementById(cfg.btnId);
    const wrap = btn.closest('.audio-ctl');
    const iconSlot = btn.querySelector('.ui-icon');

    const pop = document.createElement('div');
    pop.className = 'audio-pop hidden';
    pop.setAttribute('role', 'group');
    pop.setAttribute('aria-label', `${cfg.label}音量`);
    pop.innerHTML = `
      <div class="audio-pop-head">
        <span class="audio-pop-title">${cfg.label}</span>
        <strong class="audio-pop-value">0%</strong>
      </div>
      <div class="audio-pop-row">
        <button type="button" class="audio-mute-btn" aria-label="切換${cfg.label}靜音" title="靜音／取消靜音">
          <span class="ui-icon"></span>
        </button>
        <input class="audio-slider" type="range" min="0" max="100" step="1" aria-label="${cfg.label}音量" />
      </div>
    `;
    wrap.appendChild(pop);

    const ref = {
      wrap,
      btn,
      iconSlot,
      pop,
      slider: pop.querySelector('.audio-slider'),
      value: pop.querySelector('.audio-pop-value'),
      muteBtn: pop.querySelector('.audio-mute-btn'),
      muteIcon: pop.querySelector('.audio-mute-btn .ui-icon'),
    };
    this.ui[key] = ref;

    // 滑桿聚焦時，方向鍵要拿來調音量，不能再傳到遊戲的移動控制（它會 preventDefault 方向鍵）
    pop.addEventListener('keydown', (e) => e.stopPropagation());
    pop.addEventListener('keyup', (e) => e.stopPropagation());

    btn.addEventListener('click', () => {
      if (this.openKey === key) this._close();
      else this._open(key);
    });

    ref.slider.addEventListener('input', () => {
      const engine = this.engines[key];
      const v = Number(ref.slider.value) / 100;
      engine.setVolume(v);
      // 把滑桿拉起來視為想聽見聲音：自動解除靜音
      if (v > 0 && engine.muted) engine.setMuted(false);
      this._render(key);
      this._save();
    });
    // 放開滑桿時，音效頻道播一聲試聽，方便對音量
    ref.slider.addEventListener('change', () => {
      if (key === 'sfx' && this.onPreview) this.onPreview();
    });

    ref.muteBtn.addEventListener('click', () => {
      const engine = this.engines[key];
      const nextMuted = !engine.muted;
      // 音量被拉到 0 時按「取消靜音」，給一個預設音量，不然看起來沒反應
      if (!nextMuted && engine.volume <= 0) engine.setVolume(key === 'bgm' ? 0.25 : 0.6);
      engine.setMuted(nextMuted);
      this._render(key);
      this._save();
      if (!nextMuted && key === 'sfx' && this.onPreview) this.onPreview();
    });
  }

  /* ---------- 開關彈窗 ---------- */

  _open(key) {
    this._close();
    const ref = this.ui[key];
    ref.pop.classList.remove('hidden');
    ref.btn.setAttribute('aria-expanded', 'true');
    this.openKey = key;
  }

  _close() {
    if (!this.openKey) return;
    const ref = this.ui[this.openKey];
    ref.pop.classList.add('hidden');
    ref.btn.setAttribute('aria-expanded', 'false');
    this.openKey = null;
  }

  /* ---------- 畫面同步 ---------- */

  _render(key) {
    const cfg = CHANNELS[key];
    const engine = this.engines[key];
    const ref = this.ui[key];
    const percent = Math.round(engine.volume * 100);
    const silent = engine.muted || engine.volume <= 0;

    ref.slider.value = String(percent);
    ref.slider.style.setProperty('--fill', `${engine.muted ? 0 : percent}%`);
    ref.value.textContent = engine.muted ? '靜音' : `${percent}%`;

    const svg = silent ? ICONS[cfg.iconOff] : ICONS[cfg.iconOn];
    ref.iconSlot.innerHTML = svg;
    ref.muteIcon.innerHTML = silent ? ICONS[cfg.iconOff] : ICONS[cfg.iconOn];
    ref.btn.classList.toggle('is-muted', silent);
    ref.muteBtn.classList.toggle('is-muted', silent);
  }

  /* ---------- 存取設定 ---------- */

  _load() {
    try {
      return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  _save() {
    try {
      const data = {};
      Object.keys(CHANNELS).forEach((key) => {
        data[key] = { volume: this.engines[key].volume, muted: this.engines[key].muted };
      });
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // 忽略儲存錯誤（例如私密瀏覽模式）
    }
  }
}
