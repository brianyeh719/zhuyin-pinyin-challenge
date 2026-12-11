import * as THREE from 'three';
import { getSurfaceBump } from './surfaceTextures.js';

/**
 * 程式建構的原創 Q版角色（不需外部模型檔）。
 * 每個 builder 回傳 { root, animate(dt, moving, celebrating) }：
 *  - 角色面向 +Z、腳底貼齊 y=0，與現有 GLB 角色的座標約定一致
 *  - animate 由 Player3D.update 每幀呼叫，負責走路／待機／慶祝動畫
 */

/* ---------- 小工具 ---------- */

// 共用的細緻布料／毛絨凹凸（只影響光影，不改變顏色），所有程式角色共用同一張
let feltBump = null;
const getFeltBump = () => {
  if (!feltBump) {
    feltBump = getSurfaceBump('felt');
    feltBump.repeat.set(5, 5);
  }
  return feltBump;
};

const std = (color, opts = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, bumpMap: getFeltBump(), bumpScale: 0.35, ...opts });

function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function sphere(r, material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = mesh(new THREE.SphereGeometry(r, 20, 14), material, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

function pivot(x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  return g;
}

/** 橢球表面（正面）的 z 座標，讓五官貼在頭部表面上 */
function frontZ(R, x, dy, sx = 1, sy = 1, sz = 1) {
  const v = R * R - (x / sx) ** 2 - (dy / sy) ** 2;
  return Math.sqrt(Math.max(0, v)) * sz;
}

const BLACK = () => std(0x1b1b22, { roughness: 0.35 });
const WHITE = () => std(0xffffff, { roughness: 0.4 });

/** 在 parent 上加一對眼睛（黑色瞳孔＋小高光），貼在以 (cx,cy,cz) 為中心的橢球頭上 */
function addEyes(parent, { R, cy = 0, cz = 0, spacing = 0.2, dy = 0.04, size = 0.065, sx = 1, sy = 1, sz = 1 }) {
  const black = BLACK();
  const white = WHITE();
  [-1, 1].forEach((side) => {
    const x = side * spacing;
    const z = cz + frontZ(R, x, dy, sx, sy, sz) * 0.97;
    const eye = sphere(size, black, x, cy + dy, z, 1, 1.25, 0.6);
    const glint = sphere(size * 0.36, white, x + size * 0.28, cy + dy + size * 0.5, z + size * 0.35);
    parent.add(eye, glint);
  });
}

function addSmile(parent, x, y, z, radius = 0.09, color = 0x3a2418) {
  const smile = mesh(new THREE.TorusGeometry(radius, radius * 0.17, 6, 14, Math.PI), std(color), x, y, z);
  smile.rotation.z = Math.PI; // 弧口朝上 → 微笑
  smile.castShadow = false;
  parent.add(smile);
  return smile;
}

/**
 * 共用走路動畫器：
 *  - 腿／手臂前後擺動（左右相位相反），身體上下顛簸＋左右微擺
 *  - 待機時輕微呼吸；慶祝時雙手高舉並跳躍
 *  - blend 平滑過渡，停下來時四肢會自然收回
 */
function createAnimator(rig, cfg = {}) {
  const {
    legSwing = 0.8,
    armSwing = 0.7,
    bob = 0.06,
    sway = 0.04,
    speed = 11,
    breathe = 0.012,
    extra = null,
  } = cfg;
  const { root, body, legL, legR, armL, armR } = rig;
  const bodyBaseY = body ? body.position.y : 0;

  let phase = 0;
  let blend = 0;
  let celebrate = 0;
  let t = 0;

  return (dt, moving, celebrating) => {
    t += dt;
    const k = Math.min(1, dt * 10);
    blend += ((moving ? 1 : 0) - blend) * k;
    celebrate += ((celebrating ? 1 : 0) - celebrate) * Math.min(1, dt * 12);
    phase += dt * speed * blend;

    const s = Math.sin(phase);
    const walkW = blend * (1 - celebrate);

    if (legL) legL.rotation.x = s * legSwing * walkW;
    if (legR) legR.rotation.x = -s * legSwing * walkW;

    const armWalkL = -s * armSwing * walkW;
    const armWalkR = s * armSwing * walkW;
    if (armL) armL.rotation.x = armWalkL * (1 - celebrate) + -2.7 * celebrate;
    if (armR) armR.rotation.x = armWalkR * (1 - celebrate) + -2.7 * celebrate;

    if (body) {
      body.position.y =
        bodyBaseY +
        Math.abs(s) * bob * walkW +
        Math.sin(t * 2.2) * breathe * (1 - blend);
      body.rotation.z = Math.sin(phase) * sway * walkW;
    }
    root.position.y = Math.abs(Math.sin(t * 9)) * 0.32 * celebrate;

    if (extra) extra({ t, phase, blend, walkW, celebrate, dt });
  };
}

/* ============================================================
   1. 小機：鐵皮機器人
   ============================================================ */
function buildRobot() {
  const root = new THREE.Group();
  const metal = std(0xb7c3d4, { metalness: 0.55, roughness: 0.35 });
  const dark = std(0x4a5568, { metalness: 0.5, roughness: 0.45 });
  const accent = std(0xff7b54, { roughness: 0.4 });
  const glow = std(0x66f0ff, { emissive: 0x33d9ff, emissiveIntensity: 1.4 });

  const makeLeg = (x) => {
    const p = pivot(x, 0.62, 0);
    p.add(mesh(new THREE.BoxGeometry(0.2, 0.5, 0.24), dark, 0, -0.25, 0));
    p.add(mesh(new THREE.BoxGeometry(0.3, 0.12, 0.42), accent, 0, -0.56, 0.06));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.2);
  const legR = makeLeg(0.2);

  const body = pivot(0, 0, 0);
  root.add(body);
  body.add(mesh(new THREE.BoxGeometry(0.72, 0.62, 0.5), metal, 0, 0.93, 0));
  body.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.04), glow, 0, 0.95, 0.26)); // 胸口燈
  body.add(mesh(new THREE.BoxGeometry(0.76, 0.1, 0.54), dark, 0, 0.64, 0)); // 腰帶

  const head = pivot(0, 1.25, 0);
  body.add(head);
  head.add(mesh(new THREE.BoxGeometry(0.66, 0.5, 0.52), metal, 0, 0.25, 0));
  head.add(mesh(new THREE.BoxGeometry(0.5, 0.26, 0.04), BLACK(), 0, 0.27, 0.27)); // 面罩
  [-0.12, 0.12].forEach((x) => head.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.04), glow, x, 0.27, 0.3)));
  head.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8), dark, 0, 0.58, 0));
  const antennaBall = sphere(0.06, accent, 0, 0.68, 0);
  head.add(antennaBall);

  const makeArm = (x) => {
    const p = pivot(x, 1.17, 0);
    p.add(mesh(new THREE.BoxGeometry(0.14, 0.46, 0.16), dark, 0, -0.22, 0));
    p.add(sphere(0.1, accent, 0, -0.5, 0));
    body.add(p);
    return p;
  };
  const armL = makeArm(-0.47);
  const armR = makeArm(0.47);

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.7,
    armSwing: 0.65,
    bob: 0.05,
    speed: 12,
    extra: ({ t, walkW }) => {
      antennaBall.position.x = Math.sin(t * 9) * 0.05 * walkW;
      head.rotation.y = Math.sin(t * 1.3) * 0.12 * (1 - walkW);
    },
  });
  return { root, animate };
}

