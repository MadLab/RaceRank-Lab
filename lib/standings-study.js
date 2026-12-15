const named = value => typeof value === "string" && value.trim().length > 0;
const ratio = (n, d) => d ? n / d : null;

// Displayed positions govern movement and top membership. Pair reversals
// always use the underlying score order, with equal scores tied.
function index(boards, limit) {
  if (!Array.isArray(boards)) throw Error("Expected an array of standings.");
  const pools = new Map();
  const counts = {pools: boards.length, entries: 0, active: 0, archived: 0};
  let top = 0;
  for (const board of boards) {
    if (!named(board?.pool) || pools.has(board.pool) || !Array.isArray(board.entries)) {
      throw Error("Each standings pool needs a unique name and an entries array.");
    }
    const rows = new Map(), active = [];
    for (const row of board.entries) {
      if (!named(row?.pilot) || rows.has(row.pilot)) throw Error("Expected distinct pilot IDs within each pool.");
      if (!Number.isFinite(row.score) || !Number.isFinite(row.rating)) throw Error("Expected finite scores and ratings.");
      if (typeof row.active !== "boolean" || (row.active
        ? !Number.isSafeInteger(row.position) || row.position < 1
        : row.position !== null)) throw Error("Invalid position for activity status.");
      rows.set(row.pilot, row);
      if (row.active) active.push(row);
    }
    const {ties = "shared"} = board;
    if (!["shared", "consecutive"].includes(ties)) throw Error("Unknown standings tie policy.");
    active.sort((a, b) => b.score - a.score || (a.pilot < b.pilot ? -1 : 1));
    const ranks = new Map();
    let rank;
    for (const [i, row] of active.entries()) {
      if (!i || row.score !== active[i - 1].score) rank = i + 1;
      ranks.set(row.pilot, rank);
      const expected = ties === "shared" ? rank : i + 1;
      if (row.position !== expected) throw Error("Active positions must match score order and ties.");
      if (row.position <= limit) top++;
    }
    pools.set(board.pool, {rows, active, ranks});
    counts.entries += rows.size;
    counts.active += active.length;
    counts.archived += rows.size - active.length;
  }
  return {pools, counts, top};
}

function movement() {
  return {count: 0, improved: 0, declined: 0, unchanged: 0, meanAbsolute: null, maxAbsolute: null};
}

function record(summary, delta) {
  if (!Number.isFinite(delta)) throw Error("Movement exceeds the numeric range.");
  const amount = Math.abs(delta);
  summary.count++;
  if (delta > 0) summary.improved++;
  else if (delta < 0) summary.declined++;
  else summary.unchanged++;
  const mean = summary.meanAbsolute ?? 0;
  summary.meanAbsolute = mean + (amount - mean) / summary.count;
  summary.maxAbsolute = Math.max(summary.maxAbsolute ?? 0, amount);
}

// Scan in prior rank order. A Fenwick tree counts later positions already
// encountered. Insert a whole tie group only after all its comparisons.
function countPairs(prior, next, pairs) {
  const tree = new Uint32Array(next.active.length + 1);
  function through(position) {
    let n = 0;
    for (let i = position; i > 0; i -= i & -i) n += tree[i];
    return n;
  }
  let seen = 0;
  for (let start = 0; start < prior.length;) {
    let end = start;
    while (end < prior.length && prior[end].score === prior[start].score) {
      const rank = next.ranks.get(prior[end++].pilot);
      if (rank === undefined) continue;
      const reversed = seen - through(rank);
      pairs.inversions += reversed;
      pairs.comparable += reversed + through(rank - 1);
    }
    while (start < end) {
      const rank = next.ranks.get(prior[start++].pilot);
      if (rank === undefined) continue;
      seen++;
      for (let i = rank; i < tree.length; i += i & -i) tree[i]++;
    }
  }
  if (!Number.isSafeInteger(pairs.comparable)) throw Error("Pair count exceeds the safe integer range.");
}

/** Compare two snapshots by (pool, pilot). Return aggregates, never individual rows. */
export function compareStandings(before, after, {top = 10} = {}) {
  if (!Number.isSafeInteger(top) || top < 1) throw Error("Expected a positive integer top cutoff.");
  const a = index(before, top), b = index(after, top);
  const score = movement(), rating = movement(), rank = movement();
  const pairs = {comparable: 0, inversions: 0};
  let archived = 0, reactivated = 0, overlap = 0;
  // A fixed iteration order makes floating-point summaries repeatable.
  for (const pool of [...a.pools.keys()].sort()) {
    const next = b.pools.get(pool);
    if (!next) continue;
    const prior = a.pools.get(pool);
    for (const id of [...prior.rows.keys()].sort()) {
      const old = prior.rows.get(id), current = next.rows.get(id);
      if (!current) continue;
      record(score, current.score - old.score);
      record(rating, current.rating - old.rating);
      if (old.active && !current.active) archived++;
      if (!old.active && current.active) reactivated++;
      if (old.active && current.active) {
        record(rank, old.position - current.position);
        if (old.position <= top && current.position <= top) overlap++;
      }
    }
    countPairs(prior.active, next, pairs);
  }
  const shared = score.count;
  return {
    before: a.counts, after: b.counts, shared,
    added: b.counts.entries - shared, dropped: a.counts.entries - shared,
    archived, reactivated, score, rating, rank,
    top: {limit: top, before: a.top, after: b.top, overlap,
      retention: ratio(overlap, a.top), jaccard: ratio(overlap, a.top + b.top - overlap)},
    pairs: {...pairs, rate: ratio(pairs.inversions, pairs.comparable)},
  };
}
