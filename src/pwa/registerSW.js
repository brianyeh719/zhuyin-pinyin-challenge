/**
 * 註冊 Service Worker（只在正式建置啟用，開發模式不註冊，避免快取干擾熱更新）。
 * 載入完成、瀏覽器閒置時，請 SW 在背景補齊模型與音效，之後即可離線遊玩。
 * 使用者開啟「省流量」模式時不主動下載大型素材。
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      const ready = await navigator.serviceWorker.ready;
      const saveData = navigator.connection && navigator.connection.saveData;
      if (saveData) return;
      const warm = () => (reg.active || ready.active)?.postMessage({ type: 'WARM' });
      if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 15000 });
      else setTimeout(warm, 8000);
    } catch (err) {
      console.warn('[PWA] Service Worker 註冊失敗', err);
    }
  });
}
