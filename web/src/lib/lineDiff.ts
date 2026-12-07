/** One aligned row of a side-by-side comparison; a null side has no matching line. */
export interface DiffRow {
  left: string | null;
  right: string | null;
  changed: boolean;
}

/** Line up two texts so equal lines share a row and changed lines sit next to each other. */
export function lineDiff(leftText: string, rightText: string): DiffRow[] {
  const a = leftText.split("\n");
  const b = rightText.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  // Longest common subsequence of the part that differs.
  const n = endA - start;
  const m = endB - start;
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }

  const same = (line: string): DiffRow => ({ left: line, right: line, changed: false });
  const rows: DiffRow[] = a.slice(0, start).map(same);
  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k++) rows.push({ left: removed[k] ?? null, right: added[k] ?? null, changed: true });
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      flush();
      rows.push(same(a[start + i]));
      i++;
      j++;
    } else if (j >= m || (i < n && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) {
      removed.push(a[start + i++]);
    } else {
      added.push(b[start + j++]);
    }
  }
  flush();
  return [...rows, ...a.slice(endA).map(same)];
}
