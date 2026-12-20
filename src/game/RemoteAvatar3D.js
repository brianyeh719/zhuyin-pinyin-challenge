import * as THREE from 'three';
import { Player3D } from './Player3D.js';
import { PetDog3D } from './PetDog3D.js';

function makeNameTag(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  ctx.font = '700 44px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(50, 24, 18, .82)';
  ctx.roundRect(10, 12, 492, 88, 42);
  ctx.fill();
  ctx.fillStyle = '#fff8df';
  ctx.fillText((name || '同學').slice(0, 10), 256, 58);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  tag.center.set(0.5, 0);
  tag.position.y = 2.4;
  tag.scale.set(2.8, 0.62, 1);
  tag.renderOrder = 25;
  return tag;
}

/** A display-only player. Physics remains local; remote transforms are interpolated. */
export class RemoteAvatar3D {
  constructor(id, profile = {}) {
    this.id = id;
    this.player = new Player3D();
    this.pet = new PetDog3D();
    this.nameTag = makeNameTag(profile.name);
    this.player.group.add(this.nameTag);
    this.zone = null;
    this.target = null;
    this.lastSkin = null;
    this.lastPet = null;
    this.initialized = false;
  }

  addTo(scene) {
    scene.add(this.player.group, this.pet.group);
  }

  removeFrom(scene) {
    scene.remove(this.player.group, this.pet.group);
  }

  apply(state) {
    if (!state || !Number.isFinite(state.x) || !Number.isFinite(state.z)) return;
    this.zone = state.zone;
    this.target = state;
    if (state.skin && state.skin !== this.lastSkin) {
      this.lastSkin = state.skin;
      this.player.loadSkin(state.skin);
    }
    if (state.pet && state.pet !== this.lastPet) {
      this.lastPet = state.pet;
      this.pet.setPet(state.pet);
    }
    if (!this.initialized) {
      this.initialized = true;
      this.player.group.position.set(state.x, 0, state.z);
      this.player.group.rotation.y = state.yaw || 0;
      this.pet.reset();
    }
  }

  update(dt, activeZone, bounds) {
    const visible = this.zone === activeZone;
    this.player.group.visible = visible;
    this.pet.group.visible = visible;
    if (!visible || !this.target) return;

    const p = this.player.group.position;
    const distance = Math.hypot(this.target.x - p.x, this.target.z - p.z);
    const alpha = distance > 6 ? 1 : Math.min(1, dt * 11);
    p.x += (this.target.x - p.x) * alpha;
    p.z += (this.target.z - p.z) * alpha;

    let turn = (this.target.yaw || 0) - this.player.group.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.player.group.rotation.y += turn * Math.min(1, dt * 12);
    this.player.updateRemoteAnimation(dt, distance > 0.035 || Boolean(this.target.moving));
    this.pet.update(dt, { x: p.x, z: p.z }, [], bounds);
  }
}
