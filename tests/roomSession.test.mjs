import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomSession, RoomError } from '../src/network/RoomSession.js';
import { MemoryHub } from '../src/network/transports/memoryTransport.js';
import { ONLINE_CONFIG } from '../src/data/onlineConfig.js';
import { RewardLedger } from '../src/network/rewardLedger.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FAST = { ...ONLINE_CONFIG, countdownSec: 0.05, minDuration: 0.1, defaultDuration: 0.3, finalGraceMs: 150, joinTimeoutMs: 300, heartbeatMs: 40 };

function makeRoom(n, cfg = FAST) {
  const hub = new MemoryHub();
  const sessions = Array.from({ length: n }, (_, i) => new RoomSession({ transport: hub.createTransport(`p${i}-`), config: cfg }));
  return { hub, sessions };
}
async function setup(n, cfg = FAST) {
  const { hub, sessions } = makeRoom(n, cfg);
  const code = await sessions[0].host({ profile: { name: '房主', skin: 'boy', pet: 'crab' } });
  for (let i = 1; i < n; i++) await sessions[i].join({ code, profile: { name: `玩家${i}`, skin: 'cat', pet: 'dog' } });
  await wait(20);
  return { hub, sessions, code };
}
const cleanup = (sessions) => sessions.forEach((s) => s.leave());

test('房主建立、四位玩家加入，每個人看到的名單一致', async () => {
  const { sessions } = await setup(5);
  sessions.forEach((s) => {
    assert.equal(s.phase, 'lobby');
    assert.equal(s.snapshot().players.length, 5);
    assert.equal(s.hostId, sessions[0].selfId);
  });
  assert.equal(sessions[0].isHost, true);
  assert.equal(sessions[3].isHost, false);
  cleanup(sessions);
});

test('第 6 個人加入會被擋下（客滿）', async () => {
  const { hub, sessions, code } = await setup(5);
  const extra = new RoomSession({ transport: hub.createTransport('x-'), config: FAST });
  await assert.rejects(() => extra.join({ code, profile: { name: '路人' } }), (e) => e instanceof RoomError && e.code === 'full');
  await wait(20);
  sessions.forEach((s) => assert.equal(s.snapshot().players.length, 5));
  assert.equal(extra.phase, 'offline');
  cleanup(sessions);
});

test('房號不存在：逾時後回報找不到房間；格式錯誤立即回報', async () => {
  const { hub } = makeRoom(1);
  const lone = new RoomSession({ transport: hub.createTransport('l-'), config: FAST });
  await assert.rejects(() => lone.join({ code: 'ㄅA-ㄇK-ㄕP', profile: {} }), (e) => e.code === 'not-found');
  assert.equal(lone.phase, 'offline');
  await assert.rejects(() => lone.join({ code: 'nope', profile: {} }), (e) => e.code === 'invalid-code');
});

test('過河前不能開賽；全員過河且至少 2 人才能開賽；只有房主能開', async () => {
  const { sessions } = await setup(3);
  const [host, a, b] = sessions;
  assert.equal(host.startBlocker(), 'not-all-crossed');
  assert.equal(a.start().ok, false);
  host.setCrossed(true); a.setCrossed(true);
  await wait(20);
  assert.equal(host.startBlocker(), 'not-all-crossed');
  b.setCrossed(true);
  await wait(20);
  assert.equal(host.startBlocker(), null);
  assert.equal(a.startBlocker(), 'not-host');
  assert.equal(host.canTravel, false, '開賽前所有人都不能切換場景');
  cleanup(sessions);
});

test('一個人的房間不能開賽', async () => {
  const { sessions } = await setup(1);
  sessions[0].setCrossed(true);
  assert.equal(sessions[0].startBlocker(), 'need-players');
  cleanup(sessions);
});

