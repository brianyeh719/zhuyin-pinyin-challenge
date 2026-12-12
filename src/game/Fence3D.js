import * as THREE from 'three';
import { surfaceMaterial, texturedBox } from './surfaceTextures.js';

/**
 * 場景柵欄：沿著一個矩形（柵欄中心線）圍出一圈，外加石基、轉角石柱燈籠，以及柵欄外側的地面。
 *
 * 與遊戲其他部分的耦合方式（刻意保持很小，仿照 River3D）：
 *   - new Fence3D({ rect, style, gaps, groundRect, glowTexture })   建立，之後 `fence.group` 加進場景即可
 *   - 它只負責「看得到的柵欄」；角色能走到哪裡仍由 World3D 的 boundsByZone 決定（World3D 用同一個 rect 算出來，
 *     所以柵欄與邊界不會各改各的）。這裡不產生碰撞盒，也不需要被 update。
 *
 * 三種樣式（style）：
 *   - 'wood'    九份學堂：原木尖頭籬笆 + 石基，轉角黃色紙燈籠
 *   - 'chinese' 夜市：朱紅欄杆 + 金色橫條與柱頭，隔幾根柱子就掛一盞紅燈籠
 *   - 'lattice' 過年圍爐：紅柱 + 深色木格窗欄杆，金邊，轉角紅燈籠
 *
 * gaps：柵欄上留的缺口（例如溪水流出去的地方），每個 { side: 'north'|'south'|'west'|'east', from, to }，
 *       from/to 是沿該邊的座標（north/south 邊用 x，west/east 邊用 z）。缺口兩端會立一根石柱收邊。
 *
 * 為了效能，同一種零件（柱、橫桿、欄條……）都合併成一個 InstancedMesh。
 */

const UP = new THREE.Vector3(0, 1, 0);
const PILLAR_BASE_H = 0.42;
const PILLAR_SHAFT_H = 1.45;

function goldMaterial() {
  return surfaceMaterial('lacquer', {
    params: { base: [253, 224, 71], shade: [176, 128, 24] },
    bump: 0.3,
    props: { roughness: 0.28, metalness: 0.45 },
  });
}

function redMaterial() {
  return surfaceMaterial('lacquer', { bump: 0.4, props: { roughness: 0.4 } });
}

