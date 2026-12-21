import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGain, rankPlayers, rewardForRank, buildResults, formatClock } from '../src/network/raceScoring.js';
import { ONLINE_CONFIG as C } from '../src/data/onlineConfig.js';

test('越後面的場景分數越高', () => {
  const a = computeGain('learning', 0), b = computeGain('nightmarket', 0), c = computeGain('reunion', 0);
  assert.ok(a < b && b < c, `${a} < ${b} < ${c}`);
  assert.equal(a, C.baseScore * C.zoneWeights.learning);
});

test('連對加成有上限', () => {
  assert.ok(computeGain('learning', 3) > computeGain('learning', 0));
  assert.equal(computeGain('learning', 5), computeGain('learning', 99));
  assert.equal(computeGain('learning', -4), computeGain('learning', 0));
  assert.equal(computeGain('unknown-zone', 0), C.baseScore);
});

test('單次加分不會超過設定的上限（防呆數值要與 maxSingleGain 搭配）', () => {
  const max = Math.max(...Object.keys(C.zoneWeights).map((z) => computeGain(z, 99)));
  assert.ok(max <= C.maxSingleGain, `最大單次加分 ${max} 超過 maxSingleGain ${C.maxSingleGain}`);
});

test('排名：高分在前，同分並列', () => {
  const r = rankPlayers([
    { id: 'a', name: 'A', score: 50 },
    { id: 'b', name: 'B', score: 80 },
    { id: 'c', name: 'C', score: 50 },
    { id: 'd', name: 'D', score: 10 },
  ]);
  assert.deepEqual(r.map((p) => [p.id, p.rank]), [['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
});

test('獎勵：依名次、0 分沒有、至少參與獎', () => {
  assert.equal(rewardForRank(1, 10), C.rewards[0]);
  assert.equal(rewardForRank(5, 10), C.rewards[4]);
  assert.equal(rewardForRank(6, 10), C.participationReward);
  assert.equal(rewardForRank(1, 0), 0);
});

test('一個人開房間不會發獎勵', () => {
  assert.equal(buildResults([{ id: 'a', name: 'A', score: 999 }])[0].reward, 0);
  const two = buildResults([{ id: 'a', name: 'A', score: 5 }, { id: 'b', name: 'B', score: 0 }]);
  assert.deepEqual(two.map((p) => p.reward), [C.rewards[0], 0]);
});

test('倒數時鐘格式', () => {
  assert.equal(formatClock(120), '2:00');
  assert.equal(formatClock(59.2), '1:00');
  assert.equal(formatClock(-3), '0:00');
});
