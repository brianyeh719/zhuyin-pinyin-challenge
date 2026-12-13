import { SKIN_CATALOG, DEFAULT_SKIN_ID } from './skinCatalog.js';

const STORAGE_KEY = 'zhuyin_skin_inventory_v1';

/**
 * 皮膚擁有／裝備狀態（獨立 localStorage 鍵，不影響原本的積分存檔格式）
 * 價格為 0 的皮膚永遠視為已擁有。
 * 傳入 catalog / storageKey / defaultId 就能管理另一類商品（寵物用同一套邏輯）。
 */
export class SkinInventory {
  constructor({ catalog = SKIN_CATALOG, storageKey = STORAGE_KEY, defaultId = DEFAULT_SKIN_ID } = {}) {
    this.catalog = catalog;
    this.storageKey = storageKey;
    this.owned = new Set(catalog.filter((s) => s.price === 0).map((s) => s.id));
    this.equipped = defaultId;
    this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      (parsed.owned || []).forEach((id) => {
        if (this._find(id)) this.owned.add(id);
      });
      if (parsed.equipped && this.owned.has(parsed.equipped)) {
        this.equipped = parsed.equipped;
      }
    } catch {
      // 忽略讀取錯誤
    }
  }

  _save() {
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({ owned: [...this.owned], equipped: this.equipped })
      );
    } catch {
      // 忽略寫入錯誤
    }
  }

  _find(id) {
    return this.catalog.find((s) => s.id === id) || null;
  }

  isOwned(id) {
    return this.owned.has(id);
  }

  /**
   * 購買皮膚。spend(price) 由呼叫端提供：扣款成功回傳 true。
   * @returns {{ok: boolean, reason?: 'unknown'|'owned'|'insufficient'}}
   */
  purchase(id, spend) {
    const skin = this._find(id);
    if (!skin) return { ok: false, reason: 'unknown' };
    if (this.owned.has(id)) return { ok: false, reason: 'owned' };
    if (!spend(skin.price)) return { ok: false, reason: 'insufficient' };
    this.owned.add(id);
    this._save();
    return { ok: true };
  }

  equip(id) {
    if (!this.owned.has(id)) return false;
    this.equipped = id;
    this._save();
    return true;
  }
}
