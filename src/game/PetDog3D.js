import * as THREE from 'three';
import { PET_DOG_LINES } from '../data/petDogLines.js';
import { getPet, DEFAULT_PET_ID } from '../data/petCatalog.js';
import { createPetActor } from './PetModel.js';

/**
 * 跟隨玩家的小寵物。外型與動畫在 PetModel.js，可用 setPet(id) 更換；
 * 類別名稱沿用最早只有小狗時的 PetDog3D。
 *
 * 跟隨方式：記錄玩家走過的「腳印」，小狗沿著腳印走。玩家走得過的路一定沒有障礙物，
 * 所以小狗不需要自己的碰撞判定，也能過橋、繞過攤位。
 * 只能用滑鼠點擊互動：它不在 World3D 的攤位清單裡，因此 E 鍵／互動鈕完全碰不到它。
 */

const START_DISTANCE = 3.6; // 玩家走遠超過這個路徑距離，小狗才起身跟上
const STOP_DISTANCE = 1.6; // 追到這麼近就停下
const BASE_SPEED = 2.8;
const MAX_SPEED = 5.2; // 刻意比玩家（7.4）慢，看起來是小跑步跟著
const ACCELERATION = 9; // 起步時逐漸加速
const TELEPORT_DISTANCE = 2.5; // 玩家單一影格移動超過這個距離＝傳送，小狗直接跟過去
const BUBBLE_SECONDS = 4.5;
const DOG_RADIUS = 0.4; // 只用來挑選傳送後的落腳點
// 傳送後的落腳點候選（相對玩家），依序找第一個沒有障礙物的位置
const SPAWN_OFFSETS = [[1.3, 0.6], [-1.3, 0.6], [0, 1.4], [1.3, -0.6], [-1.3, -0.6], [0, -1.4]];

export class PetDog3D {
  constructor() {
    this.group = new THREE.Group();
    this.trail = [];
    this.following = false;
    this.speed = 0;
    this.lastPlayer = null;
    this.time = 0;
    this.gait = 0;
    this.moveBlend = 0;
    this.happyTimer = 0;
    this.bubbleTimer = 0;
    this.lastLineIndex = -1;
    this.actor = null;
    this.petId = null;
    this._buildShell();
    this.setPet(DEFAULT_PET_ID);
  }

  /** 更換寵物；模型載入完成前保留原本那隻 */
  async setPet(id) {
    const pet = getPet(id);
    if (!pet || id === this.petId) return;
    this.petId = id;
    this.bubbleTimer = 0;
    this.bubble.visible = false;
    try {
      const actor = await createPetActor(pet);
      if (this.petId !== id) {
        actor.dispose(); // 載入期間又換了別隻
        return;
      }
      if (this.actor) {
        this.group.remove(this.actor.root);
        this.actor.dispose();
      }
      this.actor = actor;
      this.group.add(actor.root);
    } catch (err) {
      console.warn('寵物模型載入失敗:', id, err);
      if (this.petId === id) this.petId = null; // 允許重試
    }
  }

  /** 下一個影格把小狗放回玩家身邊（切換區域時呼叫） */
  reset() {
    this.lastPlayer = null;
    this.bubbleTimer = 0;
    this.bubble.visible = false;
  }

  /** 被滑鼠點擊：隨機說一句話（不會和上一句相同） */
  speak() {
    let i = Math.floor(Math.random() * (PET_DOG_LINES.length - 1));
    if (i >= this.lastLineIndex && this.lastLineIndex >= 0) i += 1;
    this.lastLineIndex = i;
    const sound = getPet(this.petId)?.sound || '嗨';
    this._setBubble(PET_DOG_LINES[i].replace('{sound}', sound));
    this.bubbleTimer = BUBBLE_SECONDS;
    this.happyTimer = 1.2;
  }

  update(dt, playerPos, colliders, bounds) {
    this.time += dt;
    const pos = this.group.position;

    const jumped =
      !this.lastPlayer || Math.hypot(playerPos.x - this.lastPlayer.x, playerPos.z - this.lastPlayer.z) > TELEPORT_DISTANCE;
    this.lastPlayer = { x: playerPos.x, z: playerPos.z };
    if (jumped) this._placeNear(playerPos, colliders, bounds);

    this._recordTrail(playerPos);
    const moved = this._followTrail(dt, playerPos);
    this._animate(dt, moved, playerPos);
  }

  _placeNear(p, colliders, bounds) {
    const isFree = (x, z) =>
      x > bounds.minX + 0.8 &&
      x < bounds.maxX - 0.8 &&
      z > bounds.minZ + 0.8 &&
      z < bounds.maxZ - 0.8 &&
      !colliders.some(
        (b) => x > b.minX - DOG_RADIUS && x < b.maxX + DOG_RADIUS && z > b.minZ - DOG_RADIUS && z < b.maxZ + DOG_RADIUS
      );
    const spot = SPAWN_OFFSETS.map(([dx, dz]) => [p.x + dx, p.z + dz]).find(([x, z]) => isFree(x, z)) || [p.x, p.z];
    this.group.position.set(spot[0], 0, spot[1]);
    this.group.rotation.y = Math.atan2(p.x - spot[0], p.z - spot[1]);
    this.trail = [{ x: p.x, z: p.z }];
    this.following = false;
    this.speed = 0;
  }

