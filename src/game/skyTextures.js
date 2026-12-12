/**
 * 三個場景的天空盒貼圖（等距圓柱投影，純 Canvas 2D 程式繪製，不需要任何圖檔）
 *
 *   learning    九份黃昏：夕陽、海面反光、層層山稜與山城燈火、晚霞、彎月
 *   nightmarket 夜市夜空：大月亮、星雲光帶、霓虹天際線（含台北 101 剪影）
 *   reunion     過年圍爐：暖紅夜空、煙霧、傳統屋簷剪影與紅燈籠串
 *
 * 座標約定：貼圖 x = 水平方位（0 ~ W，左右可無縫接合），貼圖 y 對應仰角 +90° ~ -90°。
 * 遊戲的鏡頭是俯視角，畫面最上緣其實看到的是「地平線以下一點點」，
 * 所以「視覺地平線」刻意畫在仰角 SKY_HORIZON_DEG（約 -12°）：
 * 它下方是遠景（海面／城市／屋頂），上方是天空，這樣預設視角就看得到精華部分。
 * 貼圖最下方的顏色與各場景的霧色一致，地面遠處淡出時會自然融入天空。
 */

export const SKY_HORIZON_DEG = -12;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 建立繪圖工具（共用的座標換算與常用筆刷） */
function makeKit(W, H, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(seed);
  const pxPerDeg = H / 180;
  const yOf = (e) => ((90 - e) / 180) * H;

  /** 以仰角為鍵的垂直漸層，stops = [[仰角, 顏色], ...]（由上往下） */
  const vgrad = (stops) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    stops.forEach(([e, c]) => g.addColorStop(Math.min(1, Math.max(0, (90 - e) / 180)), c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };

  /** 左右接縫處自動補畫一份，貼圖才能無縫環繞 */
  const wrapDraw = (x, halfWidth, fn) => {
    fn(x);
    if (x - halfWidth < 0) fn(x + W);
    if (x + halfWidth > W) fn(x - W);
  };

  /** 週期為 W 的起伏（整數頻率的正弦疊加），輸出約 0 ~ 1 */
  const makeRidge = (freqs, seedShift) => {
    const r = mulberry32(seed + seedShift);
    const parts = freqs.map((f, i) => ({ f, a: 1 / (1 + i * 0.75), p: r() * Math.PI * 2 }));
    const total = parts.reduce((s, q) => s + q.a, 0);
    return (x) => {
      let v = 0;
      for (const q of parts) v += q.a * Math.sin((Math.PI * 2 * q.f * x) / W + q.p);
      return 0.5 + (0.5 * v) / total;
    };
  };

  /** 柔邊橢圓光團／雲團 */
  const blob = (x, y, rx, ry, color, alpha, composite = 'source-over') => {
    ctx.save();
    ctx.globalCompositeOperation = composite;
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  /** 圓形發光（月亮暈、燈暈） */
  const glow = (x, y, r, stops, composite = 'screen') => {
    ctx.save();
    ctx.globalCompositeOperation = composite;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  };

  return { canvas, ctx, rand, W, H, pxPerDeg, yOf, vgrad, wrapDraw, makeRidge, blob, glow };
}

/** 在整張圖上加極輕微的雜訊，消除大面積漸層的色帶 */
function dither(kit) {
  const { ctx, W, H, rand } = kit;
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 3.2;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/* =========================================================
 * 1. 九份黃昏
 * ========================================================= */
function paintLearning(kit) {
  const { ctx, W, H, rand, yOf, pxPerDeg, vgrad, wrapDraw, makeRidge, blob, glow } = kit;
  const HZ = SKY_HORIZON_DEG;

  vgrad([
    [90, '#0b1431'],
    [58, '#15215a'],
    [32, '#2c2f74'],
    [16, '#6a4b8a'],
    [6, '#bd6481'],
    [-2, '#f08f63'],
    [-8, '#ffc07a'],
    [HZ, '#ffe3a6'],
    [HZ - 0.35, '#46598a'],
    [-20, '#304872'],
    [-31, '#223b5e'],
    [-90, '#223b5e'],
  ]);

  const sunX = W * 0.3;
  const horizonY = yOf(HZ);

  // 晚霞：只畫在地平線以上
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, horizonY);
  ctx.clip();
  glow(sunX, yOf(-8), 520, [
    [0, 'rgba(255,225,160,0.95)'],
    [0.12, 'rgba(255,184,110,0.65)'],
    [0.45, 'rgba(255,118,110,0.22)'],
    [1, 'rgba(255,90,120,0)'],
  ]);
  // 太陽半個沉在海平線
  ctx.fillStyle = '#fff4d0';
  ctx.beginPath();
  ctx.arc(sunX, horizonY + 2, 38, Math.PI, 0);
  ctx.fill();
  glow(sunX, horizonY, 90, [
    [0, 'rgba(255,250,220,0.9)'],
    [1, 'rgba(255,220,150,0)'],
  ]);
  ctx.restore();

  // 晚霞雲：低處橘粉、中段紫、高處藍灰
  for (let i = 0; i < 90; i++) {
    const e = -5 + Math.pow(rand(), 1.5) * 46;
    const x = rand() * W;
    const rx = 70 + rand() * 260;
    const ry = 5 + rand() * 16;
    let color;
    let alpha;
    if (e < 8) {
      color = 'rgba(255,150,105,1)';
      alpha = 0.3 + rand() * 0.3;
    } else if (e < 22) {
      color = 'rgba(214,120,150,1)';
      alpha = 0.22 + rand() * 0.25;
    } else {
      color = 'rgba(120,110,190,1)';
      alpha = 0.16 + rand() * 0.2;
    }
    const y = yOf(e);
    wrapDraw(x, rx, (cx) => {
      blob(cx, y, rx, ry, color, alpha, 'screen');
      blob(cx - rx * 0.1, y + ry * 0.45, rx * 0.8, ry * 0.5, 'rgba(255,196,130,1)', alpha * 0.6, 'screen');
    });
  }

  // 彎月
  const moon = document.createElement('canvas');
  moon.width = moon.height = 96;
  const mc = moon.getContext('2d');
  mc.fillStyle = '#fff6d8';
  mc.beginPath();
  mc.arc(48, 48, 20, 0, Math.PI * 2);
  mc.fill();
  mc.globalCompositeOperation = 'destination-out';
  mc.beginPath();
  mc.arc(58, 42, 19, 0, Math.PI * 2);
  mc.fill();
  const mx = W * 0.74;
  const my = yOf(38);
  glow(mx, my, 90, [
    [0, 'rgba(255,240,200,0.35)'],
    [1, 'rgba(255,240,200,0)'],
  ]);
  ctx.drawImage(moon, mx - 48, my - 48);

  // 海面：暗藍波光 ＋ 夕陽反光柱
  const seaTop = yOf(HZ - 0.5);
  const seaBottom = yOf(-34);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, seaTop, W, seaBottom - seaTop);
  ctx.clip();
  const seaGlow = ctx.createLinearGradient(0, seaTop, 0, seaBottom);
  seaGlow.addColorStop(0, 'rgba(255,170,110,0.35)');
  seaGlow.addColorStop(0.35, 'rgba(255,120,100,0.08)');
  seaGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = seaGlow;
  ctx.fillRect(0, seaTop, W, seaBottom - seaTop);
  for (let i = 0; i < 1400; i++) {
    const t = Math.pow(rand(), 1.4); // 越靠近畫面下方越大
    const y = seaTop + t * (seaBottom - seaTop);
    const len = 6 + t * 70 * (0.4 + rand());
    const inColumn = rand() < 0.55;
    const x = inColumn ? sunX + (rand() + rand() + rand() - 1.5) * (50 + t * 420) : rand() * W;
    ctx.fillStyle = inColumn
      ? `rgba(255,${190 + Math.floor(rand() * 50)},${120 + Math.floor(rand() * 60)},${0.25 + rand() * 0.45})`
      : `rgba(150,175,225,${0.05 + rand() * 0.09})`;
    ctx.fillRect(x - len / 2, y, len, 1 + t * 1.6);
  }
  ctx.restore();

  // 遠山 / 近山 / 山城燈火
  const drawRange = (ridge, baseDeg, maxDeg, threshold, topColor, botColor, lights) => {
    const baseY = yOf(baseDeg);
    const hOf = (x) => Math.max(0, ridge(x) - threshold) / (1 - threshold);
    const g = ctx.createLinearGradient(0, baseY - maxDeg * pxPerDeg, 0, baseY + 3 * pxPerDeg);
    g.addColorStop(0, topColor);
    g.addColorStop(1, botColor);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, baseY + 3 * pxPerDeg);
    for (let x = 0; x <= W; x += 4) ctx.lineTo(x, baseY - hOf(x) * maxDeg * pxPerDeg);
    ctx.lineTo(W, baseY + 3 * pxPerDeg);
    ctx.closePath();
    ctx.fill();
    if (lights) {
      for (let i = 0; i < 650; i++) {
        const x = rand() * W;
        const h = hOf(x) * maxDeg * pxPerDeg;
        if (h < 10) continue;
        const y = baseY - h + 6 + rand() * (h - 4);
        ctx.fillStyle = `rgba(255,${190 + Math.floor(rand() * 40)},${100 + Math.floor(rand() * 40)},${0.5 + rand() * 0.5})`;
        ctx.fillRect(x, y, 1.6 + rand() * 1.2, 1.6 + rand() * 1.2);
        if (rand() < 0.12) {
          glow(x, y, 7, [
            [0, 'rgba(255,190,110,0.55)'],
            [1, 'rgba(255,190,110,0)'],
          ]);
        }
      }
    }
  };
  drawRange(makeRidge([2, 3, 5, 9, 14], 11), HZ + 0.2, 9, 0.38, '#8a5d92', '#4f4380', false);
  drawRange(makeRidge([1, 4, 6, 11, 17], 29), HZ - 1.6, 13, 0.46, '#2f2b5c', '#1f2a56', true);
}

