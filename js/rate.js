// Rates a freely written character against its model (the stroke centre lines in
// data/characters.json). Pure maths, no page code: see src/rating_lab.html for
// tuning it on simulated handwriting and on ratings you flagged.
//
// rate(strokes, char) -> {
//   stars: 1–5, parts: { strokes, shape, balance } each 0–1,
//   tips: [{ text, model?: [stroke…], yours?: [stroke…] }], most important first,
//   fit: { s, tx, ty } (your drawing -> model space), wrong: true if it looks like another character,
//   version }
// strokes: what you drew, [[x, y], …] per stroke, in box units (0–1, y down).
//
// How it works
// 1. Match your strokes to the model's, whatever their order, size and position
//    (cheapest pairing). One of yours may cover two of the model's (joined), or two
//    of yours one of the model's (lifted in the middle).
// 2. Scale and shift your drawing as a whole to fit the model best, so writing
//    small or off-centre doesn't count against the shape.
// 3. Score strokes (missing, extra, joined, backwards, order), shape (length, angle,
//    curve of each stroke) and balance (where each stroke and part sits).
export const VERSION = 1;

const N = 24; // points per stroke when comparing

export const TUNE = {
  unmatched: 0.15, // cost of leaving one stroke unpaired (pairs costing more than twice this are refused)
  split: 0.03, // a join or a lift must improve the match by this much
  wrong: 0.105, // average distance beyond which it's a different character
  length: [0.16, 0.75], // |ln(length ratio)|: no penalty below, full penalty above
  angle: [7, 38], // degrees
  curve: [0.05, 0.22], // shape difference / stroke length
  offset: [0.022, 0.12], // how far a stroke sits from its place
  aspect: [0.1, 0.5], // |ln(width ratio / height ratio)|
  stars: [0.28, 0.5, 0.7, 0.86], // quality needed for 2, 3, 4, 5 stars
};

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const penalty = (x, [a, b]) => clamp((x - a) / (b - a));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const centre = (pts) => [mean(pts.map((p) => p[0])), mean(pts.map((p) => p[1]))];
const pathLength = (pts) => pts.reduce((a, p, i) => (i ? a + dist(p, pts[i - 1]) : 0), 0);

// n points, evenly spaced along the stroke.
export function resample(pts, n = N) {
  const total = pathLength(pts);
  if (!total) return Array.from({ length: n }, () => [...pts[0]]);
  const out = [[...pts[0]]];
  let seg = 1;
  let walked = 0;
  for (let k = 1; k < n - 1; k++) {
    const want = (total * k) / (n - 1);
    while (seg < pts.length - 1 && walked + dist(pts[seg - 1], pts[seg]) < want) { walked += dist(pts[seg - 1], pts[seg]); seg++; }
    const d = dist(pts[seg - 1], pts[seg]) || 1;
    const f = clamp((want - walked) / d);
    out.push([pts[seg - 1][0] + (pts[seg][0] - pts[seg - 1][0]) * f, pts[seg - 1][1] + (pts[seg][1] - pts[seg - 1][1]) * f]);
  }
  out.push([...pts.at(-1)]);
  return out;
}

// Model space: the 1024 grid of the stroke data, as 0–1 with y pointing down.
export const modelStrokes = (char) => char.medians.map((m) => m.map(([x, y]) => [x / 1024, (900 - y) / 1024]));

const apply = (f, p) => [p[0] * f.s + f.tx, p[1] * f.s + f.ty];

// Best uniform scale + shift taking points a to points b (least squares).
function fitPoints(a, b) {
  const ca = centre(a);
  const cb = centre(b);
  let up = 0;
  let down = 0;
  for (let i = 0; i < a.length; i++) {
    const ax = a[i][0] - ca[0], ay = a[i][1] - ca[1];
    up += ax * (b[i][0] - cb[0]) + ay * (b[i][1] - cb[1]);
    down += ax * ax + ay * ay;
  }
  const s = clamp(down ? up / down : 1, 0.3, 8);
  return { s, tx: cb[0] - ca[0] * s, ty: cb[1] - ca[1] * s };
}

function boxFit(a, b) {
  const box = (pts) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { size: Math.max(x1 - x0, y1 - y0, 0.02), c: [(x0 + x1) / 2, (y0 + y1) / 2] };
  };
  const A = box(a), B = box(b);
  const s = clamp(B.size / A.size, 0.3, 8);
  return { s, tx: B.c[0] - A.c[0] * s, ty: B.c[1] - A.c[1] * s };
}

