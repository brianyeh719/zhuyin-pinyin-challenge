/**
 * 行動裝置操作模式：觸控裝置（pointer: coarse）改用虛擬搖桿移動，取代方向鍵與拖曳手勢。
 *
 * - 完全獨立：不 import 遊戲引擎，只透過 onMove(x, z) 回報搖桿方向（-1 ~ 1，與引擎 setVirtualInput 同座標）。
 * - 視角：在 3D 畫面上單指滑動旋轉／俯仰、雙指捏合縮放，透過 onCamera(dYaw, dPitch, dDist) 回報
 *   （參數與引擎 adjustCamera 相同，係數對齊桌機的滑鼠拖曳與滾輪）。
 * - 觸控模式時在 <html> 加上 `is-touch`，版面細節（隱藏方向鍵、鍵盤提示、視角列縮小）全部寫在 styles/mobile.css。
 * - 搖桿 DOM 由這支模組自己建立並掛在 <body>，不需要改 index.html 的既有結構。
 * - 測試用：網址加上 ?touch=1 可在桌機強制開啟、?touch=0 強制關閉。
 */

const TOUCH_QUERY = '(pointer: coarse)';
const DEAD_ZONE = 0.16; // 推桿比例小於此值視為沒有輸入（避免手指微抖）

function forcedMode() {
  try {
    const v = new URLSearchParams(window.location.search).get('touch');
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* ignore */
  }
  return null;
}

export class MobileControls {
  /**
   * @param {{ onMove: (x: number, z: number) => void,
   *   onCamera?: (dYaw: number, dPitch: number, dDist: number) => void,
   *   gestureTarget?: HTMLElement }} options
   *   gestureTarget：接收視角手勢的元素（預設 #game-container，也就是 3D 畫面）
   */
  constructor({ onMove, onCamera, gestureTarget }) {
    this.onMove = onMove || (() => {});
    this.onCamera = onCamera || (() => {});
    this.gestureTarget = gestureTarget || document.getElementById('game-container');
    this.touches = new Map(); // pointerId -> { x, y }（畫面手勢中的手指）
    this._bindGestures();
    this.active = false;
    this.pointerId = null;
    this.center = { x: 0, y: 0 };
    this.radius = 1;
    this.root = null;
    this.knob = null;

    this.mq = window.matchMedia(TOUCH_QUERY);
    this.mq.addEventListener?.('change', () => this._sync());
    // 視窗改變（轉向、鍵盤收合）時，進行中的拖曳要用新的圓心重算
    window.addEventListener('resize', () => this._measure());
    // 切到別的分頁／App 時放開搖桿，避免角色一直走
    window.addEventListener('blur', () => this._release());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._release();
    });

    this._sync();
  }

  get enabled() {
    const forced = forcedMode();
    return forced !== null ? forced : this.mq.matches;
  }

  _sync() {
    const on = this.enabled;
    document.documentElement.classList.toggle('is-touch', on);
    if (on) {
      this._build();
    } else {
      this._release();
    }
    if (this.root) this.root.hidden = !on;
  }

  _build() {
    if (this.root) return;
    const root = document.createElement('div');
    root.className = 'joystick';
    root.setAttribute('role', 'application');
    root.setAttribute('aria-label', '移動搖桿');
    root.innerHTML = '<div class="joystick__ring"></div><div class="joystick__knob"></div>';
    document.body.appendChild(root);

    this.root = root;
    this.knob = root.querySelector('.joystick__knob');

    root.addEventListener('pointerdown', (e) => this._onDown(e));
    root.addEventListener('pointermove', (e) => this._onMove(e));
    root.addEventListener('pointerup', (e) => this._onUp(e));
    root.addEventListener('pointercancel', (e) => this._onUp(e));
    root.addEventListener('lostpointercapture', () => this._release());
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _bindGestures() {
    const el = this.gestureTarget;
    if (!el) return;
    const end = (e) => {
      this.touches.delete(e.pointerId);
    };
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.pointerType !== 'touch') return;
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    el.addEventListener('pointermove', (e) => {
      const prev = this.touches.get(e.pointerId);
      if (!prev || !this.enabled) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (this.touches.size >= 2) {
        // 雙指：捏合縮放（兩指距離變大 = 拉近鏡頭）
        const other = [...this.touches.entries()].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(cur.x - other.x, cur.y - other.y);
        this.onCamera(0, 0, -(after - before) * 0.03);
      } else {
        // 單指：與桌機滑鼠拖曳相同的旋轉與俯仰係數
        this.onCamera(-(cur.x - prev.x) * 0.0065, (cur.y - prev.y) * 0.0055, 0);
      }
      this.touches.set(e.pointerId, cur);
    });
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  _measure() {
    if (!this.root) return;
    const rect = this.root.getBoundingClientRect();
    this.center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    // 推桿可移動的最大半徑 = 外圈半徑 - 搖桿頭半徑
    const knobR = this.knob ? this.knob.offsetWidth / 2 : 0;
    this.radius = Math.max(1, rect.width / 2 - knobR);
  }

  _onDown(e) {
    if (this.pointerId !== null) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    this.root.setPointerCapture?.(e.pointerId);
    this.root.classList.add('is-active');
    this._measure();
    this._update(e);
  }

  _onMove(e) {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    this._update(e);
  }

  _onUp(e) {
    if (e.pointerId !== this.pointerId) return;
    this._release();
  }

  _update(e) {
    let dx = e.clientX - this.center.x;
    let dy = e.clientY - this.center.y;
    const dist = Math.hypot(dx, dy);
    if (dist > this.radius) {
      dx = (dx / dist) * this.radius;
      dy = (dy / dist) * this.radius;
    }
    if (this.knob) this.knob.style.transform = `translate(${dx}px, ${dy}px)`;

    const nx = dx / this.radius;
    const nz = dy / this.radius; // 螢幕往下 = +z（與方向鍵「向下移動」相同）
    if (Math.hypot(nx, nz) < DEAD_ZONE) this.onMove(0, 0);
    else this.onMove(nx, nz);
  }

  _release() {
    if (this.pointerId !== null && this.root?.hasPointerCapture?.(this.pointerId)) {
      try {
        this.root.releasePointerCapture(this.pointerId);
      } catch {
        /* ignore */
      }
    }
    this.pointerId = null;
    if (this.knob) this.knob.style.transform = '';
    if (this.root) this.root.classList.remove('is-active');
    this.onMove(0, 0);
  }
}
