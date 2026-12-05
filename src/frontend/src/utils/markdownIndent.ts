export interface TabIndentResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export function applyMarkdownTabIndent(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  shiftKey: boolean,
  tabSize = 4,
): TabIndentResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end);
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;

  if (!shiftKey) {
    // Multi-line selection: indent the start of each selected line
    if (selected.includes("\n")) {
      // If selection ends at column 0 of a trailing line, exclude that trailing line
      const effectiveEnd = end > start && value[end - 1] === "\n" ? end - 1 : end;
      const lineEndIdx = value.indexOf("\n", effectiveEnd);
      const blockEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
      const block = value.slice(lineStart, blockEnd);
      const lines = block.split("\n");
      const indent = " ".repeat(tabSize);
      const indentedBlock = lines.map((line) => indent + line).join("\n");
      const nextValue = value.slice(0, lineStart) + indentedBlock + value.slice(blockEnd);

      const addedBeforeStart = tabSize;
      const totalAdded = lines.length * tabSize;
      return {
        value: nextValue,
        selectionStart: start + addedBeforeStart,
        selectionEnd: end + totalAdded,
      };
    }

    // Single cursor or single-line selection: insert 1..tabSize spaces to next tab stop
    const col = start - lineStart;
    const spacesCount = tabSize - (col % tabSize);
    const spaces = " ".repeat(spacesCount);
    const nextValue = value.slice(0, start) + spaces + value.slice(end);
    const nextPos = start + spacesCount;
    return {
      value: nextValue,
      selectionStart: nextPos,
      selectionEnd: nextPos,
    };
  }

  // Shift+Tab: unindent current line or all selected lines by up to tabSize spaces (or 1 leading tab)
  const effectiveEnd = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const lineEndIdx = value.indexOf("\n", effectiveEnd);
  const blockEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const block = value.slice(lineStart, blockEnd);
  const lines = block.split("\n");

  let firstLineRemoved = 0;
  let totalRemoved = 0;
  const unindentedLines = lines.map((line, index) => {
    let removeCount = 0;
    if (line.startsWith("\t")) {
      removeCount = 1;
    } else {
      while (removeCount < tabSize && line[removeCount] === " ") {
        removeCount += 1;
      }
    }
    if (index === 0) {
      firstLineRemoved = removeCount;
    }
    totalRemoved += removeCount;
    return line.slice(removeCount);
  });

  if (totalRemoved === 0) {
    return { value, selectionStart: start, selectionEnd: end };
  }

  const nextValue = value.slice(0, lineStart) + unindentedLines.join("\n") + value.slice(blockEnd);
  const nextStart = Math.max(lineStart, start - firstLineRemoved);
  const nextEnd = Math.max(nextStart, end - totalRemoved);
  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

export function getCurrentLineForCopy(value: string, cursorPos: number): string {
  const pos = Math.max(0, Math.min(cursorPos, value.length));
  const lineStart = value.lastIndexOf("\n", pos - 1) + 1;
  const lineEndIdx = value.indexOf("\n", pos);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  return `${value.slice(lineStart, lineEnd)}\n`;
}

export type MarkdownInlineMarker = "**" | "*" | "~~" | "`";

function isOuterWrapped(
  value: string,
  start: number,
  end: number,
  marker: MarkdownInlineMarker,
): boolean {
  const len = marker.length;
  if (start < len || value.length - end < len) return false;
  if (value.slice(start - len, start) !== marker || value.slice(end, end + len) !== marker) {
    return false;
  }
  if (marker === "*") {
    const before2 = start >= 2 ? value.slice(start - 2, start) : "";
    const after2 = end + 2 <= value.length ? value.slice(end, end + 2) : "";
    if (before2 === "**" && after2 === "**") {
      const before3 = start >= 3 ? value.slice(start - 3, start) : "";
      const after3 = end + 3 <= value.length ? value.slice(end, end + 3) : "";
      return before3 === "***" && after3 === "***";
    }
  }
  return true;
}

function isInnerWrapped(selected: string, marker: MarkdownInlineMarker): boolean {
  const len = marker.length;
  if (selected.length < len * 2) return false;
  if (!selected.startsWith(marker) || !selected.endsWith(marker)) return false;
  if (marker === "*") {
    if (selected.startsWith("**") && selected.endsWith("**")) {
      return selected.length >= 6 && selected.startsWith("***") && selected.endsWith("***");
    }
  }
  return true;
}

export function toggleMarkdownInlineFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  marker: MarkdownInlineMarker,
): TabIndentResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const len = marker.length;

  // Case 1: markers are immediately outside the selection -> unwrap
  if (isOuterWrapped(value, start, end, marker)) {
    const nextValue =
      value.slice(0, start - len) + value.slice(start, end) + value.slice(end + len);
    return {
      value: nextValue,
      selectionStart: start - len,
      selectionEnd: end - len,
    };
  }

  // Case 2: selection itself starts & ends with markers -> unwrap
  const selected = value.slice(start, end);
  if (start < end && isInnerWrapped(selected, marker)) {
    const inner = selected.slice(len, selected.length - len);
    const nextValue = value.slice(0, start) + inner + value.slice(end);
    return {
      value: nextValue,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  // Case 3: wrap selection (or insert empty pair with cursor in the middle)
  const wrapped = `${marker}${selected}${marker}`;
  const nextValue = value.slice(0, start) + wrapped + value.slice(end);
  return {
    value: nextValue,
    selectionStart: start + len,
    selectionEnd: end + len,
  };
}

export function insertMarkdownLink(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TabIndentResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end);

  if (start === end) {
    const snippet = "[](url)";
    return {
      value: value.slice(0, start) + snippet + value.slice(end),
      selectionStart: start + 1,
      selectionEnd: start + 1,
    };
  }

  if (/^https?:\/\//i.test(selected.trim())) {
    const url = selected.trim();
    const snippet = `[](${url})`;
    return {
      value: value.slice(0, start) + snippet + value.slice(end),
      selectionStart: start + 1,
      selectionEnd: start + 1,
    };
  }

  const snippet = `[${selected}](url)`;
  const urlStart = start + selected.length + 3;
  return {
    value: value.slice(0, start) + snippet + value.slice(end),
    selectionStart: urlStart,
    selectionEnd: urlStart + 3,
  };
}