/* ============================================================
   2. 喵喵：橘色虎斑貓
   ============================================================ */
function buildCat() {
  const root = new THREE.Group();
  const fur = std(0xf0a050);
  const furDark = std(0xc9772c);
  const belly = std(0xfff0d6);
  const pink = std(0xff9bb3);

  const makeLeg = (x) => {
    const p = pivot(x, 0.42, 0);
    p.add(mesh(new THREE.CapsuleGeometry(0.1, 0.2, 4, 8), fur, 0, -0.2, 0));
    p.add(sphere(0.13, belly, 0, -0.36, 0.05, 1, 0.7, 1.2));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.18);
  const legR = makeLeg(0.18);

  const body = pivot(0, 0, 0);
  root.add(body);
  body.add(sphere(0.42, fur, 0, 0.8, 0, 1, 1.12, 0.95));
  body.add(sphere(0.3, belly, 0, 0.74, 0.22, 1, 1.1, 0.5));
  [-0.12, 0.12].forEach((x) => body.add(mesh(new THREE.BoxGeometry(0.06, 0.2, 0.02), furDark, x, 0.98, 0.37)));

  const head = pivot(0, 1.28, 0.02);
  body.add(head);
  const HR = 0.5;
  head.add(sphere(HR, fur, 0, 0, 0, 1.08, 0.9, 0.96));
  [-1, 1].forEach((side) => {
    const ear = mesh(new THREE.ConeGeometry(0.17, 0.3, 4), fur, side * 0.3, 0.42, -0.02);
    ear.rotation.z = -side * 0.28;
    head.add(ear);
    const inner = mesh(new THREE.ConeGeometry(0.09, 0.18, 4), pink, side * 0.3, 0.4, 0.06);
    inner.rotation.z = -side * 0.28;
    head.add(inner);
  });
  addEyes(head, { R: HR, spacing: 0.2, dy: 0.03, size: 0.07, sx: 1.08, sy: 0.9, sz: 0.96 });
  head.add(sphere(0.04, pink, 0, -0.06, frontZ(HR, 0, -0.06, 1.08, 0.9, 0.96) * 0.99));
  addSmile(head, 0, -0.1, frontZ(HR, 0, -0.1, 1.08, 0.9, 0.96) * 0.98, 0.06);
  [-1, 1].forEach((side) => {
    [-0.04, 0.03].forEach((dy) => {
      const w = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.26, 4), WHITE(), side * 0.38, -0.08 + dy, 0.4);
      w.rotation.z = Math.PI / 2 + side * 0.12 * (dy > 0 ? -1 : 1);
      w.castShadow = false;
      head.add(w);
    });
  });

  const makeArm = (x) => {
    const p = pivot(x, 1.0, 0.02);
    p.add(mesh(new THREE.CapsuleGeometry(0.08, 0.2, 4, 8), fur, 0, -0.17, 0));
    p.add(sphere(0.1, belly, 0, -0.34, 0.02));
    body.add(p);
    return p;
  };
  const armL = makeArm(-0.4);
  const armR = makeArm(0.4);

  // 尾巴：兩節，走路時左右甩動
  const tail = pivot(0, 0.62, -0.38);
  body.add(tail);
  const tail1 = mesh(new THREE.CapsuleGeometry(0.07, 0.36, 4, 8), fur, 0, 0.2, 0);
  tail1.rotation.x = -0.6;
  tail.add(tail1);
  const tailTip = pivot(0, 0.38, -0.2);
  tail.add(tailTip);
  tailTip.add(sphere(0.085, furDark, 0, 0.1, 0));

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.85,
    armSwing: 0.75,
    bob: 0.07,
    sway: 0.05,
    speed: 12,
    extra: ({ t, phase, walkW, blend }) => {
      tail.rotation.y = Math.sin(phase * 0.5) * 0.5 * blend + Math.sin(t * 2) * 0.25 * (1 - blend);
      tailTip.rotation.y = Math.sin(phase * 0.5 - 0.8) * 0.5 * walkW;
      head.rotation.z = Math.sin(phase) * 0.05 * walkW;
    },
  });
  return { root, animate };
}

