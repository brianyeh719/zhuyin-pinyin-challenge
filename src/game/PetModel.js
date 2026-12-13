import * as THREE from 'three';
import { assetLoader } from './AssetLoader3D.js';
import { disposeObject3D } from './ProceduralSkins.js';

/**
 * 寵物外型與動畫。遊戲內（PetDog3D）與商店預覽（SkinPreview）共用。
 * 只負責「長什麼樣子、怎麼動」，跟隨、點擊、對話氣泡都在 PetDog3D。
 *
 * createPetActor(pet) → { root, update(dt, state), dispose() }
 * state: { moving, happy, speed, moveBlend, gait, time }
 */

const GLB_SCALE = 0.65; // 全部寵物用同一個倍率，保留模型之間原本的比例
const FADE_SECONDS = 0.15;

export async function createPetActor(pet) {
  return pet.kind === 'dog' ? createDogActor() : createGlbActor(pet);
}

async function createGlbActor(pet) {
  const { object, animations } = await assetLoader.createInstance(pet.url);
  object.scale.setScalar(GLB_SCALE);

  const mixer = new THREE.AnimationMixer(object);
  const actions = {};
  for (const name of ['idle', 'walk', 'dance']) {
    const clip = animations.find((c) => c.name === name);
    if (clip) actions[name] = mixer.clipAction(clip);
  }
  let current = null;
  const play = (name) => {
    const next = actions[name];
    if (!next || next === current) return;
    next.reset().fadeIn(FADE_SECONDS).play();
    current?.fadeOut(FADE_SECONDS);
    current = next;
  };
  play('idle');

  return {
    root: object,
    update(dt, { moving, happy, speed = 3.5 }) {
      // 點擊動畫優先，其次走路，否則待機
      play(happy ? 'dance' : moving ? 'walk' : 'idle');
      actions.walk?.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / 3.5, 0.8, 1.5));
      mixer.update(dt);
    },
    // 幾何與材質由 assetLoader 快取共用，不在這裡釋放
    dispose() {
      mixer.stopAllAction();
    },
  };
}

function createDogActor() {
  const root = new THREE.Group();
  const parts = {};
  buildDog(root, parts);

  return {
    root,
    update(dt, { moving, happy, moveBlend = 1, gait, time }) {
      // 預覽沒有實際位移，用時間推步伐
      const step = gait ?? time * 11;
      // 對角線的腳同時擺動
      parts.legs.forEach((leg, i) => {
        const phase = i === 0 || i === 3 ? 0 : Math.PI;
        leg.rotation.x = Math.sin(step + phase) * 0.6 * moveBlend;
      });
      parts.tail.rotation.z = Math.sin(time * (happy || moving ? 16 : 6)) * (happy ? 0.8 : 0.4);
      parts.head.rotation.z = happy ? Math.sin(time * 9) * 0.18 : Math.sin(time * 1.4) * 0.05;
      parts.body.position.y =
        (happy ? Math.abs(Math.sin(time * 10)) * 0.22 : 0) + Math.abs(Math.sin(step)) * 0.05 * moveBlend;
    },
    dispose() {
      disposeObject3D(root);
    },
  };
}

function buildDog(root, parts) {
  const material = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const tan = material(0xe0a15a);
  const cream = material(0xfff1d6);
  const brown = material(0x8a5530);
  const dark = material(0x2a1a12);
  const red = material(0xd9362b);

  const box = (parent, mat, [w, h, d], [x, y, z]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const joint = (parent, x, y, z) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  parts.body = joint(root, 0, 0, 0);
  box(parts.body, tan, [0.46, 0.38, 0.7], [0, 0.45, -0.04]);
  box(parts.body, cream, [0.36, 0.14, 0.56], [0, 0.29, 0]);
  box(parts.body, red, [0.48, 0.09, 0.14], [0, 0.6, 0.27]); // 項圈
  box(parts.body, material(0xfde047), [0.1, 0.11, 0.04], [0, 0.52, 0.36]); // 名牌

  // 頭（口鼻朝 +Z）
  parts.head = joint(parts.body, 0, 0.78, 0.32);
  box(parts.head, tan, [0.52, 0.46, 0.42], [0, 0.05, 0]);
  box(parts.head, cream, [0.3, 0.2, 0.2], [0, -0.07, 0.27]);
  box(parts.head, dark, [0.12, 0.09, 0.06], [0, 0.0, 0.39]);
  box(parts.head, material(0xf2808a), [0.1, 0.03, 0.08], [0, -0.17, 0.34]); // 舌頭
  for (const side of [-1, 1]) {
    box(parts.head, dark, [0.07, 0.09, 0.03], [side * 0.13, 0.11, 0.22]);
    const ear = box(parts.head, brown, [0.13, 0.32, 0.2], [side * 0.31, 0.08, -0.02]);
    ear.rotation.z = side * 0.25;
  }

  // 四隻腳：左前、右前、左後、右後
  parts.legs = [[-0.15, 0.22], [0.15, 0.22], [-0.15, -0.3], [0.15, -0.3]].map(([x, z]) => {
    const leg = joint(parts.body, x, 0.3, z);
    box(leg, tan, [0.13, 0.26, 0.14], [0, -0.11, 0]);
    box(leg, cream, [0.14, 0.08, 0.18], [0, -0.26, 0.02]);
    return leg;
  });

  parts.tail = joint(parts.body, 0, 0.6, -0.38);
  const tail = box(parts.tail, brown, [0.12, 0.36, 0.12], [0, 0.14, -0.06]);
  tail.rotation.x = -0.45;
}
