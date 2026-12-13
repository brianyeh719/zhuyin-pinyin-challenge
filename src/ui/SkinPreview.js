import * as THREE from 'three';
import { createProceduralSkin, createFallbackWalker, disposeObject3D } from '../game/ProceduralSkins.js';
import { createBoneWalker } from '../game/BoneRigWalker.js';
import { assetLoader } from '../game/AssetLoader3D.js';
import { createPetActor } from '../game/PetModel.js';

/**
 * 商店用的 3D 角色預覽：獨立的小型 renderer，角色在原地循環播放走路動畫並緩慢旋轉。
 * canvas 一旦從 DOM 移除（視窗關閉），渲染迴圈會自動停止並釋放資源。
 */
export class SkinPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.camera.position.set(0, 1.45, 5.6);
    this.camera.lookAt(0, 0.95, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x8a6a50, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 5, 4);
    this.scene.add(key);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 40),
      new THREE.MeshBasicMaterial({ color: 0x3b2a20, transparent: true, opacity: 0.18 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.01;
    this.scene.add(floor);

    this.stage = new THREE.Group();
    this.scene.add(this.stage);

    this.clock = new THREE.Clock();
    this.anim = null; // { animate } | { mixer }
    this.current = null;
    this.disposed = false;
    this._token = 0;
    this._raf = requestAnimationFrame(() => this._tick());
  }

  async setSkin(skin) {
    const token = ++this._token;
    this._clearStage();
    this.current = skin.id;

    // 寵物目錄的項目（有叫聲欄位）：和遊戲內用同一套外型與走路動畫
    if (skin.sound) {
      try {
        const actor = await createPetActor(skin);
        if (this.disposed || token !== this._token) {
          actor.dispose();
          return;
        }
        actor.root.scale.multiplyScalar(1.35); // 寵物比角色小，預覽放大一點
        this.stage.add(actor.root);
        let time = 0;
        this.anim = {
          animate: (dt) => {
            time += dt;
            actor.update(dt, { moving: true, happy: false, time });
          },
          release: () => actor.dispose(),
        };
      } catch {
        // 載入失敗時保持空舞台
      }
      return;
    }

    if (skin.kind === 'procedural') {
      const rig = createProceduralSkin(skin.builder);
      if (!rig || token !== this._token) return;
      this.stage.add(rig.root);
      this.anim = { animate: rig.animate, disposable: true };
      return;
    }

    try {
      const { object, animations } = await assetLoader.createInstance(skin.url, {
        targetHeight: skin.targetHeight || 1.85,
        hideNodes: skin.hideNodes || [],
      });
      if (this.disposed || token !== this._token) return;
      this.stage.add(object);
      const walkClip = animations.find((c) => c.name.toLowerCase().includes('walk'));
      if (walkClip) {
        const mixer = new THREE.AnimationMixer(object);
        mixer.clipAction(walkClip).play();
        this.anim = { mixer };
      } else {
        // 沒有走路片段的模型：用通用蹦跳步伐預覽（與遊戲內一致）
        this.anim =
          (skin.rig && createBoneWalker(object.children[0], skin.rig)) || createFallbackWalker(object.children[0]);
      }
    } catch {
      // 載入失敗時保持空舞台
    }
  }

  _clearStage() {
    this.anim?.release?.();
    while (this.stage.children.length > 0) {
      const child = this.stage.children[0];
      this.stage.remove(child);
      if (this.anim && this.anim.disposable) disposeObject3D(child);
    }
    this.anim = null;
  }

  _resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const pr = this.renderer.getPixelRatio();
    if (this.canvas.width !== Math.round(w * pr) || this.canvas.height !== Math.round(h * pr)) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  _tick() {
    if (this.disposed) return;
    if (!this.canvas.isConnected) {
      this.dispose();
      return;
    }
    this._raf = requestAnimationFrame(() => this._tick());

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this._resize();
    this.stage.rotation.y += dt * 0.7;
    if (this.anim) {
      if (this.anim.animate) this.anim.animate(dt, true, false);
      if (this.anim.mixer) this.anim.mixer.update(dt);
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this._raf);
    this._token++;
    this._clearStage();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
