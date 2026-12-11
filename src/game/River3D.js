import * as THREE from 'three';
import { surfaceMaterial, texturedBox } from './surfaceTextures.js';

/**
 * 九份山溪：蜿蜒、較寬的溪流（水面流動貼圖＋閃光＋淺灘岸邊＋石頭與蘆葦＋木橋）。
 *
 * 視覺與碰撞共用同一條中心線／寬度函式，所以「看得到的水」＝「走不過去的範圍」：
 *  - colliders：水面範圍切成一段一段的長方形（內縮 inset，讓腳邊貼近水岸時不會看起來離水太遠）
 *  - 橋所在的 x 範圍留出缺口，是唯一能過溪的通道
 *  - 溪流的 z 範圍在 river.bounds（含岸邊裝飾），World3D 用它來擺放其他物件，避免擋住通道
 */

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 流動的水面貼圖：中間深、岸邊淺，邊緣有泡沫；橫向（沿水流）可無縫重複 */
function createWaterTexture() {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(7);

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.0, '#9be4e6');
  grad.addColorStop(0.14, '#4fb8d8');
  grad.addColorStop(0.35, '#2a8fc4');
  grad.addColorStop(0.5, '#1f78b4');
  grad.addColorStop(0.65, '#2a8fc4');
  grad.addColorStop(0.86, '#4fb8d8');
  grad.addColorStop(1.0, '#9be4e6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 水流紋路：細長、略帶波浪的亮線（左右各畫一次，確保沿水流方向無縫）
  const streak = (x, y, len, alpha, color) => {
    ctx.strokeStyle = `rgba(${color},${alpha})`;
    ctx.lineWidth = 1 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + len * 0.3, y - 3 - rand() * 3, x + len * 0.6, y + 3 + rand() * 3, x + len, y);
    ctx.stroke();
  };
  for (let i = 0; i < 150; i++) {
    const x = rand() * W;
    const y = 10 + rand() * (H - 20);
    const len = 30 + rand() * 80;
    const alpha = 0.1 + rand() * 0.18;
    const color = rand() > 0.35 ? '220,245,255' : '10,70,120';
    streak(x, y, len, alpha, color);
    streak(x - W, y, len, alpha, color);
  }

  // 岸邊泡沫
  for (let i = 0; i < 260; i++) {
    const edge = rand() > 0.5 ? 0 : 1;
    const y = edge ? H - rand() * H * 0.1 : rand() * H * 0.1;
    ctx.fillStyle = `rgba(255,255,255,${0.15 + rand() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(rand() * W, y, 3 + rand() * 9, 1 + rand() * 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 最外緣漸隱：讓水面與淺灘自然融合
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0.0, 'rgba(0,0,0,0.0)');
  fade.addColorStop(0.07, 'rgba(0,0,0,0.85)');
  fade.addColorStop(0.15, 'rgba(0,0,0,1)');
  fade.addColorStop(0.85, 'rgba(0,0,0,1)');
  fade.addColorStop(0.93, 'rgba(0,0,0,0.85)');
  fade.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 水面閃光（疊加用）：透明底上的細碎亮點與短波紋 */
function createSparkleTexture() {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(19);
  for (let i = 0; i < 170; i++) {
    const x = rand() * W;
    const y = H * 0.1 + rand() * H * 0.8;
    const len = 6 + rand() * 22;
    ctx.strokeStyle = `rgba(255,255,255,${0.25 + rand() * 0.55})`;
    ctx.lineWidth = 1 + rand() * 1.4;
    for (const ox of [0, -W]) {
      ctx.beginPath();
      ctx.moveTo(x + ox, y);
      ctx.quadraticCurveTo(x + ox + len / 2, y - 2, x + ox + len, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 河岸：沙泥與碎石，外緣漸隱融入草地 */
function createBankTexture() {
  const W = 256;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(31);

  ctx.fillStyle = '#9b8761';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 700; i++) {
    const shade = 90 + Math.floor(rand() * 90);
    ctx.fillStyle = `rgba(${shade + 30},${shade + 15},${shade - 10},${0.25 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(rand() * W, rand() * H, 1.5 + rand() * 4, 1 + rand() * 3, rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0.0, 'rgba(0,0,0,0.0)');
  fade.addColorStop(0.3, 'rgba(0,0,0,0.9)');
  fade.addColorStop(0.7, 'rgba(0,0,0,0.9)');
  fade.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class River3D {
  /**
   * @param {object} opts
   * @param {number} opts.centerZ      溪流中線的平均 z
   * @param {number} opts.halfWidth    平均半寬（水面）
   * @param {number[]} opts.bridgeXs   橋的 x 座標（過溪的唯一通道）
   */
  constructor({
    centerZ = 2.2,
    halfWidth = 2.2,
    meander = 0.35,
    xMin = -18,
    xMax = 18,
    bridgeXs = [-5.8, 5.8],
    bridgeWidth = 2.6,
    bridgeHalfGap = 1.15,
    colliderInset = 0.3,
    colliderMinX = -20,
    colliderMaxX = 20,
  } = {}) {
    this.centerZ = centerZ;
    this.halfWidth = halfWidth;
    this.meander = meander;
    this.xMin = xMin;
    this.xMax = xMax;
    this.bridgeXs = bridgeXs;
    this.bridgeWidth = bridgeWidth;
    this.bridgeHalfGap = bridgeHalfGap;
    this.colliderInset = colliderInset;

    this.group = new THREE.Group();
    this.colliders = [];
    this._flow = [];

    this.bounds = this._computeBounds();
    this._buildBank();
    this._buildWater();
    this._buildStones();
    bridgeXs.forEach((bx) => this._buildBridge(bx));
    this._buildColliders(colliderMinX, colliderMaxX);
  }

  /** 溪流中線 z（兩個正弦疊加，彎得自然一點） */
  centerAt(x) {
    return this.centerZ + this.meander * Math.sin(x * 0.26 + 0.6) + this.meander * 0.28 * Math.sin(x * 0.61 + 2.0);
  }

  /** 該 x 位置的水面半寬 */
  halfWidthAt(x) {
    return this.halfWidth + 0.14 * Math.sin(x * 0.43 + 1.3);
  }

  edgesAt(x) {
    const c = this.centerAt(x);
    const h = this.halfWidthAt(x);
    return { north: c - h, south: c + h };
  }

  _computeBounds() {
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let x = this.xMin; x <= this.xMax; x += 0.25) {
      const e = this.edgesAt(x);
      minZ = Math.min(minZ, e.north);
      maxZ = Math.max(maxZ, e.south);
    }
    return { minZ, maxZ };
  }

  /** 沿 x 方向的帶狀網格：每個取樣點有 (中線 - 半寬) 與 (中線 + 半寬) 兩個頂點 */
  _ribbon(extra, y, uvScale) {
    const segs = 140;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i <= segs; i++) {
      const x = this.xMin + ((this.xMax - this.xMin) * i) / segs;
      const c = this.centerAt(x);
      const h = this.halfWidthAt(x) + extra;
      positions.push(x, y, c - h, x, y, c + h);
      uvs.push(x / uvScale, 0, x / uvScale, 1);
      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  _buildBank() {
    const tex = createBankTexture();
    tex.repeat.set(1, 1);
    const bank = new THREE.Mesh(
      this._ribbon(1.1, 0.012, 2.5),
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        roughness: 1,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    bank.renderOrder = 1;
    bank.receiveShadow = true;
    this.group.add(bank);
  }

  _buildWater() {
    const waterTex = createWaterTexture();
    const water = new THREE.Mesh(
      this._ribbon(0.0, 0.045, 9),
      new THREE.MeshStandardMaterial({
        map: waterTex,
        transparent: true,
        opacity: 0.94,
        roughness: 0.18,
        metalness: 0.05,
        emissive: 0x0b5f8f,
        emissiveIntensity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    water.renderOrder = 2;
    water.receiveShadow = true;
    this.group.add(water);
    this._flow.push({ tex: waterTex, speed: 0.045 });

    const sparkleTex = createSparkleTexture();
    sparkleTex.repeat.set(1.7, 1);
    const sparkle = new THREE.Mesh(
      this._ribbon(-0.1, 0.055, 6),
      new THREE.MeshBasicMaterial({
        map: sparkleTex,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    sparkle.renderOrder = 3;
    this.group.add(sparkle);
    this._flow.push({ tex: sparkleTex, speed: 0.1 });
  }

  /** 岸邊石頭與蘆葦（純裝飾，不做碰撞） */
  _buildStones() {
    const rand = mulberry32(2024);
    const stoneCount = 70;
    const stones = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.5, 0),
      surfaceMaterial('rock', { bump: 1.6, props: { roughness: 0.95, flatShading: true } }), // 顏色由 InstancedMesh 的實例色再乘上去，保留每顆石頭的深淺差異
      stoneCount
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const color = new THREE.Color();
    for (let i = 0; i < stoneCount; i++) {
      const x = this.xMin + rand() * (this.xMax - this.xMin);
      const e2 = this.edgesAt(x);
      const north = rand() > 0.5;
      const z = north ? e2.north - 0.05 - rand() * 0.9 : e2.south + 0.05 + rand() * 0.9;
      const s = 0.12 + rand() * 0.3;
      e.set(rand() * 3, rand() * 3, rand() * 3);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, s * 0.25, z), q, new THREE.Vector3(s * (1 + rand() * 0.5), s * 0.7, s));
      stones.setMatrixAt(i, m);
      const g = 0.45 + rand() * 0.3;
      stones.setColorAt(i, color.setRGB(g, g * 0.97, g * 0.9));
    }
    stones.castShadow = true;
    stones.receiveShadow = true;
    this.group.add(stones);

    const reedCount = 90;
    const reeds = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.035, 1, 5),
      surfaceMaterial('reed', { bump: 0.6, props: { roughness: 0.9 } }),
      reedCount
    );
    for (let i = 0; i < reedCount; i++) {
      const x = this.xMin + rand() * (this.xMax - this.xMin);
      const e2 = this.edgesAt(x);
      const north = rand() > 0.5;
      const z = north ? e2.north - 0.2 - rand() * 0.7 : e2.south + 0.2 + rand() * 0.7;
      const h = 0.5 + rand() * 0.7;
      e.set((rand() - 0.5) * 0.3, rand() * 3, (rand() - 0.5) * 0.3);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, h / 2, z), q, new THREE.Vector3(1, h, 1));
      reeds.setMatrixAt(i, m);
      reeds.setColorAt(i, color.setHSL(0.24 + rand() * 0.05, 0.45, 0.28 + rand() * 0.12));
    }
    this.group.add(reeds);
  }

  _buildBridge(bx) {
    const e = this.edgesAt(bx);
    const centerZ = (e.north + e.south) / 2;
    const overhang = 1.1;
    const length = e.south - e.north + overhang * 2;
    const W = this.bridgeWidth;

    const bridge = new THREE.Group();
    bridge.position.set(bx, 0, centerZ);

    // 橋面木板：同一種木紋貼圖，用色彩乘數做出每片的深淺差異（共用材質快取，不會每片都新建貼圖）
    const plankMat = (hue) =>
      surfaceMaterial('woodPlank', {
        params: { planks: 1 },
        color: new THREE.Color().setHSL(0.08, 0.35, 0.62 + (hue - 0.3) * 2.2).getHex(),
        bump: 0.8,
        props: { roughness: 0.82 },
      });
    const rand = mulberry32(Math.floor(bx * 100) + 11);
    const plankGeo = texturedBox(W, 0.07, 0.27, 1.2);
    const count = Math.floor(length / 0.31);
    for (let i = 0; i < count; i++) {
      const plank = new THREE.Mesh(plankGeo, plankMat(0.3 + rand() * 0.08));
      plank.position.set(0, 0.105, -length / 2 + 0.155 + i * 0.31);
      plank.castShadow = true;
      plank.receiveShadow = true;
      bridge.add(plank);
    }

    const woodDark = surfaceMaterial('woodPlank', { params: { planks: 2 }, color: 0x8a6a52, bump: 0.9, props: { roughness: 0.9 } });
    const woodMid = surfaceMaterial('woodPlank', { params: { planks: 2 }, color: 0xb08968, bump: 0.9, props: { roughness: 0.85 } });
    const stone = surfaceMaterial('stoneBlock', { color: 0xb4bac0, bump: 1.0, props: { roughness: 0.95 } });

    // 橋身下方的縱梁
    [-W / 2 + 0.3, W / 2 - 0.3].forEach((x) => {
      const beam = new THREE.Mesh(texturedBox(0.16, 0.12, length, 1.2), woodDark);
      beam.position.set(x, 0.05, 0);
      bridge.add(beam);
    });

    // 兩側欄杆：立柱＋上下兩道橫桿
    const postGeo = texturedBox(0.14, 0.95, 0.14, 1.2);
    [-1, 1].forEach((side) => {
      const x = side * (W / 2 - 0.08);
      const top = new THREE.Mesh(texturedBox(0.1, 0.08, length - 0.3, 1.2), woodMid);
      top.position.set(x, 0.88, 0);
      const mid = new THREE.Mesh(texturedBox(0.07, 0.06, length - 0.3, 1.2), woodMid);
      mid.position.set(x, 0.5, 0);
      top.castShadow = true;
      bridge.add(top, mid);
      const posts = Math.max(2, Math.round(length / 1.3));
      for (let i = 0; i <= posts; i++) {
        const post = new THREE.Mesh(postGeo, woodDark);
        post.position.set(x, 0.47, -length / 2 + 0.15 + (i * (length - 0.3)) / posts);
        post.castShadow = true;
        bridge.add(post);
      }
    });

    // 兩端石墩（橋與河岸的銜接）
    [-1, 1].forEach((side) => {
      const base = new THREE.Mesh(texturedBox(W + 0.5, 0.13, 0.6, 1.0), stone);
      base.position.set(0, 0.06, side * (length / 2 - 0.2));
      base.receiveShadow = true;
      bridge.add(base);
    });

    this.group.add(bridge);
  }

  /**
   * 水面範圍切成每段 0.5 寬的長方形碰撞盒；橋的缺口不放碰撞，所以橋是唯一的過溪通道。
   * 每段取該段範圍內水面最寬的 z 區間（保守估計，玩家不可能從彎道的角落溜進水裡）。
   */
  _buildColliders(minX, maxX) {
    const step = 0.5;
    const gaps = this.bridgeXs.map((bx) => [bx - this.bridgeHalfGap, bx + this.bridgeHalfGap]);
    const inGap = (x0, x1) => gaps.some(([a, b]) => x1 > a + 1e-6 && x0 < b - 1e-6);

    for (let x0 = minX; x0 < maxX - 1e-6; x0 += step) {
      const x1 = Math.min(x0 + step, maxX);
      if (inGap(x0, x1)) continue;
      let north = Infinity;
      let south = -Infinity;
      for (let i = 0; i <= 4; i++) {
        const x = Math.max(this.xMin, Math.min(this.xMax, x0 + ((x1 - x0) * i) / 4)); // 超出水面範圍時沿用邊界值
        const e = this.edgesAt(x);
        north = Math.min(north, e.north);
        south = Math.max(south, e.south);
      }
      this.colliders.push({
        minX: x0,
        maxX: x1,
        minZ: north + this.colliderInset,
        maxZ: south - this.colliderInset,
      });
    }
  }

  update(dt) {
    this._flow.forEach((f) => {
      f.tex.offset.x = (f.tex.offset.x - dt * f.speed) % 1;
    });
  }
}
