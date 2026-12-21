/**
 * 線上競賽的所有可調參數（純資料，不依賴任何其他模組）。
 * 想調整平衡（倍率、獎勵、時間選項）只需要改這裡。
 */
export const ONLINE_CONFIG = {
  /** 連線服務用來區分「這個遊戲」的識別字（不同遊戲即使房號相同也不會互相干擾） */
  appId: 'brianyeh719.zhuyin-pinyin-challenge',
  maxPlayers: 5,

  /** 開賽前倒數秒數（讓所有人同時起跑） */
  countdownSec: 3,
  /** 房主可選的比賽時間（秒）；預設 2 分鐘，也可自訂分鐘數 */
  durationOptions: [60, 120, 180, 300],
  defaultDuration: 120,
  minDuration: 30,
  maxDuration: 600,

  /** 每答對一題的基本分 × 場景倍率：越後面的場景越難，分數越高 */
  baseScore: 10,
  zoneWeights: { learning: 1, nightmarket: 3, reunion: 6 },
  /** 連續答對加成：每多連對一題 +10%，最多加到 +50% */
  comboStep: 0.1,
  comboCap: 5,

  /** 名次獎勵（遊戲積分，直接存進原本的積分錢包）；同分並列取較好的名次 */
  rewards: [300, 220, 160, 100, 60],
  /** 比賽結束時得分 > 0 的參賽者至少拿到的參與獎 */
  participationReward: 20,
  /** 至少要有幾個人才能開賽、才發獎勵（一個人開房間不會賺積分） */
  minPlayersToStart: 2,

  /** 位置同步頻率（次/秒）與「靜止時的心跳」間隔（毫秒） */
  stateHz: 10,
  heartbeatMs: 1000,
  /** 加入別人的房間時，等多久還沒有房主回應就當作「找不到房間」 */
  joinTimeoutMs: 15000,
  /** 比賽結束後等待所有人回報最終分數的時間（毫秒） */
  finalGraceMs: 3500,
  /** 單次加分的上限（超過視為不合理，其他玩家會忽略；用於擋掉明顯亂改的分數） */
  maxSingleGain: 120,

  /** 暱稱長度上限 */
  maxNameLength: 8,
};