/* =========================================================
 * 2. 夜市夜空
 * ========================================================= */
function paintNightMarket(kit) {
  const { ctx, W, H, rand, yOf, pxPerDeg, vgrad, wrapDraw, blob, glow } = kit;
  const HZ = SKY_HORIZON_DEG;

  vgrad([
    [90, '#070617'],
    [60, '#0f0c35'],
    [36, '#1e1652'],
    [16, '#40286f'],
    [4, '#8c3f93'],
    [-6, '#e2578f'],
    [HZ, '#ff9db2'],
    [HZ - 0.35, '#4d2f76'],
    [-22, '#34285f'],
    [-32, '#2b244d'],
    [-90, '#2b244d'],
  ]);

  // 星雲光帶
  for (let i = 0; i < 18; i++) {
    const e = 10 + rand() * 38;
    const x = rand() * W;
    const rx = 260 + rand() * 420;
    const ry = 40 + rand() * 80;
    const teal = rand() < 0.5;
    wrapDraw(x, rx, (cx) =>
      blob(cx, yOf(e), rx, ry, teal ? 'rgba(60,205,200,1)' : 'rgba(255,90,175,1)', 0.07 + rand() * 0.07, 'screen')
    );
  }

  // 月亮
  const mx = W * 0.68;
  const my = yOf(30);
  glow(mx, my, 300, [
    [0, 'rgba(255,244,214,0.5)'],
    [0.2, 'rgba(255,230,190,0.2)'],
    [1, 'rgba(255,230,190,0)'],
  ]);
  const disk = ctx.createRadialGradient(mx - 12, my - 12, 4, mx, my, 48);
  disk.addColorStop(0, '#fffdf0');
  disk.addColorStop(1, '#f1e2b8');
  ctx.fillStyle = disk;
  ctx.beginPath();
  ctx.arc(mx, my, 48, 0, Math.PI * 2);
  ctx.fill();
  [
    [-14, -8, 11],
    [12, 10, 15],
    [-6, 22, 7],
    [20, -16, 6],
    [-24, 12, 5],
  ].forEach(([dx, dy, r]) => {
    ctx.fillStyle = 'rgba(205,188,150,0.32)';
    ctx.beginPath();
    ctx.arc(mx + dx, my + dy, r, 0, Math.PI * 2);
    ctx.fill();
  });

  // 地平線上方被霓虹染色的細雲
  for (let i = 0; i < 70; i++) {
    const e = -8 + Math.pow(rand(), 1.4) * 34;
    const x = rand() * W;
    const rx = 80 + rand() * 280;
    const ry = 4 + rand() * 12;
    const low = e < 8;
    wrapDraw(x, rx, (cx) => {
      blob(cx, yOf(e), rx, ry, low ? 'rgba(255,125,175,1)' : 'rgba(150,110,225,1)', 0.16 + rand() * 0.2, 'screen');
    });
  }

  // 城市天際線
  const drawCity = (baseDeg, minH, maxH, color, windowChance, bright) => {
    const baseY = yOf(baseDeg);
    let x = -10;
    while (x < W + 10) {
      const w = 14 + rand() * 26;
      const h = minH + Math.pow(rand(), 1.6) * (maxH - minH);
      ctx.fillStyle = color;
      ctx.fillRect(x, baseY - h, w, h + 40);
      if (rand() < 0.18) {
        ctx.fillRect(x + w * 0.45, baseY - h - 12 - rand() * 14, 1.5, 22); // 天線
      }
      if (rand() < 0.14 && bright) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(255,90,170,0.9)' : 'rgba(80,220,230,0.9)'; // 霓虹招牌
        ctx.fillRect(x + 3, baseY - h + 4, w - 6, 3);
      }
      for (let wy = baseY - h + 8; wy < baseY - 2; wy += 6) {
        for (let wx = x + 3; wx < x + w - 3; wx += 5) {
          if (rand() < windowChance) {
            const r = rand();
            ctx.fillStyle =
              r < 0.7 ? 'rgba(255,222,150,0.75)' : r < 0.85 ? 'rgba(120,225,235,0.7)' : 'rgba(255,150,190,0.7)';
            ctx.fillRect(wx, wy, 2, 2.6);
          }
        }
      }
      x += w + rand() * 3;
    }
  };

  // 台北 101（畫在遠景層上方，讓人一眼認出來）
  const draw101 = (cx, baseY) => {
    ctx.fillStyle = '#392a69';
    const seg = 8;
    let y = baseY;
    ctx.fillRect(cx - 14, y - 26, 28, 40);
    y -= 26;
    for (let i = 0; i < seg; i++) {
      const w = 15 + (i % 2 === 0 ? 3 : 0) + i * 0.4;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.78, y);
      ctx.lineTo(cx + w * 0.78, y);
      ctx.lineTo(cx + w, y - 13);
      ctx.lineTo(cx - w, y - 13);
      ctx.closePath();
      ctx.fill();
      y -= 13;
    }
    ctx.fillRect(cx - 7, y - 10, 14, 10);
    ctx.fillRect(cx - 3, y - 26, 6, 16);
    ctx.fillRect(cx - 0.8, y - 52, 1.6, 26);
    // 外牆微光與塔尖閃爍燈
    for (let wy = baseY - 20; wy > y; wy -= 7) {
      ctx.fillStyle = 'rgba(255,215,140,0.45)';
      ctx.fillRect(cx - 1.2, wy, 2.4, 3);
    }
    glow(cx, y - 52, 16, [
      [0, 'rgba(255,70,70,0.95)'],
      [1, 'rgba(255,70,70,0)'],
    ]);
  };

  drawCity(HZ - 4, 10, 46, '#3b2a68', 0.22, false);
  draw101(W * 0.18, yOf(HZ - 4));
  drawCity(HZ - 9.5, 24, 92, '#231a47', 0.26, true);

  // 地面側的散景光點（夜市燈海的感覺），同時把顏色帶向霧色
  for (let i = 0; i < 260; i++) {
    const e = -34 + rand() * 18;
    const r = 3 + rand() * 11;
    const c = ['255,130,180', '255,205,120', '110,225,235', '190,140,255'][Math.floor(rand() * 4)];
    glow(rand() * W, yOf(e), r, [
      [0, `rgba(${c},${0.12 + rand() * 0.2})`],
      [1, `rgba(${c},0)`],
    ]);
  }
  const haze = ctx.createLinearGradient(0, yOf(-28), 0, yOf(-38));
  haze.addColorStop(0, 'rgba(43,36,77,0)');
  haze.addColorStop(1, 'rgba(43,36,77,1)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, yOf(-28), W, yOf(-38) - yOf(-28));
}