/* ============================================================
   3. 嘎嘎：小黃鴨（搖擺步伐）
   ============================================================ */
function buildDuck() {
  const root = new THREE.Group();
  const yellow = std(0xffd84d);
  const orange = std(0xff9a2e);
  const lightYellow = std(0xffe98a);

  const makeLeg = (x) => {
    const p = pivot(x, 0.36, 0);
    p.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 8), orange, 0, -0.14, 0));
    p.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 14), orange, 0, -0.3, 0.08));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.2);
  const legR = makeLeg(0.2);
  // 腳掌拉成橢圓
  legL.children[1].scale.set(1, 1, 1.35);
  legR.children[1].scale.set(1, 1, 1.35);

  const body = pivot(0, 0, 0);
  root.add(body);
  body.add(sphere(0.5, yellow, 0, 0.78, 0, 1, 0.92, 1.1));
  body.add(sphere(0.34, lightYellow, 0, 0.7, 0.28, 1, 0.9, 0.6));
  const tailFeather = mesh(new THREE.ConeGeometry(0.15, 0.3, 8), yellow, 0, 0.9, -0.55);
  tailFeather.rotation.x = -2.0;
  body.add(tailFeather);

  const head = pivot(0, 1.36, 0.1);
  body.add(head);
  const HR = 0.42;
  head.add(sphere(HR, yellow));
  addEyes(head, { R: HR, spacing: 0.18, dy: 0.08, size: 0.06 });
  const bill = sphere(0.17, orange, 0, -0.07, HR * 0.92, 1.25, 0.55, 1.3);
  head.add(bill);
  head.add(mesh(new THREE.ConeGeometry(0.08, 0.18, 6), yellow, 0, 0.45, 0.05)); // 頭頂呆毛

  const makeWing = (x, side) => {
    const p = pivot(x, 1.0, 0);
    const w = sphere(0.14, yellow, side * 0.06, -0.22, 0, 0.7, 1.9, 1.2);
    p.add(w);
    body.add(p);
    p.rotation.z = side * 0.15;
    return p;
  };
  const armL = makeWing(-0.5, -1);
  const armR = makeWing(0.5, 1);

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.7,
    armSwing: 0.25,
    bob: 0.05,
    sway: 0.16, // 鴨子搖擺
    speed: 11,
    extra: ({ t, phase, walkW, blend }) => {
      head.rotation.z = -Math.sin(phase) * 0.1 * walkW;
      head.rotation.x = Math.sin(phase * 2) * 0.05 * walkW;
      tailFeather.rotation.z = Math.sin(phase) * 0.3 * blend;
      bill.rotation.x = Math.sin(t * 5) * 0.05 * (1 - blend);
    },
  });
  return { root, animate };
}