  _recordTrail(p) {
    // 玩家走回舊腳印時，砍掉多繞的那一圈，小狗才不會傻傻地重走一遍
    const loop = this.trail.findIndex((q) => Math.hypot(p.x - q.x, p.z - q.z) < 0.15);
    if (loop >= 0) {
      this.trail.length = loop + 1;
      return;
    }
    const last = this.trail[this.trail.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) >= 0.2) this.trail.push({ x: p.x, z: p.z });
  }

  /** 沿腳印前進，回傳這個影格走了多遠 */
  _followTrail(dt, playerPos) {
    const pos = this.group.position;
    let length = 0;
    let prev = pos;
    for (const q of [...this.trail, playerPos]) {
      length += Math.hypot(q.x - prev.x, q.z - prev.z);
      prev = q;
    }

    if (length > START_DISTANCE) this.following = true;
    const excess = length - STOP_DISTANCE;
    if (excess <= 0.02) this.following = false;
    if (!this.following) {
      this.speed = 0;
      return 0;
    }

    // 落後越多跑越快，但有上限
    const targetSpeed = Math.min(MAX_SPEED, BASE_SPEED + excess * 0.8);
    this.speed = Math.min(targetSpeed, this.speed + ACCELERATION * dt);
    let budget = Math.min(excess, this.speed * dt);
    const total = budget;
    while (budget > 0 && this.trail.length) {
      const q = this.trail[0];
      const dx = q.x - pos.x;
      const dz = q.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001) this._turnToward(dx, dz, dt);
      if (d <= budget) {
        pos.x = q.x;
        pos.z = q.z;
        budget -= d;
        this.trail.shift();
      } else {
        pos.x += (dx / d) * budget;
        pos.z += (dz / d) * budget;
        budget = 0;
      }
    }
    return total - budget;
  }

  _turnToward(dx, dz, dt) {
    let diff = Math.atan2(dx, dz) - this.group.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.group.rotation.y += diff * Math.min(1, dt * 12);
  }

  _animate(dt, moved, playerPos) {
    const moving = moved > 0.005;
    this.moveBlend += ((moving ? 1 : 0) - this.moveBlend) * Math.min(1, dt * 10);
    this.gait += moved * 5.5;
    if (!moving) this._turnToward(playerPos.x - this.group.position.x, playerPos.z - this.group.position.z, dt * 0.4);

    const happy = this.happyTimer > 0;
    if (happy) this.happyTimer -= dt;

    this.actor?.update(dt, {
      moving,
      happy,
      speed: this.speed,
      moveBlend: this.moveBlend,
      gait: this.gait,
      time: this.time,
    });

    if (this.bubbleTimer > 0) {
      this.bubbleTimer -= dt;
      if (this.bubbleTimer <= 0) this.bubble.visible = false;
    }
  }

  _buildShell() {
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.4, 20),
      new THREE.MeshBasicMaterial({ color: 0x100805, transparent: true, opacity: 0.3, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    this.group.add(shadow);

    // 點擊感應區（比外型略大，比較好點）
    this.hitMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 1.25, 1.2),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.hitMesh.position.y = 0.62;
    this.group.add(this.hitMesh);

    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    this.bubble.center.set(0.5, 0); // 以下緣對齊，氣泡往上長
    this.bubble.position.set(0, 1.35, 0);
    this.bubble.scale.set(4.2, 1.45, 1);
    this.bubble.renderOrder = 30; // 蓋在攤位氣泡上面
    this.bubble.visible = false;
    this.group.add(this.bubble);
  }

  _setBubble(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 176;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(8, 8, 496, 136, 32);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath(); // 指向小狗的小尖角
    ctx.moveTo(232, 142);
    ctx.lineTo(256, 172);
    ctx.lineTo(280, 142);
    ctx.fill();

    ctx.fillStyle = '#78350f';
    ctx.font = 'bold 32px "Microsoft JhengHei", "PingFang TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 中文逐字換行，行首不放標點
    const total = ctx.measureText(text).width;
    const maxWidth = Math.min(450, total / Math.ceil(total / 450) + 32); // 讓各行長度接近
    const lines = [''];
    for (const ch of text) {
      const current = lines[lines.length - 1];
      if (ctx.measureText(current + ch).width > maxWidth && !'，。！？、」）'.includes(ch)) lines.push(ch);
      else lines[lines.length - 1] = current + ch;
    }
    lines.forEach((line, i) => ctx.fillText(line, 256, 76 + (i - (lines.length - 1) / 2) * 44));

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.bubble.material.map?.dispose();
    this.bubble.material.map = tex;
    this.bubble.material.needsUpdate = true;
    this.bubble.visible = true;
  }
}
