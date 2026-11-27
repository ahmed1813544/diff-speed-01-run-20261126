// A faster drop-in for makefun-diff 1.0.0, written from its header rule:
// same patch for every input, reached with typed arrays instead of objects.
//
// How it works, in brief. Lines are interned: each distinct line body gets one
// small integer id from a single Map shared by both texts, and a line's key is
// (id << 1) | hasNewline, so two lines are equal exactly when their keys are
// equal and the hot loop compares integers, never strings. The common prefix
// and suffix are trimmed on the keys, then Myers's greedy search runs on the
// middle: for each edit count d and each diagonal k it keeps the furthest old
// position reached, in one Int32Array per d (so the path can be walked back),
// taking the deletion when deletion and insertion reach the same point, never
// stepping past either text's end, and following every run of equal lines as
// far as it goes; the first (d, k) to reach both ends is the script. The walk
// back marks deleted and inserted lines; a forward pass over those marks
// builds the change runs, and the patch is printed exactly as makefun-diff
// prints it: 3 kept lines of context, runs at most 6 kept lines apart sharing
// a hunk, a "%" line after a line with no trailing newline.

/** The patch's first word, and the kept lines a hunk shows around a change. */
const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

/**
 * One text's lines, interned. ids[i] is the line's key (part id shifted with
 * the newline bit); starts[i] is the offset of line i in the text, and
 * starts[n] is the text's length, so the line's own characters are
 * text.slice(starts[i], starts[i + 1]), newline included when it has one.
 */
