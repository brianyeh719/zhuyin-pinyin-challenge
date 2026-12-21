import { ONLINE_CONFIG } from '../data/onlineConfig.js';

/**
 * 比賽計分的純函式（不碰 DOM、網路、3D），方便測試與調整平衡。
 */

/** 一題答對的得分：基本分 × 場景倍率 × 連對加成 */
export function computeGain(zoneId, comboBefore, cfg = ONLINE_CONFIG) {
  const weight = cfg.zoneWeights[zoneId] ?? 1;
  const bonus = 1 + cfg.comboStep * Math.min(Math.max(0, comboBefore), cfg.comboCap);
  return Math.round(cfg.baseScore * weight * bonus);
}

/**
 * 排名：分數高者在前；同分者名次並列（1,1,3…），同分時依答對題數、再依名稱穩定排序。
 * @param {{id: string, name: string, score: number, correct?: number}[]} players
 * @returns {{id, name, score, correct, rank}[]}
 */
export function rankPlayers(players) {
  const sorted = players
    .map((p) => ({ ...p, score: p.score | 0, correct: p.correct | 0 }))
    .sort((a, b) => b.score - a.score || b.correct - a.correct || String(a.id).localeCompare(String(b.id)));
  let lastScore = null;
  let lastRank = 0;
  return sorted.map((p, i) => {
    const rank = p.score === lastScore ? lastRank : i + 1;
    lastScore = p.score;
    lastRank = rank;
    return { ...p, rank };
  });
}

/** 名次對應的獎勵：依名次拿獎勵表；得分 0 沒有獎勵；其餘至少拿參與獎 */
export function rewardForRank(rank, score, cfg = ONLINE_CONFIG) {
  if (!(score > 0)) return 0;
  const byRank = cfg.rewards[rank - 1] ?? 0;
  return Math.max(byRank, cfg.participationReward);
}

/** 排名加上獎勵；參賽人數不足 minPlayers 時不發獎勵（避免自己開房間刷積分） */
export function buildResults(players, cfg = ONLINE_CONFIG) {
  const ranked = rankPlayers(players);
  const eligible = ranked.length >= cfg.minPlayersToStart;
  return ranked.map((p) => ({ ...p, reward: eligible ? rewardForRank(p.rank, p.score, cfg) : 0 }));
}

/** 秒數 → m:ss */
export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
