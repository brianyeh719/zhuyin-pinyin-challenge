import * as THREE from 'three';
import { Player3D } from './Player3D.js';
import { PetDog3D } from './PetDog3D.js';

/**
 * 其他連線玩家在 3D 場景中的樣子：角色造型、走路動畫、跟隨的寵物、頭上的名牌。
 *
 * 只負責「顯示」，不認識網路：
 *   sync(roster)  — 名單變動時呼叫（誰在房間、各自的造型／寵物／名稱）
 *   update(dt, zone, states, colliders, bounds) — 每一幀呼叫；states 是 id → { zone, x, z, yaw, moving }
 * 角色動畫直接重用 Player3D（updateRemote），寵物重用 PetDog3D，所以新增造型或寵物時這裡不用改。
 * 不在同一個場景的玩家會被隱藏；遠端玩家沒有碰撞（可以互相穿過，不會被擋住路）。
 */

const SNAP_DISTANCE = 7; // 一次位移超過這個距離＝傳送（換場景或網路卡頓後追上），直接瞬移
const SMOOTHING = 14; // 越大越快貼近目標位置
const MOVE_CATCHUP = 0.15; // 與目標位置還差這麼遠，就算對方已停下也繼續播走路（直到追上）

function makeNameTag(text, isHost) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.5, 0.7, 1);
  sprite.renderOrder = 999;
  sprite.userData = { canvas, tex, text: null, isHost: null };
  redrawNameTag(sprite, text, isHost);
  return sprite;
}

function redrawNameTag(sprite, text, isHost) {
  const d = sprite.userData;
  if (d.text === text && d.isHost === isHost) return;
  d.text = text;
  d.isHost = isHost;
  const ctx = d.canvas.getContext('2d');
  const { width: w, height: h } = d.canvas;
  ctx.clearRect(0, 0, w, h);
  const label = (isHost ? '👑 ' : '') + text;
  ctx.font = '600 32px "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif';
  const tw = Math.min(w - 12, ctx.measureText(label).width + 34);
  const x = (w - tw) / 2;
  ctx.fillStyle = 'rgba(38, 22, 14, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x, 10, tw, 52, 26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 214, 160, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fff4e2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, 37, w - 40);
  d.tex.needsUpdate = true;
}

class RemoteAvatar {
  constructor(id, scene) {
    this.id = id;
    this.scene = scene;
    this.player = new Player3D();
    this.pet = new PetDog3D();
    this.tag = makeNameTag('', false);
    this.tag.position.y = 2.55;
    this.player.group.add(this.tag);
    this.zone = null;
    this.pos = null; // 目前顯示的位置
    this.skin = this.player.currentSkinId;
    this.petId = this.pet.petId;
    scene.add(this.player.group);
    scene.add(this.pet.group);
    this.player.group.visible = false;
    this.pet.group.visible = false;
  }

  setRoster({ skin, pet, name, isHost }) {
    if (skin && skin !== this.skin) {
      this.skin = skin;
      this.player.loadSkin(skin);
    }
    if (pet && pet !== this.petId) {
      this.petId = pet;
      this.pet.setPet(pet);
    }
    redrawNameTag(this.tag, name || '玩家', !!isHost);
  }

  update(dt, activeZone, state, colliders, bounds) {
    const visible = !!state && state.zone === activeZone;
    this.player.group.visible = visible;
    this.pet.group.visible = visible;
    if (!visible) {
      this.pos = null; // 回到這個場景時直接出現在正確位置
      return;
    }

    const g = this.player.group;
    if (!this.pos) {
      this.pos = { x: state.x, z: state.z };
      g.position.set(state.x, 0, state.z);
      g.rotation.y = state.yaw;
      this.pet.reset();
    }

    const dx = state.x - this.pos.x;
    const dz = state.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SNAP_DISTANCE) {
      this.pos.x = state.x;
      this.pos.z = state.z;
      this.pet.reset();
    } else {
      const k = 1 - Math.exp(-dt * SMOOTHING);
      this.pos.x += dx * k;
      this.pos.z += dz * k;
    }
    g.position.set(this.pos.x, 0, this.pos.z);

    // 面向：走動時順著對方回報的方向（取最短弧線）轉過去
    let diff = state.yaw - g.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    g.rotation.y += diff * Math.min(1, dt * 12);

    // 對方還在走、或我這邊還沒追上他的位置，都播走路動畫
    this.player.updateRemote(dt, !!state.moving || dist > MOVE_CATCHUP);
    this.pet.update(dt, this.pos, colliders, bounds);
  }

  celebrate() {
    this.player.triggerCelebrate();
  }

  dispose() {
    this.scene.remove(this.player.group);
    this.scene.remove(this.pet.group);
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }
}

export class RemotePlayers3D {
  constructor(scene) {
    this.scene = scene;
    this.avatars = new Map();
  }

  get size() {
    return this.avatars.size;
  }

  /** @param {{id:string,name:string,skin:string,pet:string,isHost:boolean}[]} roster 不含自己 */
  sync(roster) {
    const ids = new Set(roster.map((r) => r.id));
    this.avatars.forEach((avatar, id) => {
      if (!ids.has(id)) {
        avatar.dispose();
        this.avatars.delete(id);
      }
    });
    roster.forEach((r) => {
      let avatar = this.avatars.get(r.id);
      if (!avatar) {
        avatar = new RemoteAvatar(r.id, this.scene);
        this.avatars.set(r.id, avatar);
      }
      avatar.setRoster(r);
    });
  }

  update(dt, activeZone, states, colliders, bounds) {
    this.avatars.forEach((avatar, id) => avatar.update(dt, activeZone, states.get(id), colliders, bounds));
  }

  celebrate(id) {
    this.avatars.get(id)?.celebrate();
  }

  clear() {
    this.avatars.forEach((a) => a.dispose());
    this.avatars.clear();
  }
}
