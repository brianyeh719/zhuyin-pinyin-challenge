import * as THREE from 'three';
import { Player3D } from './Player3D.js';
import { PetDog3D } from './PetDog3D.js';
import { RemotePlayers3D } from './RemotePlayers3D.js';
import { World3D } from './World3D.js';
import { Skybox3D } from './Skybox3D.js';
import { soundEngine } from '../audio/soundEngine.js';

/**
 * 兩次繪製的最短間隔（毫秒），用「跳過整數幀」的方式限制幀率，節奏才會平均。
 * full：正常遊玩（60/75Hz 螢幕每幀都畫，120Hz 以上約降到 55～72fps）
 * background：被彈窗模糊遮住時（約 30fps）
 * 另有 'hidden'：被開場畫面整個蓋住時完全不繪製，把效能留給開場動畫
 */
const FRAME_INTERVAL_MS = { full: 13, background: 30, hidden: Infinity };

/**
 * Three.js 2.5D 遊戲主引擎
 * 負責渲染迴圈、2.5D 俯視攝影機跟隨、滑鼠 Raycast 點擊互動、鍵盤／虛擬搖桿移動、區域傳送與攤位狀態更新
 */
export class GameEngine3D {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks || {};

    this.activeZone = 'nightmarket'; // 預設可從夜市或學習區切換，初始先於夜市或提供切換
    this.isPaused = false;
    this.renderMode = 'full'; // 'full' | 'background' | 'hidden'
    this.keys = new Set();
    this.virtualInput = { x: 0, z: 0 };
    this.nearestStall = null;
    this.nearPortal = false;
    this.pendingInteractStallId = null;
    this.isTransitioning = false; // 區域切換過場進行中：不接受移動、互動與重複切換
    this.zoomFactor = 1; // 過場時鏡頭距離的倍率（<1 推近、>1 拉遠），平常為 1
    this._zoomTween = null;

