import { SKIN_CATALOG } from '../data/skinCatalog.js';
import { PET_CATALOG } from '../data/petCatalog.js';
import { soundEngine } from '../audio/soundEngine.js';
import { icon } from './icons.js';
import { SkinPreview } from './SkinPreview.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * 商店（角色／寵物兩個分頁）：以積分購買／裝備。
 * 與既有程式的耦合僅限：QuizUI 的彈窗（_openModalHtml / closeModal）、積分（state.score / spendScore）。
 */
export class SkinShopUI {
  /**
   * @param {{ quizUI: import('./QuizUI.js').QuizUI,
   *   inventory: import('../data/skinInventory.js').SkinInventory, onEquip: (skin) => void,
   *   petInventory: import('../data/skinInventory.js').SkinInventory, onEquipPet: (pet) => void }} opts
   */
  constructor({ quizUI, inventory, onEquip, petInventory, onEquipPet }) {
    this.quizUI = quizUI;
    this.tabs = {
      skin: {
        label: '角色', inventory, onEquip, items: () => this._visibleSkins(),
        title: '選擇你的角色皮膚', hint: '答題賺積分，用積分購買新角色；每個角色都有專屬走路動畫。',
        equipLabel: '換上這個角色', equipped: '已換上', owned: '這個角色你已經擁有了。',
      },
      pet: {
        label: '寵物', inventory: petInventory, onEquip: onEquipPet, items: () => PET_CATALOG,
        title: '選擇跟著你的寵物', hint: '答題賺積分，用積分帶回新寵物；寵物會跟著你走，點牠有反應。',
        equipLabel: '帶這隻寵物', equipped: '現在由牠陪你：', owned: '這隻寵物你已經擁有了。',
      },
    };
    this.tab = 'skin';
    this.selectedId = inventory.equipped;
    this.preview = null;
    // 自備模型（optional）只有在檔案真的存在時才上架
    this.availableOptional = new Set();
    this._probeOptionalSkins();
  }

  async _probeOptionalSkins() {
    await Promise.all(
      SKIN_CATALOG.filter((s) => s.optional).map(async (skin) => {
        try {
          const res = await fetch(skin.url, { method: 'HEAD' });
          const type = res.headers.get('content-type') || '';
          // 開發伺服器對不存在的檔案可能回傳 index.html，要排除
          if (res.ok && !type.includes('text/html')) this.availableOptional.add(skin.id);
        } catch {
          // 不可用就維持隱藏
        }
      })
    );
    if (document.getElementById('shop-grid')) this._refreshGrid();
  }

  _visibleSkins() {
    return SKIN_CATALOG.filter((s) => !s.optional || this.availableOptional.has(s.id));
  }

  /** 目前分頁的設定 */
  get current() {
    return this.tabs[this.tab];
  }

  _item(id) {
    return this.current.items().find((s) => s.id === id) || null;
  }

  _switchTab(tab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.selectedId = this.current.inventory.equipped;
    soundEngine.playClick();
    this._setMessage('');
    this._refreshTabs();
    this._refreshGrid();
    this._refreshPanel();
    this._showPreview();
  }