// Cheapest one-to-one pairing (Hungarian algorithm) for a square cost matrix.
function assign(cost) {
  const n = cost.length;
  const u = new Float64Array(n + 1), v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1), way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(Infinity);
    const used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Array(n);
  for (let j = 1; j <= n; j++) out[p[j] - 1] = j - 1;
  return out;
}

// How far apart two resampled strokes are, after fitting; tries both directions.
function strokeCost(a, b, f) {
  let fwd = 0;
  let rev = 0;
  for (let i = 0; i < N; i++) {
    const x = a[i][0] * f.s + f.tx, y = a[i][1] * f.s + f.ty;
    const p = b[i], q = b[N - 1 - i];
    fwd += Math.sqrt((x - p[0]) ** 2 + (y - p[1]) ** 2);
    rev += Math.sqrt((x - q[0]) ** 2 + (y - q[1]) ** 2);
  }
  fwd /= N;
  rev = rev / N + 0.02; // forwards unless backwards is clearly closer
  return rev < fwd ? { c: rev, reversed: true } : { c: fwd, reversed: false };
}

const costsOf = (a, M, f) => M.map((b) => strokeCost(a, b, f));

// rows[i][j] = cost of pairing your stroke i with the model's stroke j.
function pairRows(rows, m) {
  const n = rows.length, k = Math.max(n, m), refuse = 2 * TUNE.unmatched;
  const cost = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) =>
    (i < n && j < m ? Math.min(rows[i][j].c, refuse) : TUNE.unmatched)));
  const to = assign(cost);
  const pairs = [];
  let total = 0;
  for (let i = 0; i < k; i++) {
    total += cost[i][to[i]];
    if (i < n && to[i] < m && rows[i][to[i]].c < refuse) pairs.push({ u: i, m: to[i], ...rows[i][to[i]] });
  }
  return { pairs, total };
}

const pairUp = (U, M, f) => pairRows(U.map((a) => costsOf(a, M, f)), M.length);

const pointsOf = (pairs, U, M) => [
  pairs.flatMap((p) => (p.reversed ? [...U[p.u]].reverse() : U[p.u])),
  pairs.flatMap((p) => M[p.m]),
];

function bestMatch(U, M, starts) {
  const tries = starts ?? [boxFit(U.flat(), M.flat()), { s: 1, tx: 0, ty: 0 },
    ...(U.length === M.length ? [fitPoints(U.flat(), M.flat())] : [])];
  let best = null;
  for (let f of tries) {
    for (let round = 0; round < 4; round++) {
      const r = { ...pairUp(U, M, f), fit: f };
      if (!best || r.total < best.total - 1e-9) best = r;
      else if (round) break;
      if (!r.pairs.length) break;
      f = fitPoints(...pointsOf(r.pairs, U, M));
    }
  }
  return best;
}

