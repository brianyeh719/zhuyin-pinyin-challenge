import * as THREE from 'three';

/**
 * 過年圍爐場景專用的程式繪製貼圖（地板、春聯、福字、名牌）
 * 與其他場景共用的貼圖工具分開放，避免動到既有 textureUtils.js。
 */

const FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif';
const SERIF = '"DFKai-SB", "Kaiti TC", "BiauKai", "Noto Serif TC", serif';

function finish(canvas, repeat) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  return tex;
}

/** 暖色木地板 */
export function createWoodFloorTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const shade = 98 + ((row * 37) % 22);
    ctx.fillStyle = `rgb(${shade + 40}, ${shade - 8}, ${shade - 44})`;
    ctx.fillRect(0, row * plankH, 512, plankH);
    ctx.strokeStyle = 'rgba(60, 28, 10, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, row * plankH, 512, plankH);
    ctx.strokeStyle = 'rgba(70, 32, 12, 0.18)';
    ctx.lineWidth = 1.5;
    for (let g = 0; g < 4; g++) {
      const y = row * plankH + 10 + g * 14 + ((row * 7) % 5);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(150, y - 4, 330, y + 5, 512, y - 1);
      ctx.stroke();
    }
    const cut = (row * 173) % 400 + 40;
    ctx.beginPath();
    ctx.moveTo(cut, row * plankH);
    ctx.lineTo(cut, (row + 1) * plankH);
    ctx.stroke();
  }
  return finish(c, [6, 6]);
}

/** 中央圓形紅地毯（金色雲紋邊） */
export function createRoundCarpetTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  const g = ctx.createRadialGradient(256, 256, 30, 256, 256, 250);
  g.addColorStop(0, '#c62828');
  g.addColorStop(0.85, '#9f1d1d');
  g.addColorStop(1, '#7f1616');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(256, 256, 248, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 232, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(256, 256, 214, 0, Math.PI * 2);
  ctx.stroke();
  // 一圈小圓點裝飾
  ctx.fillStyle = 'rgba(251, 191, 36, 0.75)';
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(256 + Math.cos(a) * 196, 256 + Math.sin(a) * 196, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  return finish(c);
}

/** 大「福」字斗方（菱形紅底金字） */
export function createFuTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#c1121f';
  ctx.fillRect(-82, -82, 164, 164);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.strokeRect(-82, -82, 164, 164);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#fde047';
  ctx.font = `bold 128px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('福', 0, 8);
  return finish(c);
}

/** 直式春聯 */
export function createCoupletTexture(text) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c1121f';
  ctx.fillRect(0, 0, 128, 512);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 118, 502);
  ctx.fillStyle = '#fde047';
  ctx.font = `bold 62px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  const step = 472 / chars.length;
  chars.forEach((ch, i) => ctx.fillText(ch, 64, 20 + step * (i + 0.5)));
  return finish(c);
}

/** 横批 */
export function createBannerTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c1121f';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 502, 118);
  ctx.fillStyle = '#fde047';
  ctx.font = `bold 72px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 68);
  return finish(c);
}

/** 親戚頭上的名牌（紅包造型：稱謂＋小色塊） */
export function createNameplateTexture(name, color = '#b45309') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(255, 250, 235, 0.96)';
  ctx.beginPath();
  ctx.roundRect(8, 10, 240, 70, 26);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = '#7c2d12';
  ctx.font = `bold ${name.length > 2 ? 34 : 40}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 47, 210);
  return finish(c);
}
