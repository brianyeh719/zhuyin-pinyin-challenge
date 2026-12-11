import * as THREE from 'three';
import { assetLoader } from './AssetLoader3D.js';
import { createBubbleSpriteTexture } from './textureUtils.js';
import { createNameplateTexture } from './reunionAssets.js';
import { REUNION_MODEL_URLS, REUNION_CENTER } from '../data/reunionData.js';


/**
 * 過年圍爐的親戚 NPC。
 * 對外介面刻意與 Stall3D 一致（id / name / config / hitMesh / distanceTo / update / setCleared /
 * triggerAction / getCollider / getInteractPoint），所以 GameEngine3D 不需要知道他是親戚，
 * 靠近高亮、滑鼠 Raycast 點擊、通關星徽都沿用既有流程。
 */
export class Relative3D {
  constructor(config) {
    this.config = config;
    this.id = config.id;
    this.name = config.name;
    this.animType = config.animType || 'relative';

    this.width = 1.1;
    this.depth = 1.1;
    this.height = config.height || 1.8;

    this.group = new THREE.Group();
    this.group.position.set(config.worldX, 0, config.worldZ);

    this.state = 'idle';
    this.cleared = false;
    this.isHovered = false;
    this.time = Math.random() * 10;
    this.actionTimer = 0;
    this.actionDuration = 2.2;

    this.mixer = null;
    this.actions = {};
    this.activeAnim = null;
    this.lastBubbleText = '';
    this.lastBubbleVariant = '';

    this._buildShell();
    this._loadModel();
  }

  /* ---------- 與 Stall3D 相同的對外介面 ---------- */

  getCollider() {
    const r = 0.5;
    return {
      minX: this.config.worldX - r,
      maxX: this.config.worldX + r,
      minZ: this.config.worldZ - r,
      maxZ: this.config.worldZ + r,
    };
  }

  getInteractPoint() {
    // 站在親戚面前（朝圓心方向 1.6 公尺）
    const dx = REUNION_CENTER.x - this.config.worldX;
    const dz = REUNION_CENTER.z - this.config.worldZ;
    const len = Math.hypot(dx, dz) || 1;
    return { x: this.config.worldX + (dx / len) * 1.6, z: this.config.worldZ + (dz / len) * 1.6 };
  }

  distanceTo(px, pz) {
    const dx = Math.max(0, Math.abs(px - this.config.worldX) - this.width * 0.45);
    const dz = Math.max(0, Math.abs(pz - this.config.worldZ) - this.depth * 0.45);
    return Math.hypot(dx, dz);
  }

  setCleared(val) {
    this.cleared = Boolean(val);
    if (this.starBadge) this.starBadge.visible = this.cleared;
  }

  triggerAction(message = '', celebrate = false) {
    this.state = celebrate ? 'celebrate' : 'action';
    this.actionTimer = this.actionDuration;
    this._play(celebrate ? 'emote-yes' : 'interact-right');
    if (message) this._setBubble(message, 'action');
  }

  /* ---------- 建構 ---------- */