/* ============================================================
   4. 胖達：圓滾滾的熊貓
   ============================================================ */
function buildPanda() {
  const root = new THREE.Group();
  const white = std(0xf5f5f2);
  const black = std(0x25252b);

  const makeLeg = (x) => {
    const p = pivot(x, 0.45, 0);
    p.add(mesh(new THREE.CapsuleGeometry(0.15, 0.2, 4, 10), black, 0, -0.2, 0));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.24);
  const legR = makeLeg(0.24);

  const body = pivot(0, 0, 0);
  root.add(body);
  body.add(sphere(0.52, white, 0, 0.85, 0, 1, 0.95, 0.95));
  body.add(sphere(0.4, white, 0, 0.78, 0.2, 1, 0.9, 0.6));

  const head = pivot(0, 1.33, 0.02);
  body.add(head);
  const HR = 0.5;
  head.add(sphere(HR, white, 0, 0, 0, 1.08, 0.93, 0.98));
  [-1, 1].forEach((side) => {
    head.add(sphere(0.16, black, side * 0.38, 0.38, -0.03));
    // 黑眼圈
    const patch = sphere(0.14, black, side * 0.2, 0.03, frontZ(HR, side * 0.2, 0.03, 1.08, 0.93, 0.98) * 0.9, 0.9, 1.3, 0.45);
    patch.rotation.z = side * 0.55;
    head.add(patch);
  });
  const eyeW = WHITE();
  [-1, 1].forEach((side) => {
    const z = frontZ(HR, side * 0.2, 0.05, 1.08, 0.93, 0.98) * 0.95;
    head.add(sphere(0.034, eyeW, side * 0.2, 0.05, z + 0.03));
  });
  head.add(sphere(0.06, black, 0, -0.07, frontZ(HR, 0, -0.07, 1.08, 0.93, 0.98) * 0.99, 1.3, 0.8, 0.8));
  addSmile(head, 0, -0.15, frontZ(HR, 0, -0.15, 1.08, 0.93, 0.98) * 0.97, 0.06, 0x25252b);

  const makeArm = (x) => {
    const p = pivot(x, 1.08, 0);
    p.add(mesh(new THREE.CapsuleGeometry(0.11, 0.26, 4, 8), black, 0, -0.22, 0));
    body.add(p);
    return p;
  };
  const armL = makeArm(-0.5);
  const armR = makeArm(0.5);

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.65,
    armSwing: 0.6,
    bob: 0.06,
    sway: 0.09,
    speed: 9.5,
    extra: ({ phase, walkW }) => {
      head.rotation.z = Math.sin(phase) * 0.06 * walkW;
    },
  });
  return { root, animate };
}

