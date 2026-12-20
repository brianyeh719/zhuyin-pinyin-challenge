// 由 tools/icon-source.svg 產生 PWA 圖示（需要 playwright：npx playwright install chromium）
// 用法：node tools/make-icons.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const svg = fs.readFileSync(path.join(__dirname, 'icon-source.svg'), 'utf8');
const out = path.join(__dirname, '..', 'public', 'icons');
// maskable：內容縮到安全區（中央 80%），四周留給系統裁切
const targets = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.8],
  ['apple-touch-icon.png', 180, 1],
  ['favicon-32.png', 32, 1],
];

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const [name, size, scale] of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    // 背景鋪滿整張圖，只把前景內容縮進安全區，避免出現方框邊
    const t = (512 * (1 - scale)).toFixed(1);
    const body =
      scale === 1
        ? svg
        : svg
            .replace(/(<rect width="1024" height="1024"[^>]*\/>)/, `$1<g transform="translate(${t} ${t}) scale(${scale})">`)
            .replace('</svg>', '</g></svg>');
    await page.setContent(
      `<body style="margin:0">${body.replace(/width="1024" height="1024"/, `width="${size}" height="${size}"`)}</body>`
    );
    await page.screenshot({ path: path.join(out, name) });
    await page.close();
  }
  await browser.close();
  console.log('icons written to', out);
})();