  _buildShell() {
    // 地面光環
    this.proximityRing = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 0.9, 32),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0 })
    );
    this.proximityRing.rotation.x = -Math.PI / 2;
    this.proximityRing.position.y = 0.03;
    this.group.add(this.proximityRing);

    // 腳下陰影
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 20),
      new THREE.MeshBasicMaterial({ color: 0x100805, transparent: true, opacity: 0.32, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    this.group.add(shadow);

    // 模型容器：整個身體朝向圓心（圍爐桌）
    this.body = new THREE.Group();
    const dx = REUNION_CENTER.x - this.config.worldX;
    const dz = REUNION_CENTER.z - this.config.worldZ;
    this.body.rotation.y = Math.atan2(dx, dz);
    this.group.add(this.body);

    // 名牌（常駐顯示）
    this.nameplate = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createNameplateTexture(this.name, this.config.color),
        transparent: true,
        depthTest: false,
      })
    );
    this.nameplate.scale.set(1.5, 0.56, 1);
    this.nameplate.position.set(0, this.height + 0.42, 0);
    this.nameplate.renderOrder = 5;
    this.group.add(this.nameplate);

    // 通關星徽（名牌右上）
    this.starBadge = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.2, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.75,
        metalness: 0.35,
        roughness: 0.2,
      })
    );
    this.starBadge.position.set(0.78, this.height + 0.62, 0);
    this.starBadge.visible = false;
    this.group.add(this.starBadge);

    // 提示／說話氣泡
    this.bubbleSprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    this.bubbleSprite.position.set(0, this.height + 1.12, 0);
    this.bubbleSprite.scale.set(3.9, 0.85, 1);
    this.bubbleSprite.renderOrder = 6;
    this.bubbleSprite.visible = false;
    this.group.add(this.bubbleSprite);

    // 點擊感應區（罩住整個人）
    this.hitMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, this.height + 0.7, 1.3),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.hitMesh.position.y = (this.height + 0.7) / 2;
    this.hitMesh.userData.stallId = this.id;
    this.group.add(this.hitMesh);
  }

  async _loadModel() {
    try {
      const url = REUNION_MODEL_URLS[this.config.model] || REUNION_MODEL_URLS['male-a'];
      const { object, animations } = await assetLoader.createInstance(url, { targetHeight: this.height });
      this.body.add(object);

      if (animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(object);
        animations.forEach((clip) => {
          this.actions[clip.name] = this.mixer.clipAction(clip);
        });
        this._play('idle');
        if (this.mixer && this.activeAnim && this.actions[this.activeAnim]) {
          // 錯開起始時間，避免 14 個人像軍隊一樣同步呼吸
          this.actions[this.activeAnim].time = Math.random() * 2;
        }
      }
    } catch (err) {
      console.warn('親戚模型載入失敗:', this.id, err);
    }
  }

  _play(name) {
    if (!this.mixer) return;
    let target = name;
    if (!this.actions[target]) target = this.actions.idle ? 'idle' : Object.keys(this.actions)[0];
    if (!target || target === this.activeAnim) return;
    const next = this.actions[target];
    const prev = this.activeAnim ? this.actions[this.activeAnim] : null;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prev && prev !== next) prev.crossFadeTo(next, 0.2, true);
    this.activeAnim = target;
  }

  _setBubble(text, variant = 'prompt') {
    if (this.lastBubbleText === text && this.lastBubbleVariant === variant) {
      this.bubbleSprite.visible = true;
      return;
    }
    this.lastBubbleText = text;
    this.lastBubbleVariant = variant;
    if (this.bubbleSprite.material.map) this.bubbleSprite.material.map.dispose();
    this.bubbleSprite.material.map = createBubbleSpriteTexture(text, variant);
    this.bubbleSprite.material.needsUpdate = true;
    this.bubbleSprite.visible = true;
  }

  update(dt, isNearest) {
    this.time += dt;
    if (this.mixer) this.mixer.update(dt);

    if (this.actionTimer > 0) {
      this.actionTimer -= dt;
      if (this.actionTimer <= 0) {
        this.state = isNearest ? 'proximity' : 'idle';
        this.bubbleSprite.visible = false;
        this._play('idle');
      }
    } else {
      this.state = isNearest ? 'proximity' : 'idle';
    }

    const isAction = this.state === 'action' || this.state === 'celebrate';
    const focused = isNearest || this.isHovered;

    // 光環
    const targetOpacity = isAction ? 0.85 : focused ? 0.62 : 0;
    this.proximityRing.material.opacity += (targetOpacity - this.proximityRing.material.opacity) * Math.min(1, dt * 10);
    const pulse = 1 + Math.sin(this.time * 4.5) * 0.04;
    this.proximityRing.scale.set(pulse, pulse, 1);

    // 提示氣泡
    if (!isAction) {
      if (focused) this._setBubble(`點擊聽【${this.name}】說話`, 'prompt');
      else this.bubbleSprite.visible = false;
    }

    // 名牌輕輕浮動；被聚焦時放大一點
    const s = focused || isAction ? 1.16 : 1;
    this.nameplate.scale.set(1.5 * s, 0.56 * s, 1);
    this.nameplate.position.y = this.height + 0.42 + Math.sin(this.time * 2 + this.config.worldX) * 0.03;

    if (this.starBadge.visible) {
      this.starBadge.rotation.y = this.time * 2;
      this.starBadge.position.y = this.height + 0.62 + Math.sin(this.time * 3) * 0.06;
    }

    // 說話時身體微微上下（沒有 emote 動畫的模型也看得出在說話）
    this.body.position.y = isAction ? Math.abs(Math.sin(this.time * 9)) * 0.06 : 0;
  }
}