  _refreshTabs() {
    document.querySelectorAll('.shop-tab').forEach((btn) => {
      const active = btn.dataset.tab === this.tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.getElementById('modal-title').textContent = this.current.title;
    document.getElementById('shop-hint').textContent = this.current.hint;
    document.getElementById('shop-grid').setAttribute('aria-label', `${this.current.label}清單`);
    document.getElementById('shop-canvas').setAttribute('aria-label', `${this.current.label}預覽（走路動畫）`);
  }

  _showPreview() {
    this.preview?.setSkin(this._item(this.selectedId));
  }

  open() {
    this.tab = 'skin';
    this.selectedId = this.current.inventory.equipped;

    const html = `
      <div class="quiz-card wide-card skin-shop" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="quiz-header">
          <div class="header-title-group">
            <div class="header-eyebrow">
              <span>商店</span>
              <span class="shop-balance">${icon('coins')}<strong class="tabular-count" id="shop-balance">0</strong><span>積分</span></span>
            </div>
            <h2 id="modal-title"></h2>
            <p class="sub-focus" id="shop-hint"></p>
          </div>
          <button class="icon-close-btn" id="btn-close-modal" aria-label="關閉">${icon('close')}</button>
        </div>

        <div class="shop-tabs" role="tablist" aria-label="商店分類">
          ${Object.entries(this.tabs).map(([id, t]) => `<button type="button" class="shop-tab" role="tab" data-tab="${id}">${t.label}</button>`).join('')}
        </div>

        <div class="shop-layout">
          <div class="shop-stage">
            <canvas class="shop-canvas" id="shop-canvas"></canvas>
            <div class="shop-info">
              <div class="shop-info-name" id="shop-info-name"></div>
              <p class="shop-info-blurb" id="shop-info-blurb"></p>
            </div>
            <button class="primary-pill shop-action" id="shop-action" type="button"></button>
            <p class="shop-msg" id="shop-msg" role="status" aria-live="polite"></p>
          </div>
          <div class="shop-grid" id="shop-grid" role="listbox"></div>
        </div>
      </div>
    `;

    this.quizUI._openModalHtml(html);

    document.getElementById('btn-close-modal').onclick = () => {
      soundEngine.playClick();
      this.quizUI.closeModal();
    };

    try {
      this.preview = new SkinPreview(document.getElementById('shop-canvas'));
    } catch {
      this.preview = null; // 無 WebGL 時仍可購買，只是沒有預覽
    }
    document.querySelectorAll('.shop-tab').forEach((btn) => {
      btn.onclick = () => this._switchTab(btn.dataset.tab);
    });
    this._refreshTabs();
    this._refreshGrid();
    this._refreshPanel();
    this._showPreview();
  }

  _select(id) {
    if (id === this.selectedId) return;
    this.selectedId = id;
    soundEngine.playClick();
    this._setMessage('');
    this._refreshGrid();
    this._refreshPanel();
    this._showPreview();
  }

  _refreshGrid() {
    const grid = document.getElementById('shop-grid');
    if (!grid) return;
    const score = this.quizUI.state.score;

    const { inventory, items } = this.current;
    grid.innerHTML = items().map((skin) => {
      const owned = inventory.isOwned(skin.id);
      const equipped = inventory.equipped === skin.id;
      const affordable = score >= skin.price;
      let tag;
      if (equipped) tag = `<span class="skin-tag is-equipped">${icon('check')}使用中</span>`;
      else if (owned) tag = `<span class="skin-tag is-owned">已擁有</span>`;
      else tag = `<span class="skin-tag ${affordable ? '' : 'is-short'}">${icon('coins')}${skin.price}</span>`;

      return `
        <button type="button" class="skin-card ${skin.id === this.selectedId ? 'is-selected' : ''} ${owned ? 'is-owned' : ''}"
                role="option" aria-selected="${skin.id === this.selectedId}" data-skin="${esc(skin.id)}">
          <span class="skin-swatch" style="--skin-tint:${esc(skin.tint)}"><span class="skin-emoji" aria-hidden="true">${skin.emoji}</span></span>
          <span class="skin-name">${esc(skin.name)}</span>
          ${tag}
        </button>
      `;
    }).join('');

    grid.querySelectorAll('.skin-card').forEach((card) => {
      card.onclick = () => this._select(card.dataset.skin);
    });
  }

  _refreshPanel() {
    const skin = this._item(this.selectedId);
    if (!skin) return;
    const score = this.quizUI.state.score;
    const owned = this.current.inventory.isOwned(skin.id);
    const equipped = this.current.inventory.equipped === skin.id;

    document.getElementById('shop-balance').textContent = score;
    document.getElementById('shop-info-name').textContent = `${skin.emoji} ${skin.name}`;
    document.getElementById('shop-info-blurb').textContent = skin.blurb;

    const btn = document.getElementById('shop-action');
    btn.classList.remove('is-disabled');
    btn.disabled = false;

    if (equipped) {
      btn.innerHTML = `${icon('check')}<span>使用中</span>`;
      btn.disabled = true;
      btn.classList.add('is-disabled');
      btn.onclick = null;
    } else if (owned) {
      btn.innerHTML = `<span>${this.current.equipLabel}</span>${icon('arrowRight')}`;
      btn.onclick = () => this._equip(skin);
    } else if (score >= skin.price) {
      btn.innerHTML = `${icon('coins')}<span>用 ${skin.price} 積分購買</span>`;
      btn.onclick = () => this._buy(skin);
    } else {
      btn.innerHTML = `${icon('coins')}<span>還差 ${skin.price - score} 積分</span>`;
      btn.disabled = true;
      btn.classList.add('is-disabled');
      btn.onclick = null;
      this._setMessage('多挑戰夜市攤位與九份淘金台，就能賺到更多積分！');
    }
  }

  _setMessage(text, tone = '') {
    const el = document.getElementById('shop-msg');
    if (!el) return;
    el.textContent = text;
    el.className = `shop-msg ${tone}`;
  }

  _equip(skin) {
    const { inventory, onEquip, equipped } = this.current;
    if (!inventory.equip(skin.id)) return;
    soundEngine.playClick();
    if (onEquip) onEquip(skin);
    this._setMessage(`${equipped}「${skin.name}」`, 'is-ok');
    this._refreshGrid();
    this._refreshPanel();
  }

  _buy(skin) {
    const { inventory, onEquip, equipped, owned } = this.current;
    const result = inventory.purchase(skin.id, (price) => this.quizUI.spendScore(price));
    if (!result.ok) {
      soundEngine.playWrong();
      this._setMessage(result.reason === 'insufficient' ? '積分不足，無法購買。' : owned, 'is-error');
      this._refreshGrid();
      this._refreshPanel();
      return;
    }
    soundEngine.playCorrect();
    // 購買後直接換上
    inventory.equip(skin.id);
    if (onEquip) onEquip(skin);
    this._refreshGrid();
    this._refreshPanel();
    this._setMessage(`購買成功！${equipped}「${skin.name}」`, 'is-ok');
  }
}
