export interface EditorPosition {
  lineNumber: number;
  column: number;
}

export interface EditorRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

/** Character-offset edit produced by the schema synchronizer. */
export interface MinimalTextEdit {
  start: number;
  end: number;
  text: string;
}

/**
 * Computes the smallest single prefix/suffix edit between two strings.
 * Used for schema-driven DSL updates so Monaco can apply a targeted edit and
 * keep the user's cursor, selection, undo buffer and typing flow intact.
 */
export function minimalTextEdit(current: string, next: string): MinimalTextEdit | null {
  if (current === next) {
    return null;
  }
  let start = 0;
  const maxPrefix = Math.min(current.length, next.length);
  while (start < maxPrefix && current.charCodeAt(start) === next.charCodeAt(start)) {
    start += 1;
  }
  let end = current.length;
  let nextEnd = next.length;
  while (
    end > start &&
    nextEnd > start &&
    current.charCodeAt(end - 1) === next.charCodeAt(nextEnd - 1)
  ) {
    end -= 1;
    nextEnd -= 1;
  }
  return { start, end, text: next.slice(start, nextEnd) };
}

/** Converts a character-offset edit into a Monaco-compatible line/column range. */
export function editorRangeFor(text: string, edit: MinimalTextEdit): EditorRange {
  const start = positionAt(text, edit.start);
  const end = positionAt(text, edit.end);
  return {
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column,
  };
}

/** Maps a cursor offset through an edit so the caret stays at the same logical position. */
export function mapOffsetAfterEdit(offset: number, edit: MinimalTextEdit): number {
  if (offset <= edit.start) {
    return offset;
  }
  if (offset >= edit.end) {
    return offset + edit.text.length - (edit.end - edit.start);
  }
  return edit.start + edit.text.length;
}

function positionAt(text: string, offset: number): EditorPosition {
  let lineNumber = 1;
  let lineStart = 0;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      lineNumber += 1;
      lineStart = index + 1;
    }
  }
  return { lineNumber, column: offset - lineStart + 1 };
}
