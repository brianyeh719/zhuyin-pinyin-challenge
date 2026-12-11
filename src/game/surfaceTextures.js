import * as THREE from 'three';

/**
 * 程式繪製的「表面材質」庫：木紋、漆面、瓦片、灰泥、石塊、岩石、金屬蓋、織錦、蘆葦、海綿……
 *
 * - 每種材質同時產生「顏色貼圖」與「凹凸（bump）貼圖」，全部可無縫平鋪（週期性雜訊）。
 * - 貼圖與材質都依名稱快取、整個遊戲共用，只在第一次使用時才繪製。
 * - 幾何的 UV 預設是 0~1，所以提供 boxUV / cylinderUV，讓「1 個 UV = tile 公尺」，
 *   不同大小的方塊貼上同一張貼圖時，紋路密度才會一致。
 * - 與 textureUtils.js / reunionAssets.js 的招牌、地板貼圖互不相依。
 */

/* ============================================================
 * 週期性雜訊（value noise + fBm），保證貼圖左右、上下可無縫銜接
 * ============================================================ */

function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** 週期為 (px, py) 的 value noise，x、y 以格子為單位，回傳 0~1 */
function vnoise(x, y, px, py, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const xa = ((x0 % px) + px) % px;
  const xb = (xa + 1) % px;
  const ya = ((y0 % py) + py) % py;
  const yb = (ya + 1) % py;
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** fBm：u、v 為 0~1 的貼圖座標，cx / cy 為基礎格數（整數），每個八度格數加倍，所以仍可無縫 */
function fbm(u, v, cx, cy, octaves = 4, seed = 1) {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  let fx = cx;
  let fy = cy;
  for (let o = 0; o < octaves; o++) {
    sum += vnoise(u * fx, v * fy, fx, fy, seed + o * 17) * amp;
    total += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / total;
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

/* ============================================================
 * 繪製輔助
 * ============================================================ */

/** 逐像素繪製：fn(u, v) 回傳 [r, g, b, height]（rgb 0~255，height 0~1） */
function paintPixels(size, fn) {
  const color = document.createElement('canvas');
  const bump = document.createElement('canvas');
  color.width = color.height = bump.width = bump.height = size;
  const cctx = color.getContext('2d');
  const bctx = bump.getContext('2d');
  const cimg = cctx.createImageData(size, size);
  const bimg = bctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, h] = fn((x + 0.5) / size, (y + 0.5) / size);
      const i = (y * size + x) * 4;
      cimg.data[i] = r;
      cimg.data[i + 1] = g;
      cimg.data[i + 2] = b;
      cimg.data[i + 3] = 255;
      const hv = Math.round(clamp01(h) * 255);
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = hv;
      bimg.data[i + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0);
  bctx.putImageData(bimg, 0, 0);
  return { color, bump };
}

/** 讓向量繪圖能無縫：同一個圖形在 3x3 的位移下各畫一次 */
function wrapDraw(size, drawFn) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      drawFn(ox * size, oy * size);
    }
  }
}

