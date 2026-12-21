import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SKIN_CATALOG, CHARACTER_SKINS, DEFAULT_SKIN_ID } from '../data/skinCatalog.js';
import { createProceduralSkin, createFallbackWalker, disposeObject3D } from './ProceduralSkins.js';
import { createBoneWalker } from './BoneRigWalker.js';
import { enhanceGltfMaterials } from './modelMaterials.js';

// 向下相容：其他模組仍可從 Player3D 匯入 CHARACTER_SKINS（資料已搬到 data/skinCatalog.js）
export { CHARACTER_SKINS };

/**
 * 3D 玩家角色控制器（採用 Kenney CC0 免費 Q版 3D 角色素材 + AnimationMixer 骨架動畫）
 * 支援四／八方向平滑移動、自動轉向、碰撞滑行、點擊地面尋路與角色造型切換
 */
export class Player3D {
  constructor() {
    this.group = new THREE.Group();
    this.modelRoot = new THREE.Group();
    this.group.add(this.modelRoot);

    this.radius = 0.62;
    this.speed = 7.4;
    this.stepSoundTimer = 0;
    this.isMoving = false;
    this.targetPos = null; // { x, z }

    this.loader = new GLTFLoader();
    this.mixer = null;
    this.actions = {};
    this.activeActionName = null;
    this.currentSkinId = DEFAULT_SKIN_ID;
    this.emoteTimer = 0;
    this.proc = null; // 程式建構角色的動畫控制器 { root, animate }
    this._loadToken = 0;

    // 地面陰影圓盤
    const shadowGeo = new THREE.CircleGeometry(0.62, 24);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x100805,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    this.group.add(shadow);

    // 初始面朝北方 (-Z)
    this.group.rotation.y = Math.PI;
    this.loadSkin(DEFAULT_SKIN_ID);
  }

  _clearModel() {
    while (this.modelRoot.children.length > 0) {
      const child = this.modelRoot.children[0];
      this.modelRoot.remove(child);
      if (this.proc && this.proc.disposable) disposeObject3D(child);
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.proc = null;
    this.actions = {};
    this.activeActionName = null;
  }

  loadSkin(skinId) {
    const skin = SKIN_CATALOG.find((s) => s.id === skinId) || SKIN_CATALOG[0];
    this.currentSkinId = skin.id;
    const token = ++this._loadToken; // 快速連續切換時，只採用最後一次請求

    // 程式建構的原創角色：同步建立，走路動畫由 proc.animate 驅動
    if (skin.kind === 'procedural') {
      const rig = createProceduralSkin(skin.builder);
      if (rig) {
        this._clearModel();
        this.modelRoot.add(rig.root);
        this.proc = { animate: rig.animate, disposable: true };
        return;
      }
      // builder 不存在 → 退回預設皮膚
      if (skin.id !== DEFAULT_SKIN_ID) {
        this.loadSkin(DEFAULT_SKIN_ID);
        return;
      }
    }

    this.loader.load(
      skin.url,
      (gltf) => {
        if (token !== this._loadToken) return; // 已被較新的切換取代
        // 清除舊模型
        this._clearModel();

        const model = gltf.scene;
        enhanceGltfMaterials(gltf, skin.url); // 疊上表面細節（只改材質，不影響骨架與動畫）
        // 移除模型內附、不該出現的節點（例如背景平面）
        (skin.hideNodes || []).forEach((name) => model.getObjectByName(name)?.removeFromParent());
        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material) {
              child.material.roughness = Math.max(0.55, child.material.roughness ?? 0.7);
            }
          }
        });

        // 依邊界盒自動縮放至合適遊戲身高 (~1.85 單位) 並貼齊地面 y=0
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const targetHeight = skin.targetHeight || 1.85;
        const scale = size.y > 0.01 ? targetHeight / size.y : 2.0;
        model.scale.setScalar(scale);

        const scaledBox = new THREE.Box3().setFromObject(model);
        model.position.y = -scaledBox.min.y;

        this.modelRoot.add(model);

        // 初始化骨架動畫
        if (gltf.animations && gltf.animations.length > 0) {
          this.mixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach((clip) => {
            const action = this.mixer.clipAction(clip);
            this.actions[clip.name] = action;
            // 其他來源的模型片段名稱不一定叫 walk / idle，用名稱關鍵字補上別名
            const lower = clip.name.toLowerCase();
            if (lower.includes('walk') && !this.actions.walk) this.actions.walk = action;
            if (lower.includes('idle') && !this.actions.idle) this.actions.idle = action;
          });
          this._playAction(this.isMoving ? 'walk' : 'idle', 0);
        }