function linesOf(text, intern) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  // The last part is a line only when it is not empty (an empty text has no
  // lines; a text ending in "\n" has no extra line after it).
  const n = parts[last] === '' ? last : parts.length;
  const ids = new Int32Array(n);
  const starts = new Int32Array(n + 1);
  let off = 0;
  for (let i = 0; i < n; i++) {
    const part = parts[i];
    let id = intern.get(part);
    if (id === undefined) {
      id = intern.size;
      intern.set(part, id);
    }
    // A line has its "\n" exactly when it is not the text's last part.
    ids[i] = (id << 1) | (i < last ? 1 : 0);
    starts[i] = off;
    off += part.length + (i < last ? 1 : 0);
  }
  starts[n] = off;
  return { ids, starts, n };
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, text, lines, i) {
  const line = text.slice(lines.starts[i], lines.starts[i + 1]);
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input: its patch of { old, new }, as one JSON string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  // One Map for both texts, so the same line body gets the same id in each.
  const intern = new Map();
  const A = linesOf(oldText, intern);
  const B = linesOf(newText, intern);
  const n = A.n;
  const m = B.n;
  const a = A.ids;
  const b = B.ids;

  // The common prefix, then the common suffix of the lines left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // The middle the search runs on: old lines [oa, oa + N), new lines [ob, ob + M).
  const oa = prefix;
  const ob = prefix;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;

  // Myers's greedy search. Vs[d] holds, for each diagonal k of d edits
  // (index k + d, stepping by 2), the old lines consumed after the snake,
  // or -1 when no path of d edits reaches that diagonal. Positions here are
  // consumed counts: x old lines and y = x - k new lines consumed, starting
  // from (0, 0). Only the diagonal k = N - M can reach both ends, so the
  // search checks for the end once per level, after the level is done.
  const Vs = [];
  let D = 0;
  let kEnd = 0;
  {
    // d = 0: the snake from the start, on diagonal 0.
    let x = 0;
    let y = 0;
    while (x < N && y < M && a[oa + x] === b[ob + y]) {
      x++;
      y++;
    }
    const V0 = new Int32Array(1);
    V0[0] = x;
    Vs.push(V0);
    if (x === N && y === M) {
      D = 0;
      kEnd = 0;
    } else {
      const kEndFinal = N - M;
      let found = false;
      for (let d = 1; d <= N + M && !found; d++) {
        const V = new Int32Array(2 * d + 1);
        const Vp = Vs[d - 1];
        // An insertion from diagonal k + 1 is a candidate only while it
        // stays inside the new text: si - (k + 1) < M, that is si - j < insLim.
        const insLim = M - d + 1;
        // j = k + d runs 0, 2, ..., 2d; k = j - d. The deletion's source at
        // one step is the insertion's source at the step before, so the two
        // are carried along: sd is Vp[j - 2], si is Vp[j]. Either is -1, or
        // out of range and hence undefined, when that diagonal has no path.
        // A deletion is a candidate only while it stays inside the old text.
        let sd = -1;
        let si = Vp[0];
        let j = 0;
        // Two diagonals per iteration; the deletion's source of the second
        // is the first's insertion source, so the carries thread through.
        for (; j + 2 <= 2 * d; j += 4) {
          const s1 = Vp[j + 2];
          const s2 = Vp[j + 4];
          let x = -1;
          if (sd >= 0 && sd < N) x = sd + 1;
          // The insertion only when it reaches strictly further; the
          // deletion when both reach the same point.
          if (si >= 0 && si - j < insLim && si > x) x = si;
          if (x < 0) {
            V[j] = -1;
          } else {
            let y = x - j + d;
            while (x < N && y < M && a[oa + x] === b[ob + y]) {
              x++;
              y++;
            }
            V[j] = x;
          }
          const j2 = j + 2;
          let x2 = -1;
          if (si >= 0 && si < N) x2 = si + 1;
          if (s1 >= 0 && s1 - j2 < insLim && s1 > x2) x2 = s1;
          if (x2 < 0) {
            V[j2] = -1;
          } else {
            let y2 = x2 - j2 + d;
            while (x2 < N && y2 < M && a[oa + x2] === b[ob + y2]) {
              x2++;
              y2++;
            }
            V[j2] = x2;
          }
          sd = s1;
          si = s2;
        }
        // The one diagonal left when d is even.
        for (; j <= 2 * d; j += 2) {
          const sj = Vp[j + 2];
          const canDel = sd >= 0 && sd < N;
          const canIns = si >= 0 && si - j < insLim;
          let x = -1;
          if (canDel) x = sd + 1;
          if (canIns && si > x) x = si;
          if (x < 0) {
            V[j] = -1;
          } else {
            let y = x - j + d;
            while (x < N && y < M && a[oa + x] === b[ob + y]) {
              x++;
              y++;
            }
            V[j] = x;
          }
          sd = si;
          si = sj;
        }
        Vs.push(V);
        const jEnd = kEndFinal + d;
        if ((jEnd & 1) === 0 && jEnd >= 0 && jEnd <= 2 * d && V[jEnd] === N) {
          D = d;
          kEnd = kEndFinal;
          found = true;
        }
      }
      if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');
    }
  }

  // Walk the script back from (D, kEnd), marking the deleted old lines and
  // the inserted new lines. At each step the choice is recomputed from the
  // stored level below, by the same rule the search used, so the walk
  // follows the very path the search found first.
  const oldOp = new Uint8Array(N); // 1 where the old middle line is deleted
  const newOp = new Uint8Array(M); // 1 where the new middle line is inserted
  {
    let k = kEnd;
    for (let d = D; d >= 1; d--) {
      const Vp = Vs[d - 1];
      const sd = Vp[k + d - 2];
      const si = Vp[k + d];
      const canDel = sd >= 0 && sd < N;
      const canIns = si >= 0 && si - (k + 1) < M;
      if (canDel && (!canIns || sd + 1 >= si)) {
        oldOp[sd] = 1;
        k = k - 1;
      } else {
        newOp[si - (k + 1)] = 1;
        k = k + 1;
      }
    }
  }

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p (absolute line numbers).
  const changes = [];
  let deleted = 0;
  let inserted = 0;
  {
    let i = 0;
    let j = 0;
    let cur = null;
    while (i < N || j < M) {
      if (i < N && oldOp[i] === 1) {
        if (cur === null) {
          cur = { o: oa + i, p: ob + j, dels: 0, ins: 0 };
          changes.push(cur);
        }
        cur.dels++;
        deleted++;
        i++;
      } else if (j < M && newOp[j] === 1) {
        if (cur === null) {
          cur = { o: oa + i, p: ob + j, dels: 0, ins: 0 };
          changes.push(cur);
        }
        cur.ins++;
        inserted++;
        j++;
      } else {
        // A kept line: the current change run, if any, ends here.
        cur = null;
        i++;
        j++;
      }
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldText, A, at));
      for (let t = 0; t < c.dels; t++) out.push(written('-', oldText, A, c.o + t));
      for (let t = 0; t < c.ins; t++) out.push(written('+', newText, B, c.p + t));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldText, A, at));
  }
  return out.join('');
}