function makeTex(canvas, { srgb = true, repeat = true, anisotropy = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = anisotropy;
  return tex;
}

/* ============================================================
 * 各種材質的繪製（回傳 { color, bump } 兩張 canvas）
 * ============================================================ */

const GENERATORS = {
  /** 橫紋木板（數片拼接，板與板之間有接縫） */
  woodPlank({ planks = 4, light = hex(0xb9854f), dark = hex(0x6b4423), seed = 11 } = {}) {
    return paintPixels(256, (u, v) => {
      const pi = Math.floor(v * planks);
      const pv = v * planks - pi;
      const warp = fbm(u, v, 2, planks * 2, 3, seed + pi) * 0.9;
      const fine = fbm(u + pi * 0.37, v, 3, planks * 22, 3, seed + 40 + pi);
      const ring = 0.5 + 0.5 * Math.sin((warp * 7 + pv * 2.4) * Math.PI * 2);
      let t = clamp01(0.5 * fine + 0.32 * ring + 0.18 * warp);
      // 木節：偶爾出現的暗色橢圓
      const knot = Math.exp(-(((u - 0.2 - pi * 0.23) % 1) ** 2 * 140 + (pv - 0.5) ** 2 * 60)) * (pi % 2 === 0 ? 0.35 : 0);
      t = clamp01(t - knot);
      let rgb = mix3(dark, light, t);
      let h = 0.45 + fine * 0.35 + ring * 0.12;
      const edge = Math.min(pv, 1 - pv);
      if (edge < 0.035) {
        const k = 1 - edge / 0.035;
        rgb = mix3(rgb, [30, 16, 8], 0.75 * k);
        h *= 1 - 0.8 * k;
      }
      return [rgb[0], rgb[1], rgb[2], h];
    });
  },

  /** 紅漆柱／樑：深淺不一的縱向漆流與亮面 */
  lacquer({ base = hex(0xd93829), shade = hex(0x8f1d14), seed = 23 } = {}) {
    return paintPixels(128, (u, v) => {
      const streak = fbm(u, v, 14, 2, 3, seed);
      const blot = fbm(u, v, 3, 3, 4, seed + 9);
      const t = clamp01(0.55 * streak + 0.45 * blot);
      const rgb = mix3(shade, base, 0.35 + t * 0.75);
      return [rgb[0], rgb[1], rgb[2], 0.5 + streak * 0.25];
    });
  },

  /** 藍色琉璃瓦（魚鱗交錯排列，每片中央微亮） */
  roofTile({ base = '#2f56b8', mid = '#4b78d8', edge = '#14295e', rows = 6, cols = 6 } = {}) {
    const S = 256;
    const color = document.createElement('canvas');
    const bump = document.createElement('canvas');
    color.width = color.height = bump.width = bump.height = S;
    const c = color.getContext('2d');
    const b = bump.getContext('2d');
    c.fillStyle = edge;
    c.fillRect(0, 0, S, S);
    b.fillStyle = '#000';
    b.fillRect(0, 0, S, S);
    const tw = S / cols;
    const th = S / rows;
    for (let r = rows - 1; r >= 0; r--) {
      for (let col = 0; col < cols; col++) {
        const cx = col * tw + (r % 2 ? tw / 2 : 0) + tw / 2;
        const cy = r * th + th * 0.55;
        wrapDraw(S, (ox, oy) => {
          const x = cx + ox;
          const y = cy + oy;
          if (x < -tw || x > S + tw || y < -th || y > S + th) return;
          const g = c.createRadialGradient(x, y - th * 0.15, 2, x, y, tw * 0.62);
          g.addColorStop(0, mid);
          g.addColorStop(0.7, base);
          g.addColorStop(1, edge);
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(x - tw / 2, y - th * 0.55);
          c.lineTo(x + tw / 2, y - th * 0.55);
          c.lineTo(x + tw / 2, y + th * 0.08);
          c.arc(x, y + th * 0.08, tw / 2, 0, Math.PI, false);
          c.closePath();
          c.fill();
          const gb = b.createRadialGradient(x, y - th * 0.1, 1, x, y, tw * 0.6);
          gb.addColorStop(0, '#fff');
          gb.addColorStop(1, '#222');
          b.fillStyle = gb;
          b.beginPath();
          b.moveTo(x - tw / 2, y - th * 0.55);
          b.lineTo(x + tw / 2, y - th * 0.55);
          b.lineTo(x + tw / 2, y + th * 0.08);
          b.arc(x, y + th * 0.08, tw / 2, 0, Math.PI, false);
          b.closePath();
          b.fill();
        });
      }
    }
    return { color, bump };
  },

  /** 灰泥牆：細顆粒、少量髒污與斑駁（偏白灰，由 material.color 上色） */
  plaster({ seed = 31 } = {}) {
    return paintPixels(256, (u, v) => {
      const grain = fbm(u, v, 24, 24, 3, seed);
      const stain = fbm(u, v, 3, 3, 4, seed + 5);
      const streakV = fbm(u, v, 10, 2, 2, seed + 8);
      const t = 0.78 + grain * 0.14 - stain * 0.16 - streakV * 0.06;
      const k = Math.round(clamp01(t) * 255);
      return [k, k - 2, k - 6, 0.4 + grain * 0.6];
    });
  },

  /** 方塊石磚（石墩、牌樓底座） */
  stoneBlock({ rows = 3, cols = 3, seed = 47 } = {}) {
    return paintPixels(256, (u, v) => {
      const r = Math.floor(v * rows);
      const off = r % 2 ? 0.5 / cols : 0;
      const uu = (u + off) % 1;
      const cu = uu * cols;
      const cv = v * rows;
      const fu = cu - Math.floor(cu);
      const fv = cv - Math.floor(cv);
      const id = r * 13 + Math.floor(cu);
      const tone = 0.62 + hash2(id, 3, seed) * 0.22;
      const grain = fbm(u, v, 18, 18, 3, seed + 2);
      const mortar = Math.min(fu, 1 - fu, fv, 1 - fv);
      let k = (tone + (grain - 0.5) * 0.32) * 255;
      let h = 0.6 + grain * 0.35;
      if (mortar < 0.045) {
        const m = 1 - mortar / 0.045;
        k *= 1 - 0.45 * m;
        h *= 1 - 0.85 * m;
      }
      return [k, k * 0.99, k * 0.96, h];
    });
  },

  /** 溪邊岩石：灰褐色、有細裂紋與苔斑 */
  rock({ seed = 59 } = {}) {
    return paintPixels(256, (u, v) => {
      const big = fbm(u, v, 4, 4, 4, seed);
      const fine = fbm(u, v, 20, 20, 3, seed + 3);
      const crackN = fbm(u, v, 6, 6, 3, seed + 7);
      const crack = Math.max(0, 1 - Math.abs(crackN - 0.5) * 18);
      const moss = clamp01((fbm(u, v, 5, 5, 3, seed + 11) - 0.58) * 4);
      let rgb = mix3([120, 116, 108], [196, 190, 178], clamp01(big * 0.7 + fine * 0.5 - 0.1));
      rgb = mix3(rgb, [86, 112, 70], moss * 0.6);
      rgb = mix3(rgb, [52, 48, 44], crack * 0.7);
      return [rgb[0], rgb[1], rgb[2], 0.55 + fine * 0.35 - crack * 0.4];
    });
  },

  /** 蘆葦／草葉：縱向細條紋（u 繞一圈、v 由底到尖） */
  reed({ seed = 71 } = {}) {
    return paintPixels(128, (u, v) => {
      const stripe = fbm(u, v, 9, 3, 3, seed);
      const fade = clamp01(v * 1.2);
      const rgb = mix3([150, 160, 90], [235, 235, 200], clamp01(stripe * 0.9 + fade * 0.25));
      return [rgb[0], rgb[1], rgb[2], 0.5 + stripe * 0.4];
    });
  },

  /** 圓形金屬水溝蓋（放射＋同心紋，配合圓柱頂蓋 UV） */
  manhole() {
    return paintPixels(256, (u, v) => {
      const dx = u - 0.5;
      const dy = v - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      if (r > 1) return [60, 62, 68, 0.2];
      const ang = Math.atan2(dy, dx);
      const ring = Math.sin(r * Math.PI * 14);
      const spoke = Math.cos(ang * 12);
      const diamond = Math.sin(r * 60) * Math.cos(ang * 30);
      let h = 0.5;
      if (r > 0.88) h = 0.9; // 外緣框
      else if (r > 0.18) h = ring * spoke > 0.2 ? 0.8 : 0.42;
      else h = 0.7 + diamond * 0.12;
      const k = 70 + h * 80 + fbm(u, v, 20, 20, 2, 5) * 24;
      return [k, k + 3, k + 10, h];
    });
  },

  /** 紅色織錦（桌巾）：暗紅底，金色菱格與花點 */
  damask() {
    return paintPixels(256, (u, v) => {
      const n = 6;
      const fu = (u * n) % 1;
      const fv = (v * n) % 1;
      const d = Math.abs(fu - 0.5) + Math.abs(fv - 0.5); // 菱形距離
      const diamond = d < 0.34 && d > 0.28 ? 1 : 0;
      const dot = Math.hypot(fu - 0.5, fv - 0.5) < 0.07 ? 1 : 0;
      const corner = Math.hypot(Math.min(fu, 1 - fu), Math.min(fv, 1 - fv)) < 0.1 ? 1 : 0;
      const weave = 0.5 + 0.5 * Math.sin(u * 256 * Math.PI) * Math.sin(v * 256 * Math.PI);
      const gold = clamp01(diamond + dot * 0.9 + corner * 0.7);
      let rgb = mix3([170, 22, 24], [196, 36, 34], weave * 0.5 + 0.2);
      rgb = mix3(rgb, [252, 200, 70], gold * 0.85);
      return [rgb[0], rgb[1], rgb[2], 0.45 + weave * 0.25 + gold * 0.25];
    });
  },

  /** 磚紅色牆面（過年圍爐後牆）：細小凹凸的紅漆牆，加淡淡的菱格壓紋 */
  redWall() {
    return paintPixels(256, (u, v) => {
      const grain = fbm(u, v, 22, 22, 3, 83);
      const wash = fbm(u, v, 3, 3, 3, 89);
      const n = 8;
      const fu = (u * n) % 1;
      const fv = (v * n) % 1;
      const lattice = Math.abs(fu - 0.5) + Math.abs(fv - 0.5) > 0.47 ? 1 : 0;
      const t = clamp01(0.5 + (grain - 0.5) * 0.55 + (wash - 0.5) * 0.4);
      const rgb = mix3([150, 30, 34], [186, 48, 46], t);
      const dk = lattice ? 0.85 : 1;
      return [rgb[0] * dk, rgb[1] * dk, rgb[2] * dk, 0.55 + grain * 0.3 - lattice * 0.25];
    });
  },

  /** 海綿孔洞（灰階疊加用）：亮底、大小不一的暗色孔洞 */
  spongePores({ seed = 97 } = {}) {
    return paintPixels(256, (u, v) => {
      const holes = fbm(u, v, 9, 9, 3, seed);
      const big = fbm(u, v, 4, 4, 3, seed + 4);
      const pore = clamp01((holes - 0.54) * 7);
      const t = clamp01(0.56 + (big - 0.5) * 0.3 - pore * 0.45);
      const k = Math.round(t * 255);
      return [k, k, k, t];
    });
  },

  /** 角色布料／毛絨：只用來做凹凸，顏色是中性灰（不改變原本膚色） */
  felt() {
    return paintPixels(128, (u, v) => {
      const w = 0.5 + 0.25 * Math.sin(u * 128 * Math.PI * 0.5) * Math.sin(v * 128 * Math.PI * 0.5);
      const f = fbm(u, v, 32, 32, 2, 101);
      return [255, 255, 255, clamp01(w * 0.6 + f * 0.5)];
    });
  },

  /** GLB 疊加用細節：灰階、以 0.5 為中心的細緻顆粒＋極淡的布紋 */
  detail() {
    return paintPixels(256, (u, v) => {
      const g1 = fbm(u, v, 32, 32, 3, 131);
      const g2 = fbm(u, v, 6, 6, 3, 137);
      const weave = 0.5 + 0.5 * Math.sin(u * 256 * Math.PI * 0.5) * Math.sin(v * 256 * Math.PI * 0.5);
      const t = clamp01(0.5 + (g1 - 0.5) * 0.8 + (g2 - 0.5) * 0.5 + (weave - 0.5) * 0.12);
      const k = Math.round(t * 255);
      return [k, k, k, t];
    });
  },
};

/* ============================================================
 * 快取：貼圖、材質
 * ============================================================ */

const canvasCache = new Map();
const mapCache = new Map();
const bumpCache = new Map();
const materialCache = new Map();

function getCanvases(kind, params) {
  const key = kind + ':' + JSON.stringify(params || {});
  if (!canvasCache.has(key)) {
    const gen = GENERATORS[kind];
    if (!gen) throw new Error(`未知的表面材質：${kind}`);
    canvasCache.set(key, gen(params));
  }
  return { key, ...canvasCache.get(key) };
}

/** 顏色貼圖（sRGB、可平鋪），相同參數只會繪製一次 */
export function getSurfaceMap(kind, params) {
  const { key, color } = getCanvases(kind, params);
  if (!mapCache.has(key)) mapCache.set(key, makeTex(color));
  return mapCache.get(key);
}

/** 凹凸貼圖（線性色彩空間、可平鋪） */
export function getSurfaceBump(kind, params) {
  const { key, bump } = getCanvases(kind, params);
  if (!bumpCache.has(key)) bumpCache.set(key, makeTex(bump, { srgb: false }));
  return bumpCache.get(key);
}

/**
 * 取得（快取的）PBR 材質。
 * @param {string} kind     材質種類，見 GENERATORS
 * @param {object} [opts]
 * @param {object} [opts.params]    傳給繪製函式的參數（如木板數量、顏色）
 * @param {number} [opts.color]     色彩乘數（tint），預設白色 = 原貼圖顏色
 * @param {number} [opts.bump]      凹凸強度，0 = 不用凹凸
 * @param {object} [opts.props]     其他 MeshStandardMaterial 屬性（roughness、metalness、flatShading…）
 */
export function surfaceMaterial(kind, { params, color = 0xffffff, bump = 0.8, props = {} } = {}) {
  const key = [kind, JSON.stringify(params || {}), color, bump, JSON.stringify(props)].join('|');
  if (materialCache.has(key)) return materialCache.get(key);
  const mat = new THREE.MeshStandardMaterial({
    map: getSurfaceMap(kind, params),
    color,
    roughness: 0.8,
    metalness: 0,
    ...props,
  });
  if (bump > 0) {
    mat.bumpMap = getSurfaceBump(kind, params);
    mat.bumpScale = bump;
  }
  materialCache.set(key, mat);
  return mat;
}

/* ============================================================
 * 幾何 UV 輔助：1 個 UV 單位 = tile 公尺
 * ============================================================ */

/** 為 BoxGeometry 依各面實際尺寸重設 UV（面順序：+x, -x, +y, -y, +z, -z） */
export function boxUV(geo, tile = 1) {
  const p = geo.parameters;
  const uv = geo.attributes.uv;
  const faces = [
    [p.depth, p.height], // +x
    [p.depth, p.height], // -x
    [p.width, p.depth], // +y
    [p.width, p.depth], // -y
    [p.width, p.height], // +z
    [p.width, p.height], // -z
  ];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, (uv.getX(idx) * faces[f][0]) / tile, (uv.getY(idx) * faces[f][1]) / tile);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/** 方塊幾何 + 依尺寸平鋪的 UV */
export function texturedBox(w, h, d, tile = 1) {
  return boxUV(new THREE.BoxGeometry(w, h, d), tile);
}

/** 圓柱側面：u 繞一圈 = 圓周長 / tile，v = 高度 / tile（頂蓋 UV 不動，維持圓形對應） */
export function cylinderUV(geo, tile = 1) {
  const p = geo.parameters;
  const circ = Math.PI * (p.radiusTop + p.radiusBottom);
  const uv = geo.attributes.uv;
  const sideCount = (p.radialSegments + 1) * (p.heightSegments + 1);
  for (let i = 0; i < sideCount; i++) {
    uv.setXY(i, (uv.getX(i) * circ) / tile, (uv.getY(i) * p.height) / tile);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * 替既有「只有 map」的地板材質補上凹凸：由它的貼圖畫面轉成灰階，並沿用 repeat／wrap。
 * 不改變原本貼圖，只多一張 bumpMap。
 */
export function addBumpFromMap(material, strength = 0.6) {
  const src = material.map?.image;
  if (!src || material.bumpMap) return material;
  const canvas = document.createElement('canvas');
  canvas.width = src.width;
  canvas.height = src.height;
  const ctx = canvas.getContext('2d');
  ctx.filter = 'grayscale(1) contrast(1.35)';
  ctx.drawImage(src, 0, 0);
  const bump = makeTex(canvas, { srgb: false });
  bump.wrapS = material.map.wrapS;
  bump.wrapT = material.map.wrapT;
  bump.repeat.copy(material.map.repeat);
  material.bumpMap = bump;
  material.bumpScale = strength;
  material.needsUpdate = true;
  return material;
}
