/**
 * Pure concise unified-diff summary generator for changed page snapshots.
 */

const MAX_LCS_CELLS = 4_000_000;

function lcsDiff(a, b) {
  const n = a.length;
  const m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ op: ' ', line: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      ops.push({ op: '-', line: a[i] });
      i += 1;
    } else {
      ops.push({ op: '+', line: b[j] });
      j += 1;
    }
  }
  while (i < n) ops.push({ op: '-', line: a[i++] });
  while (j < m) ops.push({ op: '+', line: b[j++] });
  return ops;
}

/** Multiset fallback for very large inputs: removed lines, then added lines (no ordering context). */
function multisetDiff(a, b) {
  const counts = new Map();
  for (const line of b) counts.set(line, (counts.get(line) ?? 0) + 1);
  const removed = [];
  for (const line of a) {
    const c = counts.get(line) ?? 0;
    if (c > 0) counts.set(line, c - 1);
    else removed.push({ op: '-', line });
  }
  const aCounts = new Map();
  for (const line of a) aCounts.set(line, (aCounts.get(line) ?? 0) + 1);
  const added = [];
  for (const line of b) {
    const c = aCounts.get(line) ?? 0;
    if (c > 0) aCounts.set(line, c - 1);
    else added.push({ op: '+', line });
  }
  return [...removed, ...added];
}

/**
 * Produce a readable, truncated line-oriented diff summary between previous and next normalized text.
 * Output uses `- ` / `+ ` prefixes, with `@@` separators between non-adjacent change groups.
 * @param {string} previousText
 * @param {string} nextText
 * @param {object} [options]
 * @param {number} [options.maxLines=40]
 * @param {number} [options.maxChars=3000]
 * @param {number} [options.maxLineChars=300]
 * @returns {{ addedLines: number, removedLines: number, diff: string, truncated: boolean }}
 */
export function buildDiffSummary(previousText, nextText, options = {}) {
  const { maxLines = 40, maxChars = 3000, maxLineChars = 300 } = options;
  const a = String(previousText ?? '').split('\n').filter((l) => l.trim());
  const b = String(nextText ?? '').split('\n').filter((l) => l.trim());

  // Trim common prefix/suffix to keep the LCS small.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const ops = (midA.length + 1) * (midB.length + 1) <= MAX_LCS_CELLS ? lcsDiff(midA, midB) : multisetDiff(midA, midB);

  const addedLines = ops.filter((o) => o.op === '+').length;
  const removedLines = ops.filter((o) => o.op === '-').length;

  const rendered = [];
  let previousWasChange = false;
  for (const { op, line } of ops) {
    if (op === ' ') {
      previousWasChange = false;
      continue;
    }
    if (!previousWasChange && rendered.length) rendered.push('@@');
    previousWasChange = true;
    const clipped = line.length > maxLineChars ? `${line.slice(0, maxLineChars - 1)}…` : line;
    rendered.push(`${op} ${clipped}`);
  }

  const out = [];
  let chars = 0;
  let truncated = false;
  for (const line of rendered) {
    if (out.length >= maxLines || chars + line.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    out.push(line);
    chars += line.length + 1;
  }
  if (truncated) out.push(`… (${rendered.length - out.length} more diff lines truncated)`);
  return { addedLines, removedLines, diff: out.join('\n'), truncated };
}
