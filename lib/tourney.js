// Americano and Mexicano padel tournaments: schedules, results and standings.
//
// Both formats are individual: you change partner every round and every point your team wins in a match is added
// to your own total. A match is a fixed number of points (16, 21, 24 or 32): it ends when that many have been played,
// so 13–11 or 12–12 are final scores. The ranking is by total points, then matches won, then point difference.
//
//   Americano — the whole schedule is fixed at the start: you play with every other player as a partner once
//               (as far as the number of rounds allows) and meet everyone as an opponent as evenly as possible.
//   Mexicano  — round 1 is drawn at random; each next round is made from the live standings: players ranked
//               1–4 share a court, 5–8 the next, and so on, with 1st + 4th against 2nd + 3rd.
// When the number of players is not a multiple of four, some sit a round out (fairly rotated); a player who sits out
// is credited with the average points of that round, rounded, so byes do not decide the table.

const FORMATS = ['americano', 'mexicano'];
// match lengths: always an odd number of points, so a match always has a winner (no draws)
const POINTS = [11, 15, 21, 25, 31];
const MIN_PLAYERS = 4, MAX_PLAYERS = 32;

const rnd = (n) => Math.floor(Math.random() * n);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const pairKey = (a, b) => (a < b ? a + ':' + b : b + ':' + a);

// ---- Americano ----
// Partners come from the circle method (each player partners each other exactly once over n−1 rounds, n even);
// in each round the pairs are matched against each other to spread opponents evenly, and when the pairs do not
// divide into matches, the pair whose players have rested least sits out.
function americanoOnce(n, rounds) {
  const N = n % 2 ? n + 1 : n;                 // a ghost player makes the count even; their partner rests
  const ghost = n % 2 ? n : -1;
  const ids = [...Array(N).keys()];
  const perm = shuffle([...ids]);              // random seating so the draw is not the join order
  const opp = new Map(), rests = new Array(n).fill(0);
  const out = [];
  const full = N - 1;
  for (let r = 0; r < rounds; r++) {
    const rr = r % full;
    // circle method: position 0 fixed, the others rotate
    const ring = [ids[0], ...ids.slice(1).map((_, i) => ids[1 + ((i + rr) % (N - 1))])];
    let pairs = [];
    for (let i = 0; i < N / 2; i++) pairs.push([perm[ring[i]], perm[ring[N - 1 - i]]]);
    const bye = [];
    pairs = pairs.filter((p) => { if (p.includes(ghost)) { for (const x of p) if (x !== ghost) bye.push(x); return false; } return true; });
    if (pairs.length % 2) {
      // one pair rests: the one that has rested least, ties broken at random
      let best = -1, bestV = Infinity;
      shuffle(pairs).forEach((p, i) => { const v = Math.max(rests[p[0]], rests[p[1]]) * 100 + rests[p[0]] + rests[p[1]]; if (v < bestV) { bestV = v; best = i; } });
      bye.push(...pairs[best]); pairs.splice(best, 1);
    }
    for (const x of bye) rests[x]++;
    // pair the pairs up: try random matchings, keep the one with the fewest repeated opponents
    let bestM = null, bestC = Infinity;
    for (let t = 0; t < 120 && bestC > 0; t++) {
      const order = t ? shuffle([...pairs]) : pairs;
      let c = 0; const ms = [];
      for (let i = 0; i < order.length; i += 2) {
        const a = order[i], b = order[i + 1];
        for (const x of a) for (const y of b) { const k = opp.get(pairKey(x, y)) || 0; c += k * k; }
        ms.push({ a, b });
      }
      if (c < bestC) { bestC = c; bestM = ms; }
    }
    for (const m of bestM) for (const x of m.a) for (const y of m.b) opp.set(pairKey(x, y), (opp.get(pairKey(x, y)) || 0) + 1);
    out.push({ m: bestM.map((m) => ({ a: m.a, b: m.b, sa: null, sb: null })), bye: bye.sort((a, b) => a - b) });
  }
  return out;
}
// The best of many random draws: opponents met as evenly as possible, rests spread as evenly as possible
function americanoSchedule(n, rounds) {
  let best = null, bestC = Infinity;
  const tries = n > 20 ? 25 : 80;
  for (let k = 0; k < tries; k++) {
    const R = americanoOnce(n, rounds);
    const opp = new Map(), rests = new Array(n).fill(0);
    for (const r of R) { for (const m of r.m) for (const x of m.a) for (const y of m.b) opp.set(pairKey(x, y), (opp.get(pairKey(x, y)) || 0) + 1); for (const x of r.bye) rests[x]++; }
    let c = 0; for (const v of opp.values()) c += v * v;
    c += (Math.max(...rests) - Math.min(...rests)) * 40;
    if (c < bestC) { bestC = c; best = R; }
  }
  return best;
}
const americanoRounds = (n) => (n % 2 ? n : n - 1);

