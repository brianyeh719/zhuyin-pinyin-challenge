import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomCode, normalizeRoomCode, buildInviteUrl, readRoomFromUrl, CODE_ZHUYIN, CODE_LETTERS } from '../src/network/roomCode.js';

test('產生的房號是三組注音加英文，且能通過 normalize', () => {
  for (let i = 0; i < 200; i++) {
    const code = createRoomCode();
    assert.match(code, /^[ㄅ-ㄙ][A-Z]-[ㄅ-ㄙ][A-Z]-[ㄅ-ㄙ][A-Z]$/);
    assert.equal(normalizeRoomCode(code), code);
    assert.ok(!/[IO]/.test(code));
  }
});

test('輸入寬鬆：大小寫、全形、空白與連字號都可以', () => {
  assert.equal(normalizeRoomCode('ㄅａ ㄇk-ㄕp'), 'ㄅA-ㄇK-ㄕP');
  assert.equal(normalizeRoomCode('ㄅAㄇKㄕP'), 'ㄅA-ㄇK-ㄕP');
  assert.equal(normalizeRoomCode('  ㄅＡ－ㄇＫ－ㄕＰ '), 'ㄅA-ㄇK-ㄕP');
});

test('不合法的房號回傳 null', () => {
  assert.equal(normalizeRoomCode(''), null);
  assert.equal(normalizeRoomCode(null), null);
  assert.equal(normalizeRoomCode('ㄅA-ㄇK'), null);
  assert.equal(normalizeRoomCode('AA-BB-CC'), null);
  assert.equal(normalizeRoomCode('ㄅㄆ-ㄇK-ㄕP'), null);
  assert.equal(normalizeRoomCode('ㄅA-ㄇK-ㄕP-ㄗZ'), null);
  assert.equal(normalizeRoomCode('ㄅO-ㄇK-ㄕP'), null); // O 不在字母表
});

test('分享連結往返一致，其他參數被清掉', () => {
  const url = buildInviteUrl('ㄅA-ㄇK-ㄕP', 'https://game.example/play?x=1#frag');
  assert.equal(readRoomFromUrl(url), 'ㄅA-ㄇK-ㄕP');
  assert.ok(!url.includes('x=1') && !url.includes('frag'));
  assert.equal(readRoomFromUrl('https://game.example/?room=bad'), null);
  assert.equal(readRoomFromUrl('https://game.example/'), null);
});

test('字母表與注音表沒有重複', () => {
  assert.equal(new Set(CODE_ZHUYIN).size, CODE_ZHUYIN.length);
  assert.equal(new Set(CODE_LETTERS).size, CODE_LETTERS.length);
});
