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