        // 模型沒有走路動畫時，改用通用的蹦跳步伐，確保每個角色都會「走」
        if (!this.actions.walk) {
          this.proc = (skin.rig && createBoneWalker(model, skin.rig)) || createFallbackWalker(model);
        }
      },
      undefined,
      (err) => {
        console.warn('無法載入角色模型:', skin.url, err);
        // 模型檔不存在或損毀時，退回預設角色，避免角色消失
        if (token === this._loadToken && skin.id !== DEFAULT_SKIN_ID) this.loadSkin(DEFAULT_SKIN_ID);
      }
    );
  }

  _playAction(name, fadeDuration = 0.18) {
    if (!this.mixer) return;
    let targetName = name;
    if (!this.actions[targetName]) {
      targetName = this.actions.idle ? 'idle' : Object.keys(this.actions)[0];
    }
    if (!targetName || targetName === this.activeActionName) return;

    const nextAction = this.actions[targetName];
    const prevAction = this.activeActionName ? this.actions[this.activeActionName] : null;

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(targetName === 'walk' ? 1.25 : 1.0);
    nextAction.setEffectiveWeight(1.0);
    nextAction.play();

    if (prevAction && prevAction !== nextAction && fadeDuration > 0) {
      prevAction.crossFadeTo(nextAction, fadeDuration, true);
    }

    this.activeActionName = targetName;
  }

  triggerCelebrate() {
    if (this.proc) {
      this.emoteTimer = 1.2;
      return;
    }
    if (this.actions['emote-yes'] || this.actions.jump) {
      this.emoteTimer = 1.2;
      this._playAction(this.actions['emote-yes'] ? 'emote-yes' : 'jump', 0.12);
    }
  }

  setPosition(x, z) {
    this.group.position.set(x, 0, z);
    this.targetPos = null;
  }

  getPosition() {
    return { x: this.group.position.x, z: this.group.position.z };
  }

  /**
   * 顯示其他連線玩家時使用：位置由網路層決定，這裡只沿用既有的骨架／程式角色走路動畫，
   * 讓所有角色造型的動畫邏輯仍然只有一份（update() 是「本機玩家」專用，會處理輸入與碰撞）。
   */
  updateRemote(dt, moving) {
    if (this.mixer) this.mixer.update(dt);
    if (this.emoteTimer > 0) this.emoteTimer -= dt;
    this.isMoving = moving;
    if (moving) {
      this.emoteTimer = 0;
      this._playAction('walk', 0.15);
    } else if (this.emoteTimer <= 0) {
      this._playAction('idle', 0.2);
    }
    if (this.proc) this.proc.animate(dt, moving, this.emoteTimer > 0);
  }

  setMoveTarget(x, z) {
    this.targetPos = { x, z };
  }

  clearMoveTarget() {
    this.targetPos = null;
  }

  update(dt, inputVec, colliders, bounds, onStep) {
    if (this.mixer) {
      this.mixer.update(dt);
    }

    if (this.emoteTimer > 0) {
      this.emoteTimer -= dt;
    }

    let dx = inputVec.x;
    let dz = inputVec.z;

    if (Math.abs(dx) > 0.05 || Math.abs(dz) > 0.05) {
      this.targetPos = null;
    } else if (this.targetPos) {
      const tx = this.targetPos.x - this.group.position.x;
      const tz = this.targetPos.z - this.group.position.z;
      const dist = Math.hypot(tx, tz);
      if (dist > 0.25) {
        dx = tx / dist;
        dz = tz / dist;
      } else {
        this.targetPos = null;
      }
    }

    const len = Math.hypot(dx, dz);
    if (len > 0.01) {
      dx /= len;
      dz /= len;
      this.isMoving = true;
      this.emoteTimer = 0;
      this.stepSoundTimer += dt;
      if (this.stepSoundTimer >= 0.27) {
        this.stepSoundTimer = 0;
        if (onStep) onStep();
      }

      // 平滑旋轉面向移動方向
      const targetAngle = Math.atan2(dx, dz);
      let diff = targetAngle - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * Math.min(1, dt * 14);

      const stepX = dx * this.speed * dt;
      const stepZ = dz * this.speed * dt;

      this.group.position.x += stepX;
      this._resolveCollisions(colliders, bounds);

      this.group.position.z += stepZ;
      this._resolveCollisions(colliders, bounds);

      this._playAction('walk', 0.15);
    } else {
      this.isMoving = false;
      this.stepSoundTimer = 0.2;
      if (this.emoteTimer <= 0) {
        this._playAction('idle', 0.2);
      }
    }

    if (this.proc) {
      this.proc.animate(dt, this.isMoving, this.emoteTimer > 0);
    }
  }

  _resolveCollisions(colliders, bounds) {
    const pos = this.group.position;
    const pad = this.radius + 0.2;
    pos.x = Math.max(bounds.minX + pad, Math.min(bounds.maxX - pad, pos.x));
    pos.z = Math.max(bounds.minZ + pad, Math.min(bounds.maxZ - pad, pos.z));

    for (const box of colliders) {
      const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
      const distX = pos.x - closestX;
      const distZ = pos.z - closestZ;
      const distSq = distX * distX + distZ * distZ;

      if (distSq < this.radius * this.radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = this.radius - dist;
          pos.x += (distX / dist) * overlap;
          pos.z += (distZ / dist) * overlap;
        } else {
          pos.z += this.radius;
        }
      }
    }
  }
}