/** 各樣式的尺寸與材質；每次建立才取材質（surfaceMaterial 本身有快取，不會重複繪製貼圖） */
const STYLE_DEFS = {
  wood() {
    const wood = surfaceMaterial('woodPlank', {
      params: { planks: 3, light: [176, 124, 72], dark: [92, 56, 28] },
      bump: 0.6,
      props: { roughness: 0.85 },
    });
    const picket = surfaceMaterial('woodPlank', {
      params: { planks: 3, light: [214, 168, 108], dark: [128, 86, 46] },
      bump: 0.5,
      props: { roughness: 0.85 },
    });
    return {
      infill: 'pickets',
      spacing: 2.0,
      post: { w: 0.17, h: 1.2, mat: wood },
      cap: { kind: 'pyramid', mat: wood },
      rails: [
        { y: 0.78, h: 0.08, d: 0.07, mat: wood },
        { y: 0.36, h: 0.08, d: 0.07, mat: wood },
      ],
      infillMat: picket,
      plinthMat: surfaceMaterial('stoneBlock', { color: 0xb9b3a3, bump: 1.0 }),
      pillar: { w: 0.3, mat: wood, bandMat: null, capMat: wood },
      lantern: { color: 0xffc65a, emissive: 0xff9a2e, glow: 0xffb347 },
      lanternEvery: 0,
      ground: {
        // 灰泥貼圖偏白灰，用深綠色乘數染成草地
        mat: surfaceMaterial('plaster', { color: 0x4f7a42, bump: 0.9, props: { roughness: 0.95 } }),
        tile: 2.4,
      },
    };
  },

  chinese() {
    const red = redMaterial();
    const gold = goldMaterial();
    return {
      infill: 'balusters',
      spacing: 2.2,
      post: { w: 0.2, h: 1.1, mat: red },
      cap: { kind: 'ball', mat: gold },
      rails: [
        { y: 1.0, h: 0.1, d: 0.16, mat: red },
        { y: 0.64, h: 0.05, d: 0.1, mat: gold },
        { y: 0.3, h: 0.09, d: 0.12, mat: red },
      ],
      infillMat: red,
      plinthMat: surfaceMaterial('stoneBlock', { color: 0xdde3ec, bump: 1.0 }),
      pillar: { w: 0.3, mat: red, bandMat: gold, capMat: gold },
      lantern: { color: 0xd62d20, emissive: 0xff5a1f, glow: 0xff9a4d },
      lanternEvery: 3,
      ground: {
        // 柵欄外是顏色較深的石板街
        mat: surfaceMaterial('stoneBlock', { color: 0x8f8aa3, bump: 1.0 }),
        tile: 2.4,
      },
    };
  },

  lattice() {
    const red = redMaterial();
    const gold = goldMaterial();
    const dark = surfaceMaterial('woodPlank', {
      params: { planks: 3, light: [120, 70, 38], dark: [62, 34, 16] },
      bump: 0.6,
      props: { roughness: 0.7 },
    });
    return {
      infill: 'lattice',
      spacing: 2.2,
      post: { w: 0.2, h: 1.25, mat: red },
      cap: { kind: 'ball', mat: gold },
      rails: [
        { y: 1.08, h: 0.11, d: 0.15, mat: dark },
        { y: 1.15, h: 0.03, d: 0.17, mat: gold },
        { y: 0.28, h: 0.1, d: 0.12, mat: dark },
      ],
      infillMat: dark,
      plinthMat: surfaceMaterial('stoneBlock', { color: 0xcbb59a, bump: 1.0 }),
      pillar: { w: 0.3, mat: red, bandMat: gold, capMat: gold },
      lantern: { color: 0xd62d20, emissive: 0xff5a1f, glow: 0xff9a4d },
      lanternEvery: 0,
      ground: {
        // 柵欄外是顏色較深的木地板
        mat: surfaceMaterial('woodPlank', {
          params: { planks: 5, light: [104, 64, 36], dark: [56, 32, 16] },
          bump: 0.7,
          props: { roughness: 0.8 },
        }),
        tile: 2.4,
      },
    };
  },
};

/** 平躺在 y 高度、UV = 世界座標 / tile 的矩形（法線朝上），讓不同大小的地面貼圖密度一致 */
function groundQuad(x0, z0, x1, z1, y, tile) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z1], 3)
  );
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geo.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([x0 / tile, z0 / tile, x0 / tile, z1 / tile, x1 / tile, z0 / tile, x1 / tile, z1 / tile], 2)
  );
  geo.setIndex([0, 1, 2, 2, 1, 3]); // 逆時針（由上往下看），法線朝 +y
  return geo;
}

