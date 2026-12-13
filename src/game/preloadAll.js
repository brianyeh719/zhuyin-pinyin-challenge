/**
 * 開場預先載入：讓模型、背景音樂、注音發音檔與各場景的 GPU 資源在進入遊戲前就準備好。
 *
 * 進度掛在 three 的 DefaultLoadingManager 上（開場畫面本來就在看它），所以 SplashScreen 不必認識這個模組：
 * 先用 holdLoading() 掛一個「閘門」項目，preloadAll 全部做完才結束，開場畫面在那之前不會出現「點擊進入」。
 * 任何一項失敗或逾時都只略過（遊戲中仍會照原本的方式按需載入），不會把玩家卡住。
 */
import * as THREE from 'three';
import { assetLoader } from './AssetLoader3D.js';
import { SKIN_CATALOG } from '../data/skinCatalog.js';
import { PET_CATALOG } from '../data/petCatalog.js';
import { ALL_ZHUYIN_SYMBOLS } from '../data/zhuyinData.js';

// 讓 Player3D 自己的 GLTFLoader 也能直接用已下載的模型檔
THREE.Cache.enabled = true;

const GATE = 'preload:gate';
const ITEM_TIMEOUT_MS = 60000;
const QUIET_MS = 200;
const SLICE_MS = 8; // 每次連續佔用主執行緒的目標上限
const ZONES = ['learning', 'nightmarket', 'reunion'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 把一個工作算進載入進度；失敗或逾時都視為「做完了」 */
function track(name, promise) {
  const manager = THREE.DefaultLoadingManager;
  manager.itemStart(name);
  return Promise.race([promise, sleep(ITEM_TIMEOUT_MS)])
    .catch((err) => console.warn('預先載入失敗：', name, err))
    .finally(() => manager.itemEnd(name));
}

/** 等場景裡的模型都下載並掛上（有些攤位是一個接一個載入，所以要等到數量不再增加） */
async function waitForModels() {
  let count = -1;
  while (count !== assetLoader.cache.size) {
    count = assetLoader.cache.size;
    await Promise.allSettled([...assetLoader.cache.values()]);
    await sleep(QUIET_MS);
  }
}

/**
 * 暫時把某個場景的東西全部打開，執行 fn（必須是同步的），再還原成目前場景。
 * 整段在同一個同步區塊內完成，玩家看不到任何變化。
 */
function withZone(engine, zoneId, fn) {
  const { scene, camera, world, skybox } = engine;
  const restore = [];
  world.setActiveZone(zoneId);
  skybox.setZone(zoneId);
  scene.traverse((o) => {
    if (!(o.isMesh || o.isSprite || o.isPoints || o.isLine)) return;
    // 天空球由 skybox.setZone 決定顯示哪一顆，不要全部打開
    if (o.parent === skybox.group && !o.visible) return;
    restore.push([o, o.visible, o.frustumCulled]);
    o.visible = true;
    o.frustumCulled = false;
  });
  try {
    return fn();
  } finally {
    restore.forEach(([o, visible, culled]) => {
      o.visible = visible;
      o.frustumCulled = culled;
    });
    world.setActiveZone(engine.activeZone);
    skybox.setZone(engine.activeZone);
    skybox.update(0, camera);
  }
}

/** 貼圖一張一張傳上 GPU，中間讓出主執行緒 */
async function uploadTextures({ renderer, scene }) {
  const textures = new Set();
  scene.traverse((o) => {
    [o.material ?? []].flat().forEach((m) => {
      Object.values(m).forEach((v) => {
        if (v?.isTexture && v.image) textures.add(v);
      });
    });
  });
  let sliceStart = performance.now();
  for (const texture of textures) {
    renderer.initTexture(texture);
    if (performance.now() - sliceStart > SLICE_MS) {
      await sleep(16);
      sliceStart = performance.now();
    }
  }
}

/**
 * 等顯示卡在背景把著色器編譯完（瀏覽器不支援平行編譯時會立刻通過）。
 * 不用 renderer.compileAsync：它遇到部分材質會丟出例外、Promise 永遠不結束。
 */
async function waitForShaders(renderer, maxMs = 10000) {
  const start = performance.now();
  while (renderer.info.programs.some((p) => !p.isReady()) && performance.now() - start < maxMs) {
    await sleep(30);
  }
}

/** 先非同步編譯著色器，再完整畫一次把模型傳上 GPU，第一次切換場景才不會頓住 */
async function warmUpZone(engine, zoneId) {
  const { renderer, scene, camera } = engine;
  await sleep(30); // 讓開場畫面的進度條與動畫有機會更新
  withZone(engine, zoneId, () => renderer.compile(scene, camera)); // 只送出編譯，不在這裡等
  await waitForShaders(renderer);
  await uploadTextures(engine);
  await sleep(30);
  withZone(engine, zoneId, () => renderer.render(scene, camera));
  renderer.render(scene, camera); // 畫布停在目前場景
}

/** 在任何資源開始載入前呼叫，讓進度維持「尚未完成」直到 preloadAll 結束 */
export function holdLoading() {
  THREE.DefaultLoadingManager.itemStart(GATE);
}

export function preloadAll({ engine, bgm, sfx }) {
  const manager = THREE.DefaultLoadingManager;

  const run = async () => {
    // 商店裡的角色與寵物（場景本身的模型在建立引擎時就開始載入了）
    const shopModels = [...SKIN_CATALOG, ...PET_CATALOG].filter((item) => item.kind === 'glb' && item.url);
    shopModels.forEach((item) => assetLoader.load(item.url).catch(() => {}));

    await Promise.all([
      waitForModels(),
      ...bgm.preload(track),
      ...sfx.preload(ALL_ZHUYIN_SYMBOLS.map((s) => s.id), track),
      track('preload:voices', sfx.whenVoicesReady()),
    ]);

    for (const zoneId of ZONES) {
      await track(`preload:zone-${zoneId}`, warmUpZone(engine, zoneId));
    }
  };

  return run()
    .catch((err) => console.warn('預先載入中斷：', err))
    .finally(() => manager.itemEnd(GATE));
}