// Joined strokes: cut one of yours in two. Lifted: glue two of yours together.
// Candidates are compared with the fit found so far; only the winner is re-fitted.
function joinsAndLifts(raw, M) {
  let parts = raw.map((pts, i) => ({ pts, from: [i] }));
  const match = (ps) => bestMatch(ps.map((p) => resample(p.pts)), M);
  let best = match(parts);
  for (let step = 0; step < 4 && parts.length !== M.length; step++) {
    const rows = parts.map((p) => costsOf(resample(p.pts), M, best.fit));
    const now = pairRows(rows, M.length).total;
    const longEnough = (p, j, from, to = Infinity) => {
      const ratio = (pathLength(p.pts) * best.fit.s) / pathLength(M[j]);
      return ratio > from && ratio < to;
    };
    // Really a join: two strokes that follow each other, both written forwards, and
    // neither a mere stub (or a missing stroke would pass for a joined one).
    const isJoin = ([a, b], [p, q]) => a && b && b.m === a.m + 1 && !a.reversed && !b.reversed && longEnough(p, a.m, 0.5) && longEnough(q, b.m, 0.5);
    // Really a lift: carries on where it stopped, and adds up to about the right length.
    const isLift = ([a], [p]) => a && !a.reversed && longEnough(p, a.m, 0.6, 1.35) && p.gap * best.fit.s < 0.1;
    let found = null;
    const consider = (i, gone, fresh) => {
      const r = pairRows([...rows.slice(0, i), ...fresh.map((p) => p.row), ...rows.slice(i + gone)], M.length);
      if (r.total >= now - TUNE.split || (found && r.total >= found.total)) return;
      const its = fresh.map((_, k) => r.pairs.find((p) => p.u === i + k));
      if ((gone === 1 ? isJoin : isLift)(its, fresh)) found = { total: r.total, i, gone, fresh };
    };
    const piece = (pts, from, how) => ({ pts, from, [how]: true, row: costsOf(resample(pts), M, best.fit) });
    parts.forEach((p, i) => {
      if (parts.length < M.length) {
        const pts = resample(p.pts, 21);
        const tails = new Map();
        for (let a = 4; a <= 16; a += 2) {
          const head = piece(pts.slice(0, a + 1), p.from, "cut");
          for (let b = a; b <= Math.min(a + 8, 16); b += 4) {
            if (!tails.has(b)) tails.set(b, piece(pts.slice(b), p.from, "cut"));
            consider(i, 1, [head, tails.get(b)]);
          }
        }
      } else if (i + 1 < parts.length) {
        const q = parts[i + 1];
        consider(i, 2, [{ ...piece([...p.pts, ...q.pts], [...p.from, ...q.from], "glued"), gap: dist(p.pts.at(-1), q.pts[0]) }]);
      }
    });
    if (!found) break;
    const next = [...parts.slice(0, found.i), ...found.fresh, ...parts.slice(found.i + found.gone)];
    const r = match(next);
    if (r.total >= best.total) break;
    parts = next;
    best = r;
  }
  return { parts, match: best };
}

// ---------- words for the tips ----------

const no = (j) => `Stroke ${j + 1}`;
const list = (js) => js.map((j) => j + 1).join(js.length === 2 ? " and " : ", ");

function heading(from, to) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  if (Math.abs(dx) > 2 * Math.abs(dy)) return dx > 0 ? "left to right" : "right to left";
  if (Math.abs(dy) > 2 * Math.abs(dx)) return dy > 0 ? "top to bottom" : "bottom to top";
  return `from the ${dy > 0 ? "top" : "bottom"} ${dx > 0 ? "left" : "right"} to the ${dy > 0 ? "bottom" : "top"} ${dx > 0 ? "right" : "left"}`;
}

// Longest run of strokes already in the right order; the others were out of turn.
function outOfTurn(seq) {
  const best = seq.map(() => 1), prev = seq.map(() => -1);
  for (let i = 0; i < seq.length; i++) for (let k = 0; k < i; k++) if (seq[k] < seq[i] && best[k] + 1 > best[i]) { best[i] = best[k] + 1; prev[i] = k; }
  const keep = new Set();
  for (let i = best.indexOf(Math.max(...best, 0)); i >= 0; i = prev[i]) keep.add(i);
  return seq.map((_, i) => i).filter((i) => !keep.has(i));
}

const degrees = (pts) => (Math.atan2(pts.at(-1)[1] - pts[0][1], pts.at(-1)[0] - pts[0][0]) * 180) / Math.PI;
const turn = (a, b) => ((a - b + 540) % 360) - 180;
const tilt = (deg) => { const a = Math.abs(deg) % 180; return Math.min(a, 180 - a); }; // 0 = level, 90 = upright

function angleTip(j, yours, model) {
  const t = tilt(model), y = tilt(yours);
  if (t < 20) return `${no(j)} slopes too much: keep it more level.`;
  if (t > 70) return `${no(j)} leans too much: make it more upright.`;
  return y > t ? `${no(j)} is too steep: let it slant more.` : `${no(j)} is too flat: make it steeper.`;
}

const bounds = (pts) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), c: centre(pts) };
};

// ---------- the rating ----------