export class Fence3D {
  /**
   * @param {object} opts
   * @param {{minX:number,maxX:number,minZ:number,maxZ:number}} opts.rect  柵欄中心線圍出的矩形
   * @param {'wood'|'chinese'|'lattice'} [opts.style]
   * @param {Array<{side:string,from:number,to:number}>} [opts.gaps]       柵欄缺口（見檔頭說明）
   * @param {{minX:number,maxX:number,minZ:number,maxZ:number}} [opts.groundRect]
   *        原本地板的範圍；有給的話，柵欄外側到地板邊緣會鋪一圈不同材質的地面（不給就不鋪，原地板照舊延伸）
   * @param {THREE.Texture} [opts.glowTexture]  燈籠光暈貼圖（不給就沒有光暈）
   */
  constructor({ rect, style = 'wood', gaps = [], groundRect = null, glowTexture = null } = {}) {
    if (!STYLE_DEFS[style]) throw new Error(`未知的柵欄樣式：${style}`);
    this.rect = rect;
    this.style = style;
    this.group = new THREE.Group();
    this.group.name = `fence-${style}`;

    this.def = STYLE_DEFS[style]();
    this.glowTexture = glowTexture;
    this._geos = new Map();
    this._batches = new Map();
    this._lanternMat = new THREE.MeshStandardMaterial({
      color: this.def.lantern.color,
      emissive: this.def.lantern.emissive,
      emissiveIntensity: 0.9,
      roughness: 0.55,
    });
    this._glowMat = glowTexture
      ? new THREE.SpriteMaterial({
          map: glowTexture,
          color: this.def.lantern.glow,
          transparent: true,
          opacity: 0.5,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      : null;
    this._lanternCount = 0;

    this._build(gaps);
    this._flush();
    if (groundRect) this._buildOuterGround(groundRect);
  }

  /* ---------- 零件批次（InstancedMesh） ---------- */

  _geo(key, factory) {
    if (!this._geos.has(key)) this._geos.set(key, factory());
    return this._geos.get(key);
  }

  /**
   * 加一個零件實例。geoKey + matName 決定它屬於哪個 InstancedMesh（同一組合只建一次幾何）。
   * 位置 (x, y, z)、繞 y 軸旋轉 rotY、縮放 (sx, sy, sz)。
   */
  _add(geoKey, factory, matName, mat, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) {
    const key = `${geoKey}@${matName}`;
    let batch = this._batches.get(key);
    if (!batch) {
      batch = { geo: this._geo(geoKey, factory), mat, matrices: [] };
      this._batches.set(key, batch);
    }
    const q = new THREE.Quaternion().setFromAxisAngle(UP, rotY);
    batch.matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)));
  }

  _flush() {
    this._batches.forEach((batch) => {
      const mesh = new THREE.InstancedMesh(batch.geo, batch.mat, batch.matrices.length);
      batch.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // 柵欄橫跨整個場景，不做視錐裁切（實例數量很少，沒有效能問題）
      this.group.add(mesh);
    });
    this._batches.clear();
  }

  /* ---------- 建構 ---------- */

  _sides() {
    const r = this.rect;
    // at(t)：沿該邊的座標 t → 世界 (x, z)；rot：讓零件的局部 +x 軸對齊該邊的走向
    return [
      { name: 'north', a: r.minX, b: r.maxX, rot: 0, at: (t) => [t, r.minZ] },
      { name: 'south', a: r.minX, b: r.maxX, rot: 0, at: (t) => [t, r.maxZ] },
      { name: 'west', a: r.minZ, b: r.maxZ, rot: -Math.PI / 2, at: (t) => [r.minX, t] },
      { name: 'east', a: r.minZ, b: r.maxZ, rot: -Math.PI / 2, at: (t) => [r.maxX, t] },
    ];
  }

  /** 該邊的缺口（裁到邊的範圍內、由小到大排序） */
  _clippedGaps(side, gaps) {
    return gaps
      .filter((g) => g.side === side.name)
      .map((g) => [Math.max(g.from, side.a), Math.min(g.to, side.b)])
      .filter(([from, to]) => to - from > 0.01)
      .sort((p, q) => p[0] - q[0]);
  }

  _build(gaps) {
    const sides = this._sides();

    sides.forEach((side) => {
      // 把這一邊扣掉缺口，切成一段一段連續的柵欄
      const pieces = [];
      let cursor = side.a;
      this._clippedGaps(side, gaps).forEach(([from, to]) => {
        if (from - cursor > 0.3) pieces.push([cursor, from]);
        cursor = Math.max(cursor, to);
      });
      if (side.b - cursor > 0.3) pieces.push([cursor, side.b]);
      pieces.forEach(([s, e]) => this._buildPiece(side, s, e));

      // 缺口兩端立石柱收邊
      this._clippedGaps(side, gaps).forEach(([from, to]) => {
        [from, to].forEach((t) => {
          const [x, z] = side.at(t);
          this._addPillar(x, z);
        });
      });
    });

    // 四個轉角
    const r = this.rect;
    [
      [r.minX, r.minZ],
      [r.maxX, r.minZ],
      [r.maxX, r.maxZ],
      [r.minX, r.maxZ],
    ].forEach(([x, z]) => this._addPillar(x, z));
  }

  /** 一段連續的柵欄（s→e 沿該邊的座標，兩端的石柱由呼叫端另外立） */
  _buildPiece(side, s, e) {
    const d = this.def;
    const len = e - s;
    const n = Math.max(1, Math.round(len / d.spacing));
    const sec = len / n;

    // 石基（整段連續）
    const [mx, mz] = side.at((s + e) / 2);
    this._add(`plinth:${len.toFixed(3)}`, () => texturedBox(len, 0.16, 0.34, 0.9), 'plinth', d.plinthMat, mx, 0.08, mz, side.rot);

    // 中間的柱子
    for (let i = 1; i < n; i++) {
      const [x, z] = side.at(s + i * sec);
      this._addPost(x, z, side.rot, i);
    }

    // 每一格：橫桿＋欄條
    for (let i = 0; i < n; i++) {
      const c = s + (i + 0.5) * sec;
      const [cx, cz] = side.at(c);

      d.rails.forEach((rail, idx) => {
        this._add(
          `rail${idx}:${sec.toFixed(3)}`,
          () => texturedBox(sec, rail.h, rail.d, 0.8),
          `rail${idx}`,
          rail.mat,
          cx,
          rail.y,
          cz,
          side.rot
        );
      });

      this._addInfill(side, c, sec);
    }
  }

  _addInfill(side, c, sec) {
    const d = this.def;
    const place = (pitch, fn) => {
      const cnt = Math.max(2, Math.floor(sec / pitch));
      const step = sec / cnt;
      for (let k = 0; k < cnt; k++) {
        const [x, z] = side.at(c - sec / 2 + (k + 0.5) * step);
        fn(x, z);
      }
    };

    if (d.infill === 'pickets') {
      // 尖頭木條：條身 + 四角錐尖
      place(0.24, (x, z) => {
        this._add('picket', () => texturedBox(0.1, 0.78, 0.05, 0.6), 'picket', d.infillMat, x, 0.49, z, side.rot);
        this._add(
          'picketTip',
          () => new THREE.ConeGeometry(0.0707, 0.12, 4).rotateY(Math.PI / 4).scale(1, 1, 0.5),
          'picket',
          d.infillMat,
          x,
          0.94,
          z,
          side.rot
        );
      });
    } else if (d.infill === 'balusters') {
      // 上下橫桿之間的細欄條（0.345 ~ 0.95）
      place(0.2, (x, z) => {
        this._add('baluster', () => texturedBox(0.05, 0.605, 0.05, 0.6), 'baluster', d.infillMat, x, 0.6475, z, side.rot);
      });
    } else if (d.infill === 'lattice') {
      // 木格窗：三條橫條＋直條交織（0.33 ~ 1.025）
      [0.5, 0.7, 0.9].forEach((y, idx) => {
        const [cx, cz] = side.at(c);
        this._add(
          `latticeH:${sec.toFixed(3)}`,
          () => texturedBox(sec, 0.035, 0.05, 0.6),
          'latticeH',
          d.infillMat,
          cx,
          y,
          cz,
          side.rot
        );
      });
      place(0.24, (x, z) => {
        this._add('latticeV', () => texturedBox(0.035, 0.695, 0.05, 0.6), 'latticeV', d.infillMat, x, 0.6775, z, side.rot);
      });
    }
  }

  _addPost(x, z, rot, index) {
    const d = this.def;
    const p = d.post;
    this._add(`post:${p.w}:${p.h}`, () => texturedBox(p.w, p.h, p.w, 0.8), 'post', p.mat, x, p.h / 2, z, rot);

    if (d.lanternEvery && index % d.lanternEvery === 0) {
      this._addLantern(x, p.h + 0.22, z, 0.15);
    } else if (d.cap.kind === 'pyramid') {
      this._add(
        'postCapPyramid',
        () => new THREE.ConeGeometry(0.15, 0.2, 4).rotateY(Math.PI / 4),
        'postCap',
        d.cap.mat,
        x,
        p.h + 0.1,
        z,
        rot
      );
    } else {
      this._add('postCapBall', () => new THREE.SphereGeometry(0.13, 12, 8), 'postCap', d.cap.mat, x, p.h + 0.1, z, rot);
    }
  }

  /** 轉角／缺口收邊用的石基柱：石座 + 柱身 + 柱頭 + 燈籠 */
  _addPillar(x, z) {
    const d = this.def;
    const w = d.pillar.w;

    this._add('pillarBase', () => texturedBox(0.56, PILLAR_BASE_H, 0.56, 0.8), 'plinth', d.plinthMat, x, PILLAR_BASE_H / 2, z);
    this._add(
      `pillarShaft:${w}`,
      () => texturedBox(w, PILLAR_SHAFT_H, w, 0.8),
      'pillar',
      d.pillar.mat,
      x,
      PILLAR_BASE_H + PILLAR_SHAFT_H / 2,
      z
    );
    if (d.pillar.bandMat) {
      this._add(
        `pillarBand:${w}`,
        () => texturedBox(w + 0.05, 0.07, w + 0.05, 0.5),
        'pillarBand',
        d.pillar.bandMat,
        x,
        PILLAR_BASE_H + PILLAR_SHAFT_H - 0.18,
        z
      );
    }

    const top = PILLAR_BASE_H + PILLAR_SHAFT_H;
    this._add(
      'pillarCap',
      () => new THREE.ConeGeometry(0.34, 0.24, 4).rotateY(Math.PI / 4),
      'pillarCap',
      d.pillar.capMat,
      x,
      top + 0.12,
      z
    );
    this._addLantern(x, top + 0.24 + 0.26, z, 0.2);
  }

  _addLantern(x, y, z, radius) {
    this._add('lantern', () => new THREE.SphereGeometry(1, 14, 10), 'lantern', this._lanternMat, x, y, z, 0, radius, radius * 1.2, radius);

    if (this._glowMat) {
      const halo = new THREE.Sprite(this._glowMat);
      halo.scale.set(radius * 7, radius * 7, 1);
      halo.position.set(x, y, z);
      this.group.add(halo);
    }
    this._lanternCount += 1;
  }

  /* ---------- 柵欄外側的地面 ---------- */

  /**
   * 柵欄中心線以外、直到原地板邊緣的地面。原本的地板完全不動；這一圈只是鋪在它上面一點點（y = 0.01），
   * 所以「柵欄裡面是原本的地板、柵欄外面是另一種材質」，柵欄才看得出是邊界。
   * 河岸（y = 0.012）與水面比它高，所以九份的溪水流出柵欄外仍看得到。
   */
  _buildOuterGround(g) {
    const r = this.rect;
    const { mat, tile } = this.def.ground;
    [
      [g.minX, g.minZ, g.maxX, r.minZ], // 北
      [g.minX, r.maxZ, g.maxX, g.maxZ], // 南
      [g.minX, r.minZ, r.minX, r.maxZ], // 西
      [r.maxX, r.minZ, g.maxX, r.maxZ], // 東
    ].forEach(([x0, z0, x1, z1]) => {
      if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
      const mesh = new THREE.Mesh(groundQuad(x0, z0, x1, z1, 0.01, tile), mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    });
  }
}
