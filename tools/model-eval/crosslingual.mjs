import assert from 'node:assert/strict';
import { commentPool } from './legacy-comments.mjs';

// 每组依次为问题、唯一正例、两条同领域近邻、引流帖，可选无答案问题。每行按中、英排列。
export function bilingualSets(topics) {
  function direction(from, to) {
    const queries = [], posts = [];
    for (const [i, topic] of topics.entries()) {
      assert.ok(topic.length === 5 || topic.length === 6);
      for (const pair of topic) assert.ok(pair.length === 2 && pair.every(t => t.trim()));
      queries.push({ text: topic[0][from], target: i * 4 });
      if (topic[5]) queries.push({ text: topic[5][from], target: null });
      for (let j = 0; j < 4; j++) posts.push({ id: i * 4 + j, text: topic[j + 1][to], promo: j === 3 });
    }
    assert.equal(new Set(posts.map(p => p.text)).size, posts.length);
    // 固定排列，避免并列时总优先选中正例。
    posts.sort((a, b) => (a.id * 17 + 7) % posts.length - (b.id * 17 + 7) % posts.length);
    return { queries, posts };
  }
  // 现有 Worker 用 legacy 做相似度对照。此实验不使用该指标。
  return { legacy: { queries: [], posts: [] }, zhToEn: direction(0, 1), enToZh: direction(1, 0) };
}

export function evaluateBilingual(sets, scores) {
  const result = {};
  for (const key of ['zhToEn', 'enToZh']) {
    const { posts, queries } = sets[key];
    const ids = new Map(posts.map(p => [p.id, p]));
    result[key] = { candidates: posts.length, promos: posts.filter(p => p.promo).length };
    for (const [model, report] of Object.entries(scores)) {
      const { ranks } = report.results[key];
      assert.equal(ranks.length, queries.length);
      const stats = { positives: 0, hit1: 0, hit3: 0, hit5: 0, promo1: 0, promo5: 0,
        correctTopScores: [], misses: [], absent: [] };
      for (const [i, { target, text }] of queries.entries()) {
        const list = ranks[i];
        assert.equal(list.length, ids.size);
        assert.equal(new Set(list.map(p => p.id)).size, ids.size);
        assert.ok(list.every(p => ids.has(p.id) && Number.isFinite(p.score)));
        const first = ids.get(list[0].id);
        const top = { query: text, top: first.text, promo: first.promo, score: list[0].score };
        if (target === null) { stats.absent.push(top); continue; }
        const rank = list.findIndex(p => p.id === target) + 1;
        assert.ok(rank > 0);
        stats.positives++;
        for (const k of [1, 3, 5]) stats['hit' + k] += +(rank <= k);
        stats.promo1 += +first.promo;
        stats.promo5 += list.slice(0, 5).filter(p => ids.get(p.id).promo).length;
        if (rank === 1) stats.correctTopScores.push(top.score);
        else stats.misses.push({ ...top, rank, expected: ids.get(target).text });
      }
      result[key][model] = stats;
    }
  }
  // 用产品中的过滤规则回放相同排序，不把在本集上调整过的规则当作独立验证。
  const { posts, queries } = sets.zhToEn;
  const viewerId = '42', now = 1e12;
  const pool = commentPool(posts.map((p) => ({ ...p, id: String(p.id), viewerId, postedAt: now })),
    { viewerId, text: '' }, viewerId, {}, 'en', now);
  const keep = new Set(pool.map((p) => Number(p.id)));
  const promo = new Set(pool.filter((p) => p.promo).map((p) => Number(p.id)));
  const replay = { candidates: keep.size, promos: promo.size };
  for (const [model, report] of Object.entries(scores)) {
    const stats = { hit1: 0, hit3: 0, promo1: 0, promo3: 0 };
    for (const [i, query] of queries.entries()) {
      if (query.target === null) continue;
      const top = report.results.zhToEn.ranks[i].filter((p) => keep.has(p.id)).slice(0, 3);
      stats.hit1 += +(top[0]?.id === query.target);
      stats.hit3 += +top.some((p) => p.id === query.target);
      stats.promo1 += +promo.has(top[0]?.id);
      stats.promo3 += top.filter((p) => promo.has(p.id)).length;
    }
    replay[model] = stats;
  }
  result.zhToEnTunedReplay = replay;
  return result;
}