// ---- Mexicano ----
function mexicanoRound(t) {
  const n = t.players.length;
  const table = standings(t);
  const rests = new Array(n).fill(0);
  for (const R of t.R) for (const x of R.bye) rests[x]++;
  let order = t.R.length ? table.map((s) => s.i) : shuffle([...Array(n).keys()]);
  const sit = n % 4;
  const bye = [];
  if (sit) {
    // those who have rested least sit out; among them, from the bottom of the table up
    const cand = [...order].reverse().sort((a, b) => rests[a] - rests[b]);
    bye.push(...cand.slice(0, sit));
    order = order.filter((x) => !bye.includes(x));
  }
  const m = [];
  for (let i = 0; i + 3 < order.length; i += 4) {
    const [p1, p2, p3, p4] = order.slice(i, i + 4);
    m.push({ a: [p1, p4], b: [p2, p3], sa: null, sb: null });
  }
  return { m, bye: bye.sort((a, b) => a - b) };
}

// ---- standings ----
function standings(t) {
  const n = t.players.length;
  const s = t.players.map((p, i) => ({ i, id: p.id, n: p.n, bot: !!p.bot, pts: 0, w: 0, d: 0, l: 0, diff: 0, mp: 0, bye: 0 }));
  for (const R of t.R) {
    const done = R.m.filter((m) => m.sa != null);
    for (const m of done) {
      for (const [side, other, mine, theirs] of [[m.a, m.b, m.sa, m.sb], [m.b, m.a, m.sb, m.sa]]) {
        for (const x of side) {
          const r = s[x]; r.pts += mine; r.diff += mine - theirs; r.mp++;
          if (mine > theirs) r.w++; else if (mine < theirs) r.l++; else r.d++;
        }
        void other;
      }
    }
    // a bye earns the round's average (only once the round is complete, so it never runs ahead of the others)
    if (R.bye.length && done.length && done.length === R.m.length) {
      const avg = Math.round(done.reduce((a, m) => a + m.sa + m.sb, 0) / (done.length * 2));
      for (const x of R.bye) { s[x].pts += avg; s[x].bye++; }
    }
  }
  void n;
  return s.sort((a, b) => b.pts - a.pts || b.w - a.w || b.diff - a.diff || a.n.localeCompare(b.n, 'ru'));
}

// A plausible score for a match nobody plays (bots only, or the owner fills in an abandoned match)
function simScore(pts) {
  const a = Math.round(pts / 2 + (Math.random() - 0.5) * pts * 0.55);
  let sa = Math.max(0, Math.min(pts, a));
  if (sa * 2 === pts) sa += Math.random() < 0.5 ? 1 : -1;   // (an old even-length match) never a draw
  return [sa, pts - sa];
}

const roundDone = (R) => R.m.every((m) => m.sa != null);

module.exports = { FORMATS, POINTS, MIN_PLAYERS, MAX_PLAYERS, americanoSchedule, americanoRounds, mexicanoRound, standings, simScore, roundDone };