/* ============================================================
   5. 小恐龍：綠色，背上橘色尖刺，大尾巴
   ============================================================ */
function buildDino() {
  const root = new THREE.Group();
  const green = std(0x5fbf6a);
  const greenLight = std(0xc7ec9b);
  const orange = std(0xff8c42);

  const makeLeg = (x) => {
    const p = pivot(x, 0.52, 0);
    p.add(mesh(new THREE.CapsuleGeometry(0.15, 0.2, 4, 10), green, 0, -0.18, 0));
    p.add(sphere(0.17, green, 0, -0.38, 0.1, 1, 0.55, 1.5));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.24);
  const legR = makeLeg(0.24);

  const body = pivot(0, 0, 0);
  root.add(body);
  body.add(sphere(0.5, green, 0, 0.92, 0, 1, 1.12, 0.95));
  body.add(sphere(0.36, greenLight, 0, 0.85, 0.22, 1, 1.1, 0.55));

  // 背棘
  [0.22, 0.0, -0.22].forEach((dz, i) => {
    const s = mesh(new THREE.ConeGeometry(0.12 - i * 0.015, 0.24 - i * 0.03, 4), orange, 0, 1.28 - i * 0.25, -0.25 - i * 0.12);
    s.rotation.x = -0.5 - i * 0.2;
    body.add(s);
  });

  const head = pivot(0, 1.5, 0.08);
  body.add(head);
  head.add(sphere(0.4, green, 0, 0, 0, 1, 0.95, 1));
  head.add(sphere(0.25, green, 0, -0.08, 0.34, 1, 0.75, 1)); // 吻部
  [-1, 1].forEach((side) => head.add(sphere(0.03, std(0x2e6b3a), side * 0.07, -0.02, 0.55))); // 鼻孔
  addEyes(head, { R: 0.4, spacing: 0.2, dy: 0.12, size: 0.065, sy: 0.95 });
  addSmile(head, 0, -0.16, 0.5, 0.09);
  [0.0, 0.17].forEach((dz) => {
    const sp = mesh(new THREE.ConeGeometry(0.07, 0.15, 4), orange, 0, 0.42 - dz * 0.5, -0.1 - dz);
    sp.rotation.x = -0.4;
    head.add(sp);
  });

  const makeArm = (x) => {
    const p = pivot(x, 1.05, 0.2);
    p.add(mesh(new THREE.CapsuleGeometry(0.06, 0.12, 4, 8), green, 0, -0.1, 0.02));
    body.add(p);
    return p;
  };
  const armL = makeArm(-0.4);
  const armR = makeArm(0.4);

  // 尾巴：三節，依序延遲甩動
  const tail1 = pivot(0, 0.62, -0.35);
  body.add(tail1);
  const t1 = mesh(new THREE.ConeGeometry(0.22, 0.45, 10), green, 0, 0.22, 0);
  t1.rotation.x = 0;
  tail1.add(t1);
  tail1.rotation.x = -Math.PI / 2 - 0.5;
  const tail2 = pivot(0, 0.42, 0);
  tail1.add(tail2);
  tail2.add(mesh(new THREE.ConeGeometry(0.14, 0.42, 10), green, 0, 0.2, 0));
  tail2.rotation.x = 0.0;

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.75,
    armSwing: 0.35,
    bob: 0.07,
    sway: 0.05,
    speed: 10,
    extra: ({ t, phase, walkW, blend }) => {
      tail1.rotation.z = Math.sin(phase * 0.5) * 0.45 * blend + Math.sin(t * 1.8) * 0.18 * (1 - blend);
      tail2.rotation.z = Math.sin(phase * 0.5 - 0.9) * 0.5 * blend;
      head.rotation.x = Math.sin(phase * 2) * 0.04 * walkW;
    },
  });
  return { root, animate };
}

/* ============================================================
   6. 星星人：大頭外星人，觸角會晃
   ============================================================ */