    this.cameraDistance = 16.5;
    this.aspectDistFactor = 1; // 直向螢幕時拉遠鏡頭的倍率（由 _applyAspect 設定）
    this._size = null;
    this._resizeRaf = 0;
    this.camYaw = 0; // 水平旋轉角 (radians)
    this.camPitch = 0.54; // 俯仰角 (0.24 ~ 1.25 radians)
    // 各區域的預設視角（沒列出的區域用預設值）；圍爐場景人多，鏡頭拉遠、俯角加大才看得到整圈親戚
    this.zoneCameraPresets = { reunion: { distance: 21, pitch: 0.8 } };
    this.isDraggingCamera = false;
    this.dragMoved = false;
    this.dragStart = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this._initScene();
    this._bindEvents();
    this._resize(true); // 依實際畫面比例設定鏡頭（直向／橫向）
    this.setZone('learning'); // 先從「學習區：九份淘金與注音學堂」開始導引，也可一鍵切換「夜市練習區」！
  }

  _initScene() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2b244d);
    this.scene.fog = new THREE.FogExp2(0x2b244d, 0.005);

    // 斜角 2.5D 夜市透視攝影機（FOV 42°，低仰角清楚呈現攤販招牌、店員與內部商品）
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 130);
    this.camera.position.set(0, 9.2, 15.2);
    this.camera.lookAt(0, 1.1, -2.2);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.container.appendChild(this.renderer.domElement);

    // 適中暖色夜市光影（柔和不陰沉、亦不過曝）
    const ambient = new THREE.AmbientLight(0xffe9d0, 0.52);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xffdfb8, 0x7d5840, 0.88);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffe8c2, 1.05);
    dirLight.position.set(8, 20, 20);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 70;
    const d = 26;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    this.scene.add(dirLight);

    // 玩家隨身暖光
    this.playerLight = new THREE.PointLight(0xffbf69, 2.5, 17, 1.2);
    this.playerLight.position.set(0, 3.4, 0);
    this.scene.add(this.playerLight);

    // 地面點擊目標光圈
    this.waypointMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.42, 24),
      new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    this.waypointMarker.rotation.x = -Math.PI / 2;
    this.waypointMarker.position.y = 0.04;
    this.waypointMarker.visible = false;
    this.scene.add(this.waypointMarker);

    this.world = new World3D(this.scene);
    this.skybox = new Skybox3D(this.scene); // 各場景專屬天空盒（背景色與霧色仍保留作為遠景淡出色）
    this.player = new Player3D();
    this.scene.add(this.player.group);
    this.petDog = new PetDog3D(); // 跟隨玩家的寵物，只能用滑鼠點擊互動
    this.scene.add(this.petDog.group);
    // 線上模式的其他玩家（沒有連線時是空的，完全不影響單機）；states 由 setRemoteStateSource 提供
    this.remotePlayers = new RemotePlayers3D(this.scene);
    this.remoteStateSource = null;

    this.clock = new THREE.Clock();
  }

  _bindEvents() {
    // 視窗尺寸變化（含手機旋轉）：事件觸發當下版面可能還沒更新，所以改用 ResizeObserver 取得「版面完成後」的尺寸，
    // 再加上 orientationchange／visualViewport 的延遲重量，確保轉直向再轉回橫向後畫布與比例一定正確
    const kick = () => this._scheduleResize();
    if ('ResizeObserver' in window) new ResizeObserver(kick).observe(this.container);
    window.addEventListener('resize', kick);
    window.addEventListener('pageshow', kick);
    window.visualViewport?.addEventListener('resize', kick);
    const onRotate = () => [0, 120, 350, 800].forEach((ms) => setTimeout(kick, ms));
    window.addEventListener('orientationchange', onRotate);
    screen.orientation?.addEventListener?.('change', onRotate);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) kick();
    });

    window.addEventListener('keydown', (e) => {
      if (this.isPaused) return;
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
        e.preventDefault();
      }
      this.keys.add(key);

      if (key === 'e' || key === ' ' || key === 'enter') {
        // 按 E 會同步開啟視窗並讓輸入框取得焦點；不擋掉的話，這次按鍵的字元會被打進新的輸入框
        if (key === 'e') e.preventDefault();
        this.interactNearest();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('mousedown', (e) => {
      if (this.isPaused) return;
      this.isDraggingCamera = true;
      this.dragMoved = false;
      this.dragStart = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isPaused) return;
      if (this.isDraggingCamera) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.hypot(dx, dy) > 4) {
          this.dragMoved = true;
        }
        if (this.dragMoved) {
          this.camYaw -= dx * 0.0065;
          this.camPitch = Math.max(0.24, Math.min(1.22, this.camPitch + dy * 0.0055));
          this.dragStart = { x: e.clientX, y: e.clientY };
          dom.style.cursor = 'grabbing';
          return;
        }
      }
      this._onPointerMove(e);
    });

    window.addEventListener('mouseup', () => {
      this.isDraggingCamera = false;
    });

    dom.addEventListener('click', (e) => {
      if (this.dragMoved) {
        this.dragMoved = false;
        return;
      }
      this._onPointerClick(e);
    });

    dom.addEventListener(
      'wheel',
      (e) => {
        if (this.isPaused) return;
        e.preventDefault();
        this.cameraDistance = Math.max(10, Math.min(25, this.cameraDistance + e.deltaY * 0.01));
      },
      { passive: false }
    );
  }

  /** 量測容器實際大小；量不到（0）就退回視窗大小 */
  _measure() {
    const r = this.container.getBoundingClientRect();
    let w = Math.round(r.width);
    let h = Math.round(r.height);
    if (!(w > 0 && h > 0)) {
      w = window.innerWidth;
      h = window.innerHeight;
    }
    return { w, h };
  }

  _scheduleResize() {
    if (this._resizeRaf) return;
    this._resizeRaf = requestAnimationFrame(() => {
      this._resizeRaf = 0;
      this._resize();
    });
  }

  _resize(force = false) {
    const { w, h } = this._measure();
    if (!(w > 0 && h > 0)) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const prev = this._size;
    if (!force && prev && prev.w === w && prev.h === h && prev.dpr === dpr) return;
    this._size = { w, h, dpr };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false); // 不寫死 canvas 的 px 樣式，由 CSS（100%）決定顯示大小
    this._applyAspect(w, h);
  }

  /**
   * 依畫面比例調整鏡頭：
   * - 直向（比例 < 1）水平視野很窄，加大視角並把鏡頭拉遠，才看得到角色周圍；
   * - 角色略低於畫面中央（保留前方視野），用投影偏移達成，不改變轉動中心。
   */
  _applyAspect(w, h) {
    const aspect = w / h;
    const narrow = Math.max(0, Math.min(1, 1.15 - aspect)); // 比例越窄越接近 1
    this.aspectDistFactor = 1 + narrow * 0.75;
    this.camera.aspect = aspect;
    this.camera.fov = 42 + narrow * 12;
    this.camera.setViewOffset(w, h, 0, -Math.round(h * 0.06), w, h);
    this.camera.updateProjectionMatrix();
    // 立刻貼到正確位置，避免轉向後鏡頭還在慢慢追而看不到角色
    if (this.player) {
      const pos = this.player.getPosition();
      this._snapCameraTo(pos.x, pos.z);
    }
  }

  adjustCamera(dYaw = 0, dPitch = 0, dDist = 0) {
    this.camYaw += dYaw;
    this.camPitch = Math.max(0.24, Math.min(1.22, this.camPitch + dPitch));
    this.cameraDistance = Math.max(10, Math.min(25, this.cameraDistance + dDist));
  }

  resetCamera() {
    const preset = this.zoneCameraPresets[this.activeZone] || { distance: 16.5, pitch: 0.54 };
    this.camYaw = 0;
    this.camPitch = preset.pitch;
    this.cameraDistance = preset.distance;
  }

  setCharacterSkin(skinId) {
    this.player.loadSkin(skinId);
  }

  setPet(petId) {
    this.petDog.setPet(petId);
  }

  /** 線上模式：更新場景中「其他玩家」的名單（造型、寵物、名稱），roster 不含自己 */
  setRemoteRoster(roster) {
    this.remotePlayers.sync(roster);
  }

  /** 線上模式：每一幀取得其他玩家的位置，fn() 回傳 Map(id → { zone, x, z, yaw, moving }) */
  setRemoteStateSource(fn) {
    this.remoteStateSource = fn;
  }

  /** 目前玩家的位置與動作（網路層同步用） */
  getPlayerState() {
    const pos = this.player.getPosition();
    return { zone: this.activeZone, x: pos.x, z: pos.z, yaw: this.player.group.rotation.y, moving: this.player.isMoving };
  }

  /** 是否已經走過九份山溪（只有學習區有溪） */
  hasCrossedRiver() {
    if (this.activeZone !== 'learning') return false;
    const pos = this.player.getPosition();
    return this.world.hasCrossedRiver(pos.x, pos.z);
  }

  _updatePointer(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _onPointerMove(e) {
    if (this.isPaused) return;
    this._updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const stalls = this.world.getStalls(this.activeZone);
    const hitMeshes = stalls.map((s) => s.hitMesh);
    const hits = this.raycaster.intersectObjects(hitMeshes, false);

    stalls.forEach((s) => (s.isHovered = false));
    if (hits.length > 0) {
      const id = hits[0].object.userData.stallId;
      const target = stalls.find((s) => s.id === id);
      if (target) target.isHovered = true;
      this.renderer.domElement.style.cursor = 'pointer';
    } else {
      this.renderer.domElement.style.cursor = 'default';
    }
    if (this._isPointingAtPet()) this.renderer.domElement.style.cursor = 'pointer';
  }

  _onPointerClick(e) {
    if (this.isPaused || this.isTransitioning) return;
    this._updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    // 點到小狗就只跟小狗互動（優先於它身後的攤位）
    if (this._isPointingAtPet()) {
      soundEngine.playClick();
      this.petDog.speak();
      return;
    }

    const stalls = this.world.getStalls(this.activeZone);
    const hitMeshes = stalls.map((s) => s.hitMesh);
    const stallHits = this.raycaster.intersectObjects(hitMeshes, false);

    if (stallHits.length > 0) {
      const id = stallHits[0].object.userData.stallId;
      const target = stalls.find((s) => s.id === id);
      if (target) {
        const pos = this.player.getPosition();
        // openFromAnywhere：被圍住的場景（過年圍爐）不必走到面前，點到就開
        if (target.config.openFromAnywhere || target.distanceTo(pos.x, pos.z) < 2.5) {
          this._openStall(target);
        } else {
          soundEngine.playClick();
          target.triggerAction(`請走近【${target.name}】再開啟題目`, false);
        }
      }
    }
  }

  /** 目前的 raycaster 是否指到小狗 */
  _isPointingAtPet() {
    return this.raycaster.intersectObject(this.petDog.hitMesh, false).length > 0;
  }

  setVirtualInput(x, z) {
    this.virtualInput.x = x;
    this.virtualInput.z = z;
  }

  setPaused(paused) {
    this.isPaused = paused;
    if (paused) this.keys.clear();
  }

  /** 依場景目前看得多清楚調整繪製頻率（只影響幀率，不影響畫面內容與操作） */
  setRenderMode(mode) {
    if (FRAME_INTERVAL_MS[mode]) this.renderMode = mode;
  }

  setZone(zoneId) {
    if (zoneId !== 'learning' && zoneId !== 'nightmarket' && zoneId !== 'reunion') return;
    const prevZone = this.activeZone;
    this.activeZone = zoneId;
    this.world.setActiveZone(zoneId);
    const spawn = this.world.getSpawn(zoneId);
    this.player.setPosition(spawn.x, spawn.z);
    this.petDog.reset();
    this.pendingInteractStallId = null;

    // 切換天色氣氛（學習區：九份暖暮藍；夜市區：溫馨紫藍夜色）
    const bgHex = zoneId === 'learning' ? 0x223b5e : zoneId === 'reunion' ? 0x3a1620 : 0x2b244d;
    this.scene.background.setHex(bgHex);
    this.scene.fog.color.setHex(bgHex);
    if (this.skybox) this.skybox.setZone(zoneId);

    // 進出有專屬視角的區域（過年圍爐）時才重設視角，其他區域切換維持玩家自己調整的視角
    if (this.zoneCameraPresets[zoneId] || this.zoneCameraPresets[prevZone]) this.resetCamera();
    this._snapCameraTo(spawn.x, spawn.z);

    if (this.callbacks.onZoneChange) {
      this.callbacks.onZoneChange(zoneId);
    }
  }

  /**
   * 帶過場動畫的區域切換（按鈕、走進牌樓門都走這裡）。setZone 仍是「立即切換」，初始化等場合繼續用它。
   * 流程：光圈收合＋鏡頭推進 → setZone → afterSwitch（需要在新區域擺放玩家時用）→ 名稱卡 → 光圈展開＋鏡頭拉回。
   * 沒有傳入 callbacks.transition 時退回立即切換。過場中重複呼叫會被忽略。
   */
  async travelToZone(zoneId, afterSwitch, { force = false } = {}) {
    if (zoneId !== 'learning' && zoneId !== 'nightmarket' && zoneId !== 'reunion') return;
    if (this.isTransitioning) return;
    // 線上模式等情況可以暫時禁止切換場景（force 用於程式自己要求的移動，例如加入房間時回到九份學堂）
    if (!force && this.callbacks.canTravelToZone && !this.callbacks.canTravelToZone(zoneId, this.activeZone)) {
      this.callbacks.onTravelBlocked?.(zoneId);
      return;
    }

    const t = this.callbacks.transition;
    if (!t) {
      this.setZone(zoneId);
      if (afterSwitch) afterSwitch();
      return;
    }

    this.isTransitioning = true;
    this.keys.clear();
    this.player.clearMoveTarget();
    this.pendingInteractStallId = null;
    try {
      this._tweenZoom(0.78, t.coverMs);
      await t.cover({ toZone: zoneId, fromZone: this.activeZone, origin: this._playerScreenOrigin() });

      // 畫面已全黑：切換場景、擺好玩家，鏡頭先停在「拉遠」的位置，等一下再慢慢拉回
      this.zoomFactor = 1.22;
      this._zoomTween = null;
      this.setZone(zoneId);
      if (afterSwitch) afterSwitch();
      const p = this.player.getPosition();
      this._snapCameraTo(p.x, p.z);

      await t.hold({ toZone: zoneId });
      this._tweenZoom(1, t.revealMs);
      await t.reveal({ origin: this._playerScreenOrigin() });
    } finally {
      // 不論正常結束或中途出錯，都要還原，否則玩家會卡在過場裡
      if (t.reset) t.reset();
      this.zoomFactor = 1;
      this._zoomTween = null;
      this.isTransitioning = false;
    }
  }

  _tweenZoom(to, ms) {
    this._zoomTween = { from: this.zoomFactor, to, elapsed: 0, dur: Math.max(0.001, ms / 1000) };
  }

  _updateZoomTween(dt) {
    const z = this._zoomTween;
    if (!z) return;
    z.elapsed += dt;
    const k = Math.min(1, z.elapsed / z.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // easeInOutCubic
    this.zoomFactor = z.from + (z.to - z.from) * e;
    if (k >= 1) this._zoomTween = null;
  }

  /** 玩家在螢幕上的位置（px），給過場光圈當圓心；投影失敗就回傳 null（光圈改用畫面中央） */
  _playerScreenOrigin() {
    const pos = this.player.getPosition();
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(pos.x, 1.0, pos.z).project(this.camera);
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || v.z > 1) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height };
  }

  _computeCameraTarget(px, pz) {
    // 轉動中心就是玩家本人（旋轉視角時角色固定在畫面同一個位置，不會繞圈或漂移）
    const lookX = px;
    const lookY = 1.15;
    const lookZ = pz;

    const dist = this.cameraDistance * this.zoomFactor * this.aspectDistFactor;
    const horiz = Math.cos(this.camPitch) * dist;
    const vert = Math.sin(this.camPitch) * dist;

    return {
      camX: lookX + Math.sin(this.camYaw) * horiz,
      camY: vert + 0.8,
      camZ: lookZ + Math.cos(this.camYaw) * horiz,
      lookX,
      lookY,
      lookZ,
    };
  }

  _snapCameraTo(px, pz) {
    const t = this._computeCameraTarget(px, pz);
    this.camera.position.set(t.camX, t.camY, t.camZ);
    this.camera.lookAt(t.lookX, t.lookY, t.lookZ);
  }

  /**
   * 同步已通關攤位星號
   */
  syncClearedStalls(clearedSet, zones = ['learning', 'nightmarket']) {
    zones.forEach((zone) => {
      this.world.getStalls(zone).forEach((stall) => {
        stall.setCleared(clearedSet.has(stall.id));
      });
    });
  }

  /** 同步過年圍爐中已答對親戚的星徽（進度由 ReunionUI 自己存） */
  syncClearedRelatives(clearedSet) {
    this.syncClearedStalls(clearedSet, ['reunion']);
  }

  getStallById(id) {
    return (
      this.world.getStalls('nightmarket').find((s) => s.id === id) ||
      this.world.getStalls('learning').find((s) => s.id === id) ||
      this.world.getStalls('reunion').find((s) => s.id === id) ||
      null
    );
  }

  interactNearest() {
    if (this.isTransitioning) return;
    if (this.nearPortal) {
      // nearPortal 是 World3D.update 回傳的「最近那扇門」物件（同一區可有多扇門）
      soundEngine.playPortal();
      this.travelToZone(this.nearPortal.targetZone);
      return;
    }

    if (this.nearestStall) {
      this._openStall(this.nearestStall);
    }
  }

  _openStall(stall) {
    this.pendingInteractStallId = null;
    this.player.clearMoveTarget();
    stall.triggerAction(stall.config.actionVerb || '', false);
    soundEngine.playStallAction(stall.animType);
    if (this.callbacks.onOpenStall) {
      this.callbacks.onOpenStall(stall);
    }
  }

  _getInputVector() {
    let rawX = this.virtualInput.x;
    let rawZ = this.virtualInput.z;
    if (this.keys.has('w') || this.keys.has('arrowup')) rawZ -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) rawZ += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) rawX -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) rawX += 1;

    // 依當前視角旋轉角度轉換移動方向
    const cos = Math.cos(this.camYaw);
    const sin = Math.sin(this.camYaw);
    return {
      x: rawX * cos + rawZ * sin,
      z: -rawX * sin + rawZ * cos,
    };
  }

  start() {
    let lastFrame = -Infinity;
    const animate = (now = performance.now()) => {
      requestAnimationFrame(animate);
      // 區域過場需要流暢的鏡頭推拉，一律用全速
      const mode = this.isTransitioning ? 'full' : this.renderMode;
      if (mode === 'hidden' || now - lastFrame < FRAME_INTERVAL_MS[mode]) return;
      lastFrame = now;
      const dt = Math.min(0.05, this.clock.getDelta());
      this._update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  _update(dt) {
    if (!this.isPaused) {
      if (this.keys.has('q')) this.camYaw += 1.6 * dt;
      if (this.keys.has('r')) this.camYaw -= 1.6 * dt;
    }

    this._updateZoomTween(dt);

    const input = this.isPaused || this.isTransitioning ? { x: 0, z: 0 } : this._getInputVector();
    const colliders = this.world.getColliders(this.activeZone);
    const bounds = this.world.getBounds(this.activeZone);

    this.player.update(dt, input, colliders, bounds, () => soundEngine.playStep());

    const pos = this.player.getPosition();
    this.petDog.update(dt, pos, colliders, bounds);
    this.playerLight.position.set(pos.x, 3.4, pos.z);
    if (this.remotePlayers.size > 0 && this.remoteStateSource) {
      this.remotePlayers.update(dt, this.activeZone, this.remoteStateSource(), colliders, bounds);
    }
    if (this.callbacks.onPlayerState) {
      this.callbacks.onPlayerState({
        zone: this.activeZone,
        x: pos.x,
        z: pos.z,
        yaw: this.player.group.rotation.y,
        moving: this.player.isMoving,
      });
    }

    // 地面尋路標記更新
    if (this.player.targetPos) {
      this.waypointMarker.visible = true;
      this.waypointMarker.position.x = this.player.targetPos.x;
      this.waypointMarker.position.z = this.player.targetPos.z;
      const s = 1 + Math.sin(performance.now() * 0.01) * 0.15;
      this.waypointMarker.scale.set(s, s, 1);
    } else {
      this.waypointMarker.visible = false;
    }

    // 偵測最近攤位
    const stalls = this.world.getStalls(this.activeZone);
    let best = null;
    let bestDist = 2.0;
    for (const s of stalls) {
      const d = s.distanceTo(pos.x, pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    this.nearestStall = best;

    // 若玩家正在自動走往點擊的攤位，到達後立即開啟
    if (this.pendingInteractStallId && best && best.id === this.pendingInteractStallId && !this.isPaused) {
      this._openStall(best);
    }

    stalls.forEach((s) => s.update(dt, s === this.nearestStall));

    // 更新世界動態 & 傳送門狀態
    this.nearPortal = this.world.update(dt, this.activeZone, pos);

    // 若走進傳送門光圈中心且沒有暫停，提示或自動切換
    if (this.callbacks.onProximityChange) {
      this.callbacks.onProximityChange(this.nearestStall, this.nearPortal);
    }

    // 平滑軌道攝影機跟隨（支援拖曳與按鈕調整角度）
    const target = this._computeCameraTarget(pos.x, pos.z);
    const lerp = Math.min(1, dt * 8);
    if (![this.camera.position.x, this.camera.position.y, this.camera.position.z].every(Number.isFinite)) {
      this._snapCameraTo(pos.x, pos.z); // 保險：座標壞掉時直接重設，不讓畫面永遠空白
    }
    this.camera.position.x += (target.camX - this.camera.position.x) * lerp;
    this.camera.position.y += (target.camY - this.camera.position.y) * lerp;
    this.camera.position.z += (target.camZ - this.camera.position.z) * lerp;
    this.camera.lookAt(target.lookX, target.lookY, target.lookZ);

    // 天空盒跟著鏡頭，永遠在無限遠處
    if (this.skybox) this.skybox.update(dt, this.camera);
  }
}
