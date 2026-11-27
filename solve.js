// A faster drop-in for makefun-diff 1.0.0 (diff-speed-01-run-20261126).
//
// Same answer as makefun-diff 1.0.0 on every input, computed faster:
// lines are interned to integer ids once per case, the common prefix and
// suffix are trimmed on ids, and Myers's greedy search runs over ids with
// flat Int32Array V-vectors (one per depth, kept for the backtrack) instead
// of per-diagonal path objects and linked component lists. The search rule
// is the same one makefun-diff states: for each depth d and each diagonal
// k = x - y from -d to d in steps of 2, the furthest point is one old line
// past the (d-1)-point on k-1 (a deletion) or one new line past the
// (d-1)-point on k+1 (an insertion), whichever lies further into the old
// text, the deletion winning a tie; a move past either text's end is no
// candidate; no edge-diagonal pruning; every run of equal lines is followed
// as far as it goes; the first path to reach both ends is the script.
// Written from scratch from that rule; no makefun-diff code is copied.

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** No path on a diagonal yet (an x position is always >= -1). */
const SENT = -2147483648;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function splitLines(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const idx = text.indexOf('\n', start);
    if (idx === -1) {
      if (start < text.length) lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, idx + 1));
    start = idx + 1;
  }
  return lines;
}

/**
 * The edit runs of middle `a` into middle `b` (Int32Arrays of line ids):
 * [{ kind, count }] with kind 0 = keep, 1 = delete, 2 = insert, in order.
 * Same script as makefun-diff's Myers search (deletion wins ties).
 * The V-vectors live in one flat Int32Array: depth d holds d+1 entries at
 * offset d*(d+1)/2, index i for diagonal k = 2i - d (k and d share parity,
 * as in the search itself). One buffer, not one array per depth, so the
 * search allocates almost nothing while it runs.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  let trace = new Int32Array(1 << 20);
  const off = (d) => (d * (d + 1)) / 2;
  const ensure = (need) => {
    if (need <= trace.length) return;
    let cap = trace.length;
    while (cap < need) cap *= 2;
    const nt = new Int32Array(cap);
    nt.set(trace);
    trace = nt;
  };
  // Depth 0: the snake from (-1, -1).
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) { x++; y++; }
  trace[0] = x;
  let D = 0;
  let K = 0;
  if (x + 1 < n || y + 1 < m) {
    let done = false;
    for (let d = 1; d <= n + m && !done; d++) {
      const oPrev = off(d - 1);
      const oCur = off(d);
      ensure(oCur + d + 1);
      trace.fill(SENT, oCur, oCur + d + 1);
      for (let i = 0; i <= d; i++) {
        const k = 2 * i - d;
        const delParent = i - 1 >= 0 ? trace[oPrev + i - 1] : SENT;
        const insParent = i < d ? trace[oPrev + i] : SENT;
        const canRemove = delParent !== SENT && delParent + 1 < n;
        const canAdd = insParent !== SENT && insParent - k < m;
        if (!canRemove && !canAdd) continue;
        const byDel = canRemove ? delParent + 1 : -2;
        const byIns = canAdd ? insParent : -2;
        let nx;
        if (byDel >= byIns) nx = delParent + 1;
        else nx = insParent;
        let ny = nx - k;
        while (nx + 1 < n && ny + 1 < m && a[nx + 1] === b[ny + 1]) { nx++; ny++; }
        trace[oCur + i] = nx;
        if (nx + 1 >= n && ny + 1 >= m) { D = d; K = k; done = true; break; }
      }
    }
    if (!done) throw new Error('makefun-diff: the search ended without reaching both ends');
  }
  // Backtrack from (D, K): recompute each step's choice from the trace,
  // exactly as the forward pass chose it.
  const rev = [];
  let d = D;
  let k = K;
  let cx = trace[off(D) + (K + D) / 2];
  while (d > 0) {
    const oPrev = off(d - 1);
    const i = (k + d) / 2;
    const delParent = i - 1 >= 0 ? trace[oPrev + i - 1] : SENT;
    const insParent = i < d ? trace[oPrev + i] : SENT;
    const canRemove = delParent !== SENT && delParent + 1 < n;
    const canAdd = insParent !== SENT && insParent - k < m;
    const byDel = canRemove ? delParent + 1 : -2;
    const byIns = canAdd ? insParent : -2;
    let xEdit;
    let parentK;
    let kind;
    if (byDel >= byIns) { xEdit = delParent + 1; parentK = k - 1; kind = 1; }
    else { xEdit = insParent; parentK = k + 1; kind = 2; }
    const snake = cx - xEdit;
    if (snake > 0) rev.push({ kind: 0, count: snake });
    rev.push({ kind, count: 1 });
    cx = byDel >= byIns ? delParent : insParent;
    k = parentK;
    d--;
  }
  const keep0 = cx + 1;
  if (keep0 > 0) rev.push({ kind: 0, count: keep0 });
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = splitLines(input.old);
  const bLines = splitLines(input.new);
  const n = aLines.length;
  const m = bLines.length;
  // Intern every line to an id (one map per case); strs[id] is the line.
  const map = new Map();
  const strs = [];
  const a = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const s = aLines[i];
    let id = map.get(s);
    if (id === undefined) { id = strs.length; map.set(s, id); strs.push(s); }
    a[i] = id;
  }
  const b = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const s = bLines[i];
    let id = map.get(s);
    if (id === undefined) { id = strs.length; map.set(s, id); strs.push(s); }
    b[i] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: 0, count: prefix });
  runs.push(...editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: 0, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === 0) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === 1) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', strs[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', strs[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', strs[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', strs[a[at]]));
  }
  return out.join('');
}