function buildAlien() {
  const root = new THREE.Group();
  const skin = std(0xa58be0);
  const skinDark = std(0x7d63c4);
  const suit = std(0xdfe6f2, { metalness: 0.4, roughness: 0.35 });
  const glow = std(0xfff27a, { emissive: 0xffe14d, emissiveIntensity: 1.2 });

  const makeLeg = (x) => {
    const p = pivot(x, 0.5, 0);
    p.add(mesh(new THREE.CapsuleGeometry(0.075, 0.28, 4, 8), suit, 0, -0.2, 0));
    p.add(sphere(0.11, skinDark, 0, -0.43, 0.05, 1, 0.6, 1.4));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.14);
  const legR = makeLeg(0.14);

  const body = pivot(0, 0, 0);
  root.add(body);
  body.add(sphere(0.3, suit, 0, 0.72, 0, 1, 1.25, 0.85));
  body.add(sphere(0.08, glow, 0, 0.78, 0.23)); // 胸口星星燈

  const head = pivot(0, 1.3, 0);
  body.add(head);
  head.add(sphere(0.52, skin, 0, 0.0, 0, 1.12, 0.95, 0.95));
  [-1, 1].forEach((side) => {
    const eye = sphere(0.14, BLACK(), side * 0.25, -0.02, 0.42, 1, 1.5, 0.45);
    eye.rotation.z = side * 0.45;
    head.add(eye);
    const glint = sphere(0.035, WHITE(), side * 0.25 + 0.04, 0.06, 0.52);
    head.add(glint);
  });
  addSmile(head, 0, -0.26, 0.45, 0.07, 0x4a2f8f);

  const antennae = [-1, 1].map((side) => {
    const p = pivot(side * 0.22, 0.42, 0);
    p.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6), skinDark, 0, 0.17, 0));
    p.add(sphere(0.07, glow, 0, 0.38, 0));
    p.rotation.z = -side * 0.25;
    head.add(p);
    return p;
  });

  const makeArm = (x) => {
    const p = pivot(x, 0.98, 0);
    p.add(mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 8), skin, 0, -0.2, 0));
    p.add(sphere(0.07, skin, 0, -0.4, 0));
    body.add(p);
    return p;
  };
  const armL = makeArm(-0.34);
  const armR = makeArm(0.34);

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.8,
    armSwing: 0.8,
    bob: 0.08,
    sway: 0.04,
    speed: 11,
    extra: ({ t, phase, walkW }) => {
      antennae.forEach((a, i) => {
        const side = i === 0 ? -1 : 1;
        a.rotation.z = -side * 0.25 + Math.sin(phase * 2 + i) * 0.22 * walkW + Math.sin(t * 2.5 + i) * 0.06;
      });
      head.rotation.z = Math.sin(phase) * 0.07 * walkW;
    },
  });
  return { root, animate };
}

/* ============================================================
   7. 珍奶小子：會走路的珍珠奶茶
   ============================================================ */