export function rate(strokes, char) {
  const raw = strokes.filter((s) => s.length);
  const M = modelStrokes(char).map((m) => resample(m));
  const m = M.length;
  if (!raw.length) return null;
  const { parts, match } = joinsAndLifts(raw, M);
  const { pairs, fit } = match;
  const U = parts.map((p) => resample(p.pts).map((q) => apply(fit, q)));

  const matched = new Set(pairs.map((p) => p.m));
  const missing = M.map((_, j) => j).filter((j) => !matched.has(j));
  const used = new Set(pairs.map((p) => p.u));
  const extra = parts.map((_, i) => i).filter((i) => !used.has(i));
  const closeness = mean(pairs.map((p) => p.c));
  const wrong = pairs.length < Math.max(1, m * 0.55) || extra.length > Math.max(1, m * 0.6) || closeness > TUNE.wrong;

  const tips = [];
  const tip = (weight, text, model = [], yours = []) => tips.push({ weight, text, model, yours });

  if (wrong) {
    return { version: VERSION, stars: 1, wrong: true, parts: { strokes: 0, shape: 0, balance: 0 }, fit,
      tips: [{ text: "This looks like a different character. Compare it with the model, then try again.", model: [], yours: [] }] };
  }

  // Strokes
  const joined = [];
  raw.forEach((_, i) => {
    const js = pairs.filter((p) => parts[p.u].cut && parts[p.u].from[0] === i).map((p) => p.m).sort((a, b) => a - b);
    if (js.length > 1) joined.push({ i, js });
  });
  const lifted = pairs.filter((p) => parts[p.u].glued);
  const backwards = pairs.filter((p) => p.reversed);
  const inOrder = [...pairs].sort((a, b) => a.u - b.u);
  const late = outOfTurn(inOrder.map((p) => p.m));

  for (const j of missing) tip(10, `${no(j)} is missing.`, [j]);
  if (extra.length) tip(9, extra.length === 1 ? "There's one stroke too many." : `There are ${extra.length} strokes too many.`, [], extra.flatMap((i) => parts[i].from));
  for (const { i, js } of joined) tip(7, `Strokes ${list(js)} are joined: lift the pencil between them.`, js, [i]);
  for (const p of lifted) tip(7, `${no(p.m)} is one movement: you lifted the pencil in the middle.`, [p.m], parts[p.u].from);
  for (const p of backwards) tip(6, `${no(p.m)} goes the other way: ${heading(M[p.m][0], M[p.m].at(-1))}.`, [p.m], parts[p.u].from);
  if (late.length) {
    const k = late[0];
    const { m: j, u } = inOrder[k];
    const before = inOrder.slice(0, k).filter((p) => p.m > j);
    const after = inOrder.slice(k + 1).filter((p) => p.m < j);
    const text = late.length > 2 ? "The stroke order is different: watch it once, then try again."
      : before.length ? `Stroke order: ${no(j).toLowerCase()} comes before stroke ${Math.min(...before.map((p) => p.m)) + 1}.`
        : `Stroke order: ${no(j).toLowerCase()} comes after stroke ${Math.max(...after.map((p) => p.m)) + 1}.`;
    tip(6, text, [j], parts[u].from);
  }
  const faults = missing.length + extra.length + 0.5 * (joined.length + lifted.length + backwards.length + Math.min(late.length, 3));
  const strokeScore = clamp(1 - (1.6 * faults) / Math.max(m, 4));

  // Shape and place of each stroke
  const shapes = [];
  const places = [];
  const weights = [];
  for (const p of pairs) {
    const a = p.reversed ? [...U[p.u]].reverse() : U[p.u];
    const b = M[p.m];
    const la = pathLength(a), lb = pathLength(b);
    const ease = lb < 0.16 ? 1.7 : lb < 0.3 ? 1.25 : 1; // short strokes: small slips look big
    const ratio = Math.log((la + 0.01) / (lb + 0.01));
    const chord = dist(b[0], b[N - 1]) / lb;
    const turned = chord > 0.55 ? turn(degrees(a), degrees(b)) : 0;
    const ca = centre(a), cb = centre(b);
    const k = lb / (la || 1);
    const bend = mean(a.map((q, i) => dist([(q[0] - ca[0]) * k, (q[1] - ca[1]) * k], [b[i][0] - cb[0], b[i][1] - cb[1]]))) / lb;
    const bad = {
      length: penalty(Math.abs(ratio) / ease, TUNE.length),
      angle: penalty(Math.abs(turned) / ease, TUNE.angle),
      curve: penalty(bend / ease, TUNE.curve),
    };
    const off = [ca[0] - cb[0], ca[1] - cb[1]];
    const away = penalty(Math.hypot(...off), TUNE.offset);
    shapes.push(1 - clamp(0.35 * bad.length + 0.4 * bad.angle + 0.4 * bad.curve));
    places.push(1 - away);
    weights.push(0.5 + lb);
    const me = parts[p.u].from;
    if (bad.length > 0.25) tip(4 * bad.length, `${no(p.m)} is too ${ratio > 0 ? "long" : "short"}.`, [p.m], me);
    if (bad.angle > 0.25) tip(4.4 * bad.angle, angleTip(p.m, degrees(a), degrees(b)), [p.m], me);
    else if (bad.curve > 0.35) tip(3.6 * bad.curve, chord > 0.93 ? `${no(p.m)} should be straighter.` : `${no(p.m)} has a different bend: compare it with the model.`, [p.m], me);
    if (away > 0.3) {
      const side = Math.abs(off[0]) > Math.abs(off[1]) ? (off[0] > 0 ? "right" : "left") : off[1] > 0 ? "low" : "high";
      tip(3.8 * away, `${no(p.m)} sits too ${side === "left" || side === "right" ? `far ${side}` : side}.`, [p.m], me);
    }
  }
  const weighted = (xs) => xs.reduce((a, x, i) => a + x * weights[i], 0) / weights.reduce((a, w) => a + w, 0);
  const withWorst = (xs) => 0.78 * weighted(xs) + 0.22 * Math.min(...xs);

  // Balance of the whole: width against height, and the two parts against each other
  const [mine, theirs] = pointsOf(pairs, U, M);
  const A = bounds(mine), B = bounds(theirs);
  let uneven = 0;
  if (B.w > 0.3 && B.h > 0.3) {
    const wide = Math.log(A.w / A.h / (B.w / B.h));
    uneven = penalty(Math.abs(wide), TUNE.aspect);
    if (uneven > 0.25) tip(5 * uneven, wide > 0 ? "The character is too wide: make it narrower." : "The character is too narrow: make it wider.");
  }
  let parted = 0;
  const layout = char.decomposition?.[0];
  if (char.radStrokes?.length && (layout === "⿰" || layout === "⿱")) {
    const rad = new Set(char.radStrokes);
    const one = pairs.filter((p) => rad.has(p.m)), two = pairs.filter((p) => !rad.has(p.m));
    if (one.length && two.length) {
      const [a1, b1] = pointsOf(one, U, M).map(bounds);
      const [a2, b2] = pointsOf(two, U, M).map(bounds);
      const axis = layout === "⿰" ? 0 : 1;
      // Against the size of the parts: pushing them apart also shrinks the fitted drawing.
      const scale = (a1.w + a1.h + a2.w + a2.h) / (b1.w + b1.h + b2.w + b2.h) || 1;
      const gap = Math.abs(a1.c[axis] - a2.c[axis]) / scale - Math.abs(b1.c[axis] - b2.c[axis]);
      const size = Math.log(((a1.w + a1.h) / (b1.w + b1.h)) / ((a2.w + a2.h) / (b2.w + b2.h)));
      const name = char.radical;
      const js = one.map((p) => p.m), me = one.flatMap((p) => parts[p.u].from);
      const pGap = penalty(Math.abs(gap), [0.04, 0.16]) * (1 - uneven); // a squashed whole explains it
      const pSize = penalty(Math.abs(size), [0.17, 0.6]);
      parted = Math.max(pGap, pSize);
      if (pSize > 0.2 && pSize >= pGap) tip(5.5 * pSize, `${name} is too ${size > 0 ? "big" : "small"} next to the rest.`, js, me);
      else if (pGap > 0.2) tip(5.5 * pGap, `${name} is too ${gap > 0 ? "far from" : "close to"} the rest.`, js, me);
    }
  }
  const shape = withWorst(shapes);
  const balance = clamp(withWorst(places) - 0.3 * uneven - 0.25 * parted);

  let quality = 0.5 * shape + 0.5 * balance;
  let stars = 1 + TUNE.stars.filter((x) => quality >= x).length;
  if (missing.length + extra.length) stars = Math.min(stars, missing.length + extra.length > 1 ? 2 : 3);
  else if (faults) stars = Math.min(stars, faults > 1.5 ? 3 : 4);

  tips.sort((a, b) => b.weight - a.weight);
  return { version: VERSION, stars, wrong: false, quality, parts: { strokes: strokeScore, shape, balance }, fit, tips: tips.slice(0, 2).map(({ weight, ...t }) => t) };
}