test('完整一場：練習不算分 → 倒數 → 比賽加分 → 結算排名與獎勵', async () => {
  const { sessions } = await setup(3);
  const [host, a, b] = sessions;
  sessions.forEach((s) => s.setCrossed(true));
  await wait(20);

  // 練習階段答對：不算分
  assert.deepEqual(a.recordCorrect('learning'), { gain: 0, practice: true, combo: 0, score: 0 });

  const results = {};
  sessions.forEach((s, i) => s.on('results', (r) => (results[i] = r)));
  host.setDuration(0.4);
  await wait(10);
  assert.equal(a.duration, 0.4, '房主改時間後所有人同步');

  assert.equal(host.start().ok, true);
  await wait(10);
  sessions.forEach((s) => assert.equal(s.phase, 'countdown'));
  assert.equal(a.recordCorrect('learning').locked, true, '倒數中不計分');
  assert.equal(a.canTravel, false);

  await wait(80);
  sessions.forEach((s) => { assert.equal(s.phase, 'racing'); assert.equal(s.canTravel, true); });

  const r1 = a.recordCorrect('reunion');          // 6x
  const r2 = a.recordCorrect('reunion');          // 連對加成
  const r3 = b.recordCorrect('nightmarket');
  host.recordCorrect('learning');
  host.recordWrong();
  assert.ok(r2.gain > r1.gain, '連對加成');
  assert.equal(r3.gain, ONLINE_CONFIG.baseScore * ONLINE_CONFIG.zoneWeights.nightmarket);
  await wait(30);
  // 每個人都看得到彼此的分數
  const view = host.snapshot().players;
  assert.equal(view.find((p) => p.id === a.selfId).score, r1.gain + r2.gain);
  assert.equal(b.snapshot().players.find((p) => p.id === a.selfId).score, r1.gain + r2.gain);

  await wait(500);
  sessions.forEach((s, i) => { assert.equal(s.phase, 'finished', `玩家 ${i} 應已結算`); assert.ok(results[i]); });
  const ranking = results[0].ranking;
  assert.equal(ranking[0].id, a.selfId);
  assert.equal(ranking[0].rank, 1);
  assert.equal(ranking[0].reward, ONLINE_CONFIG.rewards[0]);
  assert.equal(ranking[1].id, b.selfId);
  // 三台裝置算出一模一樣的名次
  const sig = (r) => r.ranking.map((p) => `${p.id}:${p.score}:${p.rank}:${p.reward}`).join('|');
  assert.equal(sig(results[1]), sig(results[0]));
  assert.equal(sig(results[2]), sig(results[0]));
  assert.equal(results[0].mine.id, host.selfId);

  assert.equal(a.recordCorrect('learning').locked, true, '結束後不再加分');
  cleanup(sessions);
});

test('比賽中才接受加分；過大的單次加分被忽略', async () => {
  const { sessions } = await setup(2);
  const [host, a] = sessions;
  sessions.forEach((s) => s.setCrossed(true));
  await wait(20);
  // 練習階段偽造分數
  a.channel.send({ t: 'score', score: 50 });
  await wait(10);
  assert.equal(host.snapshot().players.find((p) => p.id === a.selfId).score, 0);
  host.setDuration(2);
  host.start();
  await wait(120);
  a.channel.send({ t: 'score', score: 9999 });   // 超過單次上限
  a.channel.send({ t: 'score', score: 40 });     // 合理
  await wait(10);
  assert.equal(host.snapshot().players.find((p) => p.id === a.selfId).score, 40);
  a.channel.send({ t: 'score', score: 10 });     // 分數不能倒退
  await wait(10);
  assert.equal(host.snapshot().players.find((p) => p.id === a.selfId).score, 40);
  cleanup(sessions);
});

test('比賽開始後不能再加入', async () => {
  const { hub, sessions, code } = await setup(2);
  sessions.forEach((s) => s.setCrossed(true));
  await wait(20);
  sessions[0].setDuration(2);
  sessions[0].start();
  await wait(100);
  const late = new RoomSession({ transport: hub.createTransport('late-'), config: FAST });
  await assert.rejects(() => late.join({ code, profile: { name: '遲到' } }), (e) => e.code === 'locked');
  assert.equal(sessions[0].snapshot().players.length, 2);
  cleanup(sessions);
});

test('比賽中有人離線：分數保留在排名裡，其他人照常結算', async () => {
  const { sessions } = await setup(3);
  const [host, a, b] = sessions;
  sessions.forEach((s) => s.setCrossed(true));
  await wait(20);
  host.setDuration(0.4);
  host.start();
  await wait(90);
  b.recordCorrect('reunion');
  await wait(10);
  const bId = b.selfId;
  b.leave();
  await wait(20);
  a.recordCorrect('learning');
  await wait(500);
  assert.equal(host.phase, 'finished');
  const ranking = host.results;
  assert.equal(ranking.length, 3);
  assert.equal(ranking[0].id, bId);
  assert.equal(ranking[0].left, true);
  cleanup(sessions);
});