function buildBoba() {
  const root = new THREE.Group();
  const teaMat = std(0xd9b08a, { roughness: 0.25, transparent: true, opacity: 0.92 });
  const lidMat = std(0xffffff, { roughness: 0.3, transparent: true, opacity: 0.9 });
  const pearlMat = std(0x2a1a14, { roughness: 0.25 });
  const strawMat = std(0xff6f91);
  const limb = std(0x7a4b2a);

  const makeLeg = (x) => {
    const p = pivot(x, 0.56, 0);
    p.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.44, 8), limb, 0, -0.22, 0));
    p.add(sphere(0.11, std(0xffffff), 0, -0.5, 0.05, 1, 0.55, 1.5));
    root.add(p);
    return p;
  };
  const legL = makeLeg(-0.17);
  const legR = makeLeg(0.17);

  const body = pivot(0, 0, 0);
  root.add(body);
  // 杯身
  body.add(mesh(new THREE.CylinderGeometry(0.52, 0.4, 1.0, 24), teaMat, 0, 1.08, 0));
  // 底部珍珠
  const pearls = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = i < 6 ? 0.24 : 0.08;
    const p = sphere(0.075, pearlMat, Math.cos(a) * r, 0.68 + (i < 6 ? 0 : 0.1), Math.sin(a) * r);
    p.userData.baseY = p.position.y;
    body.add(p);
    pearls.push(p);
  }
  // 杯蓋＋吸管
  body.add(mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.06, 24), lidMat, 0, 1.6, 0));
  body.add(sphere(0.4, lidMat, 0, 1.62, 0, 1.3, 0.35, 1.3));
  const straw = pivot(0.1, 1.62, 0);
  straw.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), strawMat, 0, 0.2, 0));
  straw.rotation.z = -0.2;
  body.add(straw);

  // 臉（貼在杯面上）
  const faceZ = 0.5;
  [-1, 1].forEach((side) => {
    body.add(sphere(0.065, BLACK(), side * 0.19, 1.14, faceZ - 0.01, 1, 1.25, 0.5));
    body.add(sphere(0.022, WHITE(), side * 0.19 + 0.02, 1.17, faceZ + 0.03));
    body.add(sphere(0.07, std(0xff9bb3, { transparent: true, opacity: 0.75 }), side * 0.32, 1.02, faceZ - 0.06, 1.2, 0.7, 0.3));
  });
  addSmile(body, 0, 1.0, faceZ - 0.02, 0.08, 0x3a2418);

  const makeArm = (x) => {
    const p = pivot(x, 1.2, 0);
    p.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 8), limb, 0, -0.18, 0));
    p.add(sphere(0.07, std(0xffffff), 0, -0.38, 0));
    p.rotation.z = x < 0 ? 0.25 : -0.25;
    body.add(p);
    return p;
  };
  const armL = makeArm(-0.53);
  const armR = makeArm(0.53);

  const rig = { root, body, legL, legR, armL, armR };
  const animate = createAnimator(rig, {
    legSwing: 0.85,
    armSwing: 0.6,
    bob: 0.09,
    sway: 0.07,
    speed: 11.5,
    extra: ({ t, phase, walkW, blend }) => {
      straw.rotation.z = -0.2 + Math.sin(phase + 1) * 0.12 * walkW + Math.sin(t * 2) * 0.03 * (1 - blend);
      pearls.forEach((p, i) => {
        p.position.y = p.userData.baseY + Math.sin(phase * 2 + i) * 0.012 * walkW;
      });
    },
  });
  return { root, animate };
}

/* ---------- 對外 API ---------- */

export const PROCEDURAL_BUILDERS = {
  robot: buildRobot,
  cat: buildCat,
  duck: buildDuck,
  panda: buildPanda,
  dino: buildDino,
  alien: buildAlien,
  boba: buildBoba,
};

/** 建立程式角色；找不到 builder 時回傳 null（呼叫端應回退到預設皮膚） */
export function createProceduralSkin(builderId) {
  const build = PROCEDURAL_BUILDERS[builderId];
  return build ? build() : null;
}

/**
 * 給「沒有走路動畫片段」的 GLB 模型用的通用走路動畫：
 * 整體上下彈跳、左右搖擺、輕微壓縮伸展（蹦蹦跳跳的步伐）。慶祝時原地跳躍。
 */
export function createFallbackWalker(model) {
  const baseY = model.position.y;
  const baseScale = model.scale.clone();
  let phase = 0;
  let blend = 0;
  let celebrate = 0;
  let t = 0;
  return {
    disposable: false,
    animate(dt, moving, celebrating) {
      t += dt;
      blend += ((moving ? 1 : 0) - blend) * Math.min(1, dt * 10);
      celebrate += ((celebrating ? 1 : 0) - celebrate) * Math.min(1, dt * 12);
      phase += dt * 10 * blend;
      const hop = Math.abs(Math.sin(phase)) * 0.12 * blend;
      const jump = Math.abs(Math.sin(t * 9)) * 0.32 * celebrate;
      const squash = 1 + Math.cos(phase * 2) * 0.04 * blend + Math.sin(t * 2.2) * 0.012 * (1 - blend);
      model.position.y = baseY + hop + jump;
      model.rotation.z = Math.sin(phase) * 0.12 * blend;
      model.scale.set(baseScale.x / Math.sqrt(squash), baseScale.y * squash, baseScale.z / Math.sqrt(squash));
    },
  };
}

/** 釋放程式角色的幾何與材質 */
export function disposeObject3D(obj) {
  obj.traverse((child) => {
    if (child.isMesh) {
      child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => m?.dispose());
    }
  });
}
