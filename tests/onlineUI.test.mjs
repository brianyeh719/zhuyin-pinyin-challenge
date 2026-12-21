import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// 最小的瀏覽器環境（只為了驗證畫面能正確產生與互動，不含 3D）
const dom = new JSDOM('<!doctype html><body><div id="modal-root" class="hidden"></div><div id="online-hud"></div><div id="online-countdown"></div></body>', { url: 'https://game.test/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.HTMLElement = dom.window.HTMLElement;

const { RoomSession } = await import('../src/network/RoomSession.js');
const { MemoryHub } = await import('../src/network/transports/memoryTransport.js');
const { ONLINE_CONFIG } = await import('../src/data/onlineConfig.js');
const { OnlineLobbyUI } = await import('../src/ui/OnlineLobbyUI.js');
const { OnlineHUD } = await import('../src/ui/OnlineHUD.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FAST = { ...ONLINE_CONFIG, countdownSec: 0.05, minDuration: 0.1, defaultDuration: 0.3, finalGraceMs: 150, heartbeatMs: 40 };

function fakeQuiz() {
  const root = document.getElementById('modal-root');
  return {
    _openModalHtml(html) { root.innerHTML = `<div class="modal-backdrop" id="modal-backdrop">${html}</div>`; root.classList.remove('hidden'); },
    closeModal() { root.innerHTML = ''; root.classList.add('hidden'); },
  };
}

test('選單：用畫面按鍵輸入房號、建立房間、顯示大廳與規則', async () => {
  const hub = new MemoryHub();
  const hostSession = new RoomSession({ transport: hub.createTransport('h'), config: FAST });
  const quiz = fakeQuiz();
  const lobby = new OnlineLobbyUI({ quizUI: quiz, session: hostSession, getProfile: () => ({ skin: 'boy', pet: 'crab' }) });
  lobby.open();
  assert.ok(document.getElementById('online-panel'));
  assert.equal(document.getElementById('online-join').disabled, true);

  // 依序點選 ㄅ A ㄇ K ㄕ P
  for (const ch of ['ㄅ', 'A', 'ㄇ', 'K', 'ㄕ', 'P']) {
    const btn = [...document.querySelectorAll('.online-key[data-k]')].find((b) => b.dataset.k === ch);
    assert.ok(btn, `應該出現按鍵 ${ch}`);
    btn.click();
  }
  assert.equal(document.getElementById('online-join').disabled, false);
  assert.equal(document.getElementById('online-code').textContent.replace(/-/g, ''), 'ㄅAㄇKㄕP');

  let entered = null;
  lobby.onEntered = (code) => (entered = code);
  document.getElementById('online-create').click();
  await wait(30);
  assert.ok(entered);
  assert.equal(hostSession.phase, 'lobby');

  lobby.open();
  assert.match(document.getElementById('online-roomcode').textContent, /^[ㄅ-ㄙ][A-Z]-[ㄅ-ㄙ][A-Z]-[ㄅ-ㄙ][A-Z]$/);
  assert.ok(document.getElementById('online-start').disabled, '只有一個人不能開賽');
  assert.ok(document.querySelector('.online-rules'));
  hostSession.leave();
});

test('大廳 → 比賽 → 結算畫面（兩位玩家）與 HUD 排行榜', async () => {
  const hub = new MemoryHub();
  const a = new RoomSession({ transport: hub.createTransport('a'), config: FAST });
  const b = new RoomSession({ transport: hub.createTransport('b'), config: FAST });
  const quiz = fakeQuiz();
  const lobby = new OnlineLobbyUI({ quizUI: quiz, session: a, getProfile: () => ({}) });
  const hud = new OnlineHUD({ session: a });
  const code = await a.host({ profile: { name: '甲' } });
  await b.join({ code, profile: { name: '乙' } });
  await wait(20);

  lobby.open();
  assert.equal(document.querySelectorAll('.online-player').length, 2);
  assert.equal(document.querySelectorAll('[data-kick]').length, 1, '房主看得到踢人鈕');
  assert.equal(document.querySelectorAll('.online-board__list .online-row').length, 2);

  a.setCrossed(true); b.setCrossed(true);
  await wait(20);
  assert.equal(document.getElementById('online-start').disabled, false);
  assert.match(document.getElementById('online-chips').textContent, /1 分鐘.*2 分鐘.*3 分鐘.*5 分鐘/s);

  a.setDuration(0.3);
  document.getElementById('online-start').click();
  await wait(100);
  assert.ok(document.getElementById('online-clock'), '比賽中顯示倒數時鐘');
  b.recordCorrect('reunion');
  await wait(20);
  assert.match(document.querySelector('.online-board__list .online-row').textContent, /乙/, '分數最高的排第一');

  let results = null;
  a.on('results', (r) => (results = r));
  await wait(700);
  assert.ok(results);
  lobby.openResults({ reward: 20, balance: 20 });
  assert.equal(document.querySelectorAll('.online-podium__row').length, 2);
  assert.match(document.querySelector('.online-podium__row').textContent, /乙/);
  assert.ok(document.getElementById('online-rematch'));
  assert.match(document.querySelector('.online-reward-line').textContent, /沒有得分/, '甲 0 分所以沒有獎勵');
  a.leave(); b.leave();
});

test('加入不存在的房間時顯示錯誤訊息，不會卡住', async () => {
  const hub = new MemoryHub();
  const s = new RoomSession({ transport: hub.createTransport('x'), config: { ...FAST, joinTimeoutMs: 100 } });
  const lobby = new OnlineLobbyUI({ quizUI: fakeQuiz(), session: s, getProfile: () => ({}) });
  lobby.open({ prefillCode: 'ㄅA-ㄇK-ㄕP' });
  assert.equal(document.getElementById('online-join').disabled, false);
  document.getElementById('online-join').click();
  await wait(250);
  assert.match(document.getElementById('online-msg').textContent, /找不到/);
  assert.equal(s.phase, 'offline');
});
