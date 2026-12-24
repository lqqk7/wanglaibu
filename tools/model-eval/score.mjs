import { discover } from '../../src/lib/discovery.js';
import assert from 'node:assert/strict';

const grams = (text) => {
  const s = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return new Set(Array.from(s.slice(1), (_, i) => s.slice(i, i + 2)));
};
function lexical(posts, text) {
  const q = grams(text);
  return posts.map(({ id, text }) => {
    const p = grams(text);
    const n = [...p].filter((x) => q.has(x)).length;
    return { id, score: n / (q.size + p.size - n) };
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).map((p) => p.id);
}
function measure({ posts, queries }, ranks) {
  const labels = new Map(posts.map((p) => [p.id, p.label]));
  const counts = { hit1: 0, hit3: 0, hit5: 0, relevant3: 0, relevant5: 0, social5: 0, slots5: 0, falseHits: 0 };
  assert.equal(ranks.length, queries.length);
  for (const [i, { relevant }] of queries.entries()) {
    const ids = ranks[i].slice(0, 5);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok([...ids, ...relevant].every((id) => labels.has(id)));
    if (!relevant.length) { counts.falseHits += +(ids.length > 0); continue; }
    for (const k of [1, 3, 5]) {
      const n = ids.slice(0, k).filter((id) => relevant.includes(id)).length;
      counts['hit' + k] += +(n > 0);
      if (k !== 1) counts['relevant' + k] += n;
    }
    counts.slots5 += ids.length;
    counts.social5 += ids.filter((id) => labels.get(id) === 'social').length;
  }
  if (!posts[0].label) delete counts.social5;
  return counts;
}

export function evaluate(sets, reports) {
  const result = {};
  for (const [key, set] of Object.entries(sets)) {
    const { posts, queries } = set;
    const ids = new Set(posts.map((p) => p.id));
    assert.equal(ids.size, posts.length);
    for (const { relevant } of queries) {
      assert.equal(new Set(relevant).size, relevant.length);
      assert.ok(relevant.every((id) => ids.has(id)));
    }
    const input = posts.map(({ text, id }) => ({ id, uid: id, text, postedAt: 1 }));
    const rules = (topic) => discover(input, { now: 1, topic, limit: 10 });
    const { items, hidden } = rules('');
    const excluded = new Set(hidden.map((p) => p.post.id));
    const top = items.map((p) => p.post.id);
    const ranks = {
      topic: queries.map(({ text }) => rules(text).items.map((p) => p.post.id)),
      lexical: queries.map(({ text }) => lexical(posts, text)),
    };
    const feed = {};
    const profile = (ids) => Object.fromEntries(['useful', 'social', 'other'].map((label) =>
      [label, posts.filter((p) => ids.includes(p.id) && p.label === label).length]));
    if (key !== 'legacy') {
      feed.rules = { top, counts: profile(top), hidden: profile([...excluded]) };
      const longest = input.toSorted((a, b) => b.text.length - a.text.length).slice(0, 10).map((p) => p.id);
      feed.longest = { top: longest, counts: profile(longest) };
    }
    for (const [name, report] of Object.entries(reports)) {
      const ordered = report.results[key].ranks.map((row) => row.map((p) => p.id));
      assert.ok(ordered.every((row) => row.length === posts.length && new Set(row).size === posts.length && row.every((id) => ids.has(id))));
      ranks[name] = ordered;
      ranks[name + 'Filtered'] = ordered.map((ids) => ids.filter((id) => !excluded.has(id)));
      if (key === 'legacy') continue;
      // 只用旧题的目标帖和规则收起的互动帖作为对照，不读取新题标签作决策。
      const examples = sets.legacy.posts.map((p) => p.id);
      const positive = sets.legacy.queries.flatMap((q) => q.relevant);
      const blocked = new Set(excluded);
      const margins = report.results[key].similarity.map((scores, i) => {
        const best = (ids) => Math.max(...ids.map((id) => scores[examples.indexOf(id)]));
        const margin = best(positive) - best(result.legacy.hidden);
        if (margin < 0) blocked.add(posts[i].id);
        return { id: posts[i].id, margin };
      });
      const ranked = margins.filter((p) => !excluded.has(p.id)).sort((a, b) => b.margin - a.margin).slice(0, 10).map((p) => p.id);
      feed[name + 'Ranked'] = { top: ranked, counts: profile(ranked) };
      const filtered = discover(input.filter((p) => !blocked.has(p.id)), { now: 1 }).items.map((r) => r.post.id);
      feed[name] = { top: filtered, counts: profile(filtered), hidden: profile([...blocked]), excluded: [...blocked] };
      ranks[name + 'Examples'] = ordered.map((ids) => ids.filter((id) => !blocked.has(id)));
      // 探索性对照，不能用同一组题为阈值背书。
      if (name === 'bge') ranks.bgeFloor = report.results[key].ranks.map((row) =>
        row.filter((p) => !excluded.has(p.id) && p.score >= 0.50).map((p) => p.id));
    }
    result[key] = {
      feed, hidden: [...excluded], top, queries: queries.filter((q) => q.relevant.length).length,
      negatives: queries.filter((q) => !q.relevant.length).length,
      metrics: Object.fromEntries(Object.entries(ranks).map(([name, rows]) => [name, measure(set, rows)])),
    };
  }
  return result;
}
