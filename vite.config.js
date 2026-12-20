import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * 建置完成後產生 /precache-manifest.json 給 Service Worker 使用：
 * - shell：首頁 + 打包出的 js/css + 圖示 + manifest（安裝時一定要存好，才能離線開啟）
 * - media：模型、音效、貼圖等大型素材（背景慢慢補進快取）
 * - version：依檔名與大小算出，內容一變就會換快取
 */
function precacheManifest() {
  let outDir = 'dist';
  return {
    name: 'precache-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files = [];
      const walk = (dir) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push({ url: '/' + relative(outDir, full).split(sep).join('/'), size: statSync(full).size });
        }
      };
      walk(outDir);

      const skip = new Set(['/sw.js', '/precache-manifest.json', '/index.html']);
      const usable = files.filter((f) => !skip.has(f.url) && !f.url.endsWith('.map'));
      const isShell = (u) => u.startsWith('/assets/') && /\.(js|css)$/.test(u);
      const shell = ['/', '/manifest.webmanifest', ...usable.map((f) => f.url).filter((u) => isShell(u) || u.startsWith('/icons/'))];
      const media = usable.map((f) => f.url).filter((u) => !shell.includes(u));

      const version = createHash('sha1')
        .update(usable.map((f) => f.url + ':' + f.size).join('|'))
        .digest('hex')
        .slice(0, 10);
      writeFileSync(join(outDir, 'precache-manifest.json'), JSON.stringify({ version, shell, media }));
    },
  };
}

export default defineConfig({
  plugins: [precacheManifest()],
});
