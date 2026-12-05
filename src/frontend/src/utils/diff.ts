export type DiffLineType = "unchanged" | "added" | "removed";

export interface DiffLine {
  type: DiffLineType;
  text: string;
  oldLineNumber: number | null;
  newLineNumber: number | null;
}

export interface DiffSummary {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  hasChanges: boolean;
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

/**
 * Computes a line-by-line unified diff between oldText and newText using LCS.
 */
export function computeLineDiff(oldText: string, newText: string): DiffSummary {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const m = a.length;
  const n = b.length;

  // Build LCS table backwards so equal lines prefer forward order
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;
  let addedCount = 0;
  let removedCount = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({
        type: "unchanged",
        text: a[i],
        oldLineNumber: oldNum++,
        newLineNumber: newNum++,
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        type: "removed",
        text: a[i],
        oldLineNumber: oldNum++,
        newLineNumber: null,
      });
      removedCount++;
      i++;
    } else {
      lines.push({
        type: "added",
        text: b[j],
        oldLineNumber: null,
        newLineNumber: newNum++,
      });
      addedCount++;
      j++;
    }
  }

  while (i < m) {
    lines.push({
      type: "removed",
      text: a[i],
      oldLineNumber: oldNum++,
      newLineNumber: null,
    });
    removedCount++;
    i++;
  }

  while (j < n) {
    lines.push({
      type: "added",
      text: b[j],
      oldLineNumber: null,
      newLineNumber: newNum++,
    });
    addedCount++;
    j++;
  }

  return {
    lines,
    addedCount,
    removedCount,
    hasChanges: addedCount > 0 || removedCount > 0,
  };
}
