// 一个索引只属于一个 Worker 和一份模型。按正文复用，换账号时连同查询向量一起丢弃。
// 上限略高于足迹的 2,500 条，避免满额时新增一条就把下一批还要用的向量逐个挤掉。
const LIMIT = 3072;

export function createTrailIndex(encoder, dot) {
  const vectors = new Map();
  let owner, request, q;
  return async function score({ viewer, id, query, posts }) {
    if (owner !== viewer) {
      owner = viewer;
      vectors.clear();
      request = q = undefined;
    }
    if (request !== id) {
      q = await encoder.encode(query, true);
      request = id;
    }
    const ranks = [];
    for (const post of posts) {
      const v = vectors.get(post.text) || await encoder.encode(post.text);
      vectors.delete(post.text);
      vectors.set(post.text, v);
      if (vectors.size > LIMIT) vectors.delete(vectors.keys().next().value);
      ranks.push({ id: post.id, score: dot(q, v) });
    }
    return ranks;
  };
}
