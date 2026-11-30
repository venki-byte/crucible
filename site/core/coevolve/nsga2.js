// nsga2.js — NSGA-II building blocks (Deb et al., 2002): fast non-dominated sort, crowding distance, crowded
// comparison, environmental selection and binary tournament. All objectives are MAXIMISED. Pure and deterministic
// (ties are broken by input order; the tournament takes an injected RNG).

/** a dominates b: no worse on every objective and strictly better on at least one. */
export function dominates(a, b) {
  let better = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return false;
    if (a[i] > b[i]) better = true;
  }
  return better;
}

/**
 * Fast non-dominated sort.
 * @param {number[][]} objs objective vectors
 * @returns {number[][]} fronts as lists of indices; fronts[0] is the Pareto front
 */
export function nonDominatedSort(objs) {
  const n = objs.length;
  const S = Array.from({ length: n }, () => []);
  const count = new Array(n).fill(0);
  const fronts = [[]];
  for (let p = 0; p < n; p++) {
    for (let q = 0; q < n; q++) {
      if (p === q) continue;
      if (dominates(objs[p], objs[q])) S[p].push(q);
      else if (dominates(objs[q], objs[p])) count[p] += 1;
    }
    if (count[p] === 0) fronts[0].push(p);
  }
  let i = 0;
  while (fronts[i].length) {
    const next = [];
    for (const p of fronts[i]) for (const q of S[p]) { count[q] -= 1; if (count[q] === 0) next.push(q); }
    next.sort((a, b) => a - b);
    i += 1;
    fronts.push(next);
  }
  fronts.pop();
  return fronts;
}

/**
 * Crowding distance of the members of one front.
 * @param {number[][]} objs all objective vectors
 * @param {number[]} front indices into objs
 * @returns {Map<number, number>} index → distance (boundary points get Infinity)
 */
export function crowdingDistance(objs, front) {
  const d = new Map(front.map((i) => [i, 0]));
  if (front.length <= 2) { for (const i of front) d.set(i, Infinity); return d; }
  const m = objs[front[0]].length;
  for (let k = 0; k < m; k++) {
    const sorted = [...front].sort((a, b) => objs[a][k] - objs[b][k] || a - b);
    const lo = objs[sorted[0]][k]; const hi = objs[sorted[sorted.length - 1]][k];
    d.set(sorted[0], Infinity); d.set(sorted[sorted.length - 1], Infinity);
    if (hi === lo) continue;
    for (let j = 1; j < sorted.length - 1; j++) {
      const cur = d.get(sorted[j]);
      if (cur !== Infinity) d.set(sorted[j], cur + (objs[sorted[j + 1]][k] - objs[sorted[j - 1]][k]) / (hi - lo));
    }
  }
  return d;
}

/** Rank (front number) and crowding distance for every individual. */
export function rankAndCrowd(objs) {
  const fronts = nonDominatedSort(objs);
  const rank = new Array(objs.length); const crowd = new Array(objs.length);
  fronts.forEach((f, r) => { const cd = crowdingDistance(objs, f); for (const i of f) { rank[i] = r; crowd[i] = cd.get(i); } });
  return { fronts, rank, crowd };
}

/** Crowded comparison: lower rank wins; same rank → larger crowding distance wins; then lower index. */
export function crowdedLess(i, j, rank, crowd) {
  if (rank[i] !== rank[j]) return rank[i] < rank[j];
  if (crowd[i] !== crowd[j]) return crowd[i] > crowd[j];
  return i < j;
}

/**
 * NSGA-II environmental selection: keep `size` individuals from the combined parent+child population.
 * @returns {number[]} selected indices, in front order
 */
export function selectNSGA2(objs, size) {
  const { fronts } = rankAndCrowd(objs);
  const out = [];
  for (const f of fronts) {
    if (out.length + f.length <= size) { out.push(...f); continue; }
    const cd = crowdingDistance(objs, f);
    const rest = [...f].sort((a, b) => (cd.get(b) - cd.get(a)) || a - b);
    out.push(...rest.slice(0, size - out.length));
    break;
  }
  return out;
}

/** Binary tournament on crowded comparison. */
export function tournament(objs, rand, { rank, crowd } = rankAndCrowd(objs)) {
  const a = Math.floor(rand() * objs.length); const b = Math.floor(rand() * objs.length);
  return crowdedLess(a, b, rank, crowd) ? a : b;
}