/* =========================================================
 * 3. 過年圍爐夜空
 * ========================================================= */
function paintReunion(kit) {
  const { ctx, W, H, rand, yOf, vgrad, wrapDraw, blob, glow } = kit;
  const HZ = SKY_HORIZON_DEG;

  vgrad([
    [90, '#0a0309'],
    [60, '#1a0714'],
    [36, '#34102a'],
    [18, '#6d1832'],
    [5, '#b5272f'],
    [-5, '#e65b2f'],
    [HZ, '#ffa04c'],
    [HZ - 0.35, '#5c1d27'],
    [-22, '#4a1a26'],
    [-32, '#3a1620'],
    [-90, '#3a1620'],
  ]);

  // 煙火餘煙：被地面燈火映成暖紅的雲霧
  for (let i = 0; i < 90; i++) {
    const e = -6 + Math.pow(rand(), 1.3) * 44;
    const x = rand() * W;
    const rx = 90 + rand() * 300;
    const ry = 10 + rand() * 24;
    const y = yOf(e);
    const lit = Math.max(0, 1 - (e + 6) / 40);
    wrapDraw(x, rx, (cx) => {
      blob(cx, y, rx, ry, 'rgba(120,45,62,1)', 0.2 + rand() * 0.2, 'source-over');
      blob(cx, y + ry * 0.5, rx * 0.8, ry * 0.5, 'rgba(255,125,70,1)', 0.18 * lit + 0.03, 'screen');
    });
  }

  // 金色暖暈（遠方廟會／爆竹的光）
  for (let i = 0; i < 6; i++) {
    glow(rand() * W, yOf(HZ + 1 + rand() * 4), 160 + rand() * 120, [
      [0, 'rgba(255,170,80,0.38)'],
      [1, 'rgba(255,170,80,0)'],
    ]);
  }

  // 傳統屋簷剪影（歇山頂：中間高、屋簷尾端上翹）
  const drawRoof = (cx, baseY, w, h, color, windows) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 - 9, baseY - h * 0.46);
    ctx.quadraticCurveTo(cx - w / 2 + w * 0.12, baseY - h * 0.28, cx - w * 0.22, baseY - h * 0.78);
    ctx.lineTo(cx - w * 0.11, baseY - h);
    ctx.lineTo(cx + w * 0.11, baseY - h);
    ctx.lineTo(cx + w * 0.22, baseY - h * 0.78);
    ctx.quadraticCurveTo(cx + w / 2 - w * 0.12, baseY - h * 0.28, cx + w / 2 + 9, baseY - h * 0.46);
    ctx.lineTo(cx + w / 2 - 4, baseY - h * 0.36);
    ctx.quadraticCurveTo(cx + w * 0.3, baseY - h * 0.2, cx + w * 0.25, baseY - h * 0.18);
    ctx.lineTo(cx + w * 0.25, baseY + 50);
    ctx.lineTo(cx - w * 0.25, baseY + 50);
    ctx.lineTo(cx - w * 0.25, baseY - h * 0.18);
    ctx.quadraticCurveTo(cx - w * 0.3, baseY - h * 0.2, cx - w / 2 + 4, baseY - h * 0.36);
    ctx.closePath();
    ctx.fill();
    // 屋脊兩端的鴟吻
    ctx.fillRect(cx - w * 0.11 - 2, baseY - h - 4, 3, 6);
    ctx.fillRect(cx + w * 0.11 - 1, baseY - h - 4, 3, 6);
    if (windows) {
      const wy = baseY - h * 0.12;
      for (let i = -1; i <= 1; i++) {
        ctx.fillStyle = 'rgba(255,190,100,0.85)';
        ctx.fillRect(cx + i * w * 0.14 - 3, wy, 6, 8);
      }
    }
  };

  const drawRow = (baseDeg, wMin, wMax, hMin, hMax, color, windows) => {
    const baseY = yOf(baseDeg);
    let x = -20;
    while (x < W + 40) {
      const w = wMin + rand() * (wMax - wMin);
      const h = hMin + rand() * (hMax - hMin);
      const cx = x + w / 2;
      wrapDraw(cx, w, (px) => drawRoof(px, baseY, w, h, color, windows));
      x += w * (0.92 + rand() * 0.3);
    }
    ctx.fillStyle = color;
    ctx.fillRect(0, baseY + 20, W, 80);
  };
  drawRow(HZ - 3.5, 80, 140, 26, 44, '#3a1420', false);

  // 紅燈籠串（懸在兩排屋簷之間）
  const strings = 16;
  for (let i = 0; i < strings; i++) {
    const x0 = (i / strings) * W + rand() * 40;
    const span = 90 + rand() * 120;
    const y0 = yOf(HZ - 4.5 + rand() * 1.5);
    const sag = 14 + rand() * 18;
    ctx.strokeStyle = 'rgba(40,10,14,0.9)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let t = 0; t <= 1.001; t += 0.05) {
      const px = x0 + span * t;
      const py = y0 + Math.sin(t * Math.PI) * sag;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    const n = 5 + Math.floor(rand() * 3);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      const px = x0 + span * t;
      const py = y0 + Math.sin(t * Math.PI) * sag + 4;
      wrapDraw(px, 20, (cx) => {
        glow(cx, py, 17, [
          [0, 'rgba(255,90,60,0.6)'],
          [1, 'rgba(255,90,60,0)'],
        ]);
        ctx.fillStyle = '#ff3b2a';
        ctx.beginPath();
        ctx.ellipse(cx, py, 3.4, 4.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd36b';
        ctx.fillRect(cx - 1.2, py - 5.6, 2.4, 1.6);
      });
    }
  }

  drawRow(HZ - 8.5, 110, 190, 36, 64, '#170608', true);

  // 暖色散景
  for (let i = 0; i < 260; i++) {
    const e = -34 + rand() * 17;
    const r = 3 + rand() * 11;
    const c = ['255,80,60', '255,175,70', '255,215,120', '255,130,100'][Math.floor(rand() * 4)];
    glow(rand() * W, yOf(e), r, [
      [0, `rgba(${c},${0.12 + rand() * 0.22})`],
      [1, `rgba(${c},0)`],
    ]);
  }
  const haze = ctx.createLinearGradient(0, yOf(-28), 0, yOf(-38));
  haze.addColorStop(0, 'rgba(58,22,32,0)');
  haze.addColorStop(1, 'rgba(58,22,32,1)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, yOf(-28), W, yOf(-38) - yOf(-28));
}

const PAINTERS = {
  learning: [paintLearning, 101],
  nightmarket: [paintNightMarket, 202],
  reunion: [paintReunion, 303],
};

/** 回傳指定場景的天空貼圖 canvas */
export function createSkyCanvas(zoneId, W = 2048, H = 1024) {
  const entry = PAINTERS[zoneId] || PAINTERS.nightmarket;
  const kit = makeKit(W, H, entry[1]);
  entry[0](kit);
  dither(kit);
  return kit.canvas;
}