test('房主離線：剩下的人自動選出新房主，大家都同意是同一個人', async () => {
  const { sessions } = await setup(4);
  const oldHost = sessions[0].selfId;
  const notices = [];
  sessions[1].on('notice', (n) => notices.push(n.kind));
  sessions[0].leave();
  await wait(30);
  const rest = sessions.slice(1);
  const hosts = new Set(rest.map((s) => s.hostId));
  assert.equal(hosts.size, 1);
  assert.notEqual([...hosts][0], oldHost);
  assert.equal(rest.filter((s) => s.isHost).length, 1);
  assert.ok(notices.some((k) => k === 'you-are-host' || k === 'new-host'));
  assert.equal(rest[0].snapshot().players.length, 3);
  cleanup(sessions);
});

test('新房主可以接著開賽', async () => {
  const { sessions } = await setup(3);
  sessions[0].leave();
  await wait(30);
  const rest = sessions.slice(1);
  rest.forEach((s) => s.setCrossed(true));
  await wait(20);
  const newHost = rest.find((s) => s.isHost);
  assert.equal(newHost.start().ok, true);
  cleanup(sessions);
});

test('房主可以踢人（只限練習階段），被踢的人收到通知', async () => {
  const { sessions } = await setup(3);
  const [host, a, b] = sessions;
  let closed = null;
  a.on('closed', (e) => (closed = e));
  assert.equal(a.kick(b.selfId), false, '非房主不能踢');
  assert.equal(host.kick(a.selfId), true);
  await wait(20);
  assert.equal(closed?.reason, 'kicked');
  assert.equal(a.phase, 'offline');
  assert.equal(host.snapshot().players.length, 2);
  assert.equal(b.snapshot().players.length, 2);
  cleanup(sessions);
});

test('再來一局：所有人回到練習階段，分數與過河狀態重置', async () => {
  const { sessions } = await setup(2);
  const [host, a] = sessions;
  sessions.forEach((s) => s.setCrossed(true));
  await wait(20);
  host.setDuration(0.2);
  host.start();
  await wait(60);
  a.recordCorrect('learning');
  await wait(400);
  assert.equal(host.phase, 'finished');
  assert.equal(a.rematch(), false, '只有房主能再來一局');
  let rematchEvents = 0;
  a.on('rematch', () => rematchEvents++);
  assert.equal(host.rematch(), true);
  await wait(20);
  sessions.forEach((s) => {
    assert.equal(s.phase, 'lobby');
    assert.equal(s.me.score, 0);
    assert.equal(s.me.crossed, false);
  });
  assert.equal(rematchEvents, 1);
  cleanup(sessions);
});

test('位置與造型同步：其他人看得到位置、動作、造型、寵物', async () => {
  const { sessions } = await setup(2);
  const [host, a] = sessions;
  a.updateLocal({ zone: 'learning', x: 3.5, z: -2.25, yaw: 1.2, moving: true });
  await wait(20);
  const seen = host.players.get(a.selfId);
  assert.equal(seen.x, 3.5);
  assert.equal(seen.z, -2.25);
  assert.equal(seen.moving, true);
  assert.equal(seen.skin, 'cat');
  assert.equal(seen.pet, 'dog');
  a.setProfile({ skin: 'robot', pet: 'fox' });
  await wait(10);
  assert.equal(host.players.get(a.selfId).skin, 'robot');
  assert.equal(host.players.get(a.selfId).pet, 'fox');
  // 靜止時由心跳補送位置，新加入的人也能拿到
  a.updateLocal({ zone: 'nightmarket', x: 1, z: 1, yaw: 0, moving: false });
  await wait(60);
  assert.equal(host.players.get(a.selfId).zone, 'nightmarket');
  cleanup(sessions);
});

test('同名玩家在每台裝置上都顯示相同的區別名稱', async () => {
  const hub = new MemoryHub();
  const mk = (l) => new RoomSession({ transport: hub.createTransport(l), config: FAST });
  const [h, a, b] = [mk('h'), mk('a'), mk('b')];
  const code = await h.host({ profile: { name: '小明' } });
  await a.join({ code, profile: { name: '小明' } });
  await b.join({ code, profile: { name: '小明' } });
  await wait(20);
  const names = (s) => s.snapshot().players.map((p) => `${p.id}=${p.name}`).sort().join(',');
  assert.equal(names(h), names(a));
  assert.equal(names(a), names(b));
  assert.equal(new Set(h.snapshot().players.map((p) => p.name)).size, 3);
  [h, a, b].forEach((s) => s.leave());
});

test('獎勵帳本：同一場比賽只能領一次', () => {
  const store = new Map();
  const ledger = new RewardLedger({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
  assert.equal(ledger.claim('m1'), true);
  assert.equal(ledger.claim('m1'), false);
  assert.equal(ledger.claim('m2'), true);
  assert.equal(ledger.claim(''), false);
  assert.equal(new RewardLedger({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }).has('m1'), true);
});
