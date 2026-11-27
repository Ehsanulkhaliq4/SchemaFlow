import { TestBed } from '@angular/core/testing';
import { DiagramStore } from '../../state/diagram.store';
import { DslEditor } from './dsl-editor';

interface FakePosition {
  lineNumber: number;
  column: number;
  offset?: number;
}

interface EditorInternals {
  editor: Record<string, unknown> | null;
  monaco: unknown;
  lastAcceptedText: string;
  lastCursorLine: number;
  pendingLocalText: string | null;
  changeTimer: number | null;
  applyExternalText(text: string, documentChanged: boolean): void;
  cancelPendingEdit(): void;
}

function createEditor() {
  const store = {
    document: () => null,
    selection: () => null,
    applyDslText: vi.fn(),
    regenerateDsl: vi.fn(),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [DslEditor, { provide: DiagramStore, useValue: store }],
  });
  return { component: TestBed.inject(DslEditor), store };
}

const current = 'users {\n  id BIGINT pk\n  email VARCHAR(255) nullable\n}';
const next = 'users {\n  id BIGINT pk\n  email VARCHAR(100) nullable\n}';

describe('DslEditor Monaco synchronization', () => {
  it('applies schema-driven text with a minimal edit and preserves the caret', () => {
    const { component } = createEditor();
    const internals = component as unknown as EditorInternals;
    const selection = {
      getStartPosition: () => ({ lineNumber: 3, column: 17, offset: 38 } as FakePosition),
      getEndPosition: () => ({ lineNumber: 3, column: 17, offset: 38 } as FakePosition),
    };
    const model = {
      getOffsetAt: (position: FakePosition) => position.offset ?? 0,
      getPositionAt: (offset: number) => ({ lineNumber: 3, column: offset + 1, offset }),
    };
    const editor = {
      getValue: vi.fn(() => current),
      getModel: vi.fn(() => model),
      getSelection: vi.fn(() => selection),
      pushUndoStop: vi.fn(),
      executeEdits: vi.fn(),
      setSelection: vi.fn(),
      setPosition: vi.fn(),
      revealLine: vi.fn(),
      dispose: vi.fn(),
    };
    const monaco = {
      Selection: { fromPositions: vi.fn((start, end) => ({ start, end })) },
    };
    internals.editor = editor;
    internals.monaco = monaco;
    internals.lastAcceptedText = current;

    internals.applyExternalText(next, false);

    expect(editor.executeEdits).toHaveBeenCalledWith(
      'erd-dsl-sync',
      [
        expect.objectContaining({
          text: '100',
          forceMoveMarkers: true,
          range: expect.objectContaining({
            startLineNumber: 3,
            endLineNumber: 3,
          }),
        }),
      ],
    );
    expect(editor.setSelection).toHaveBeenCalledTimes(1);
    expect(internals.lastCursorLine).toBe(3);
    expect(editor).not.toHaveProperty('setValue');
  });

  it('cancels a pending debounce before an explicit validate action', () => {
    const { component } = createEditor();
    const internals = component as unknown as EditorInternals;
    internals.changeTimer = window.setTimeout(() => undefined, 60_000);
    internals.pendingLocalText = 'stale text';

    internals.cancelPendingEdit();

    expect(internals.pendingLocalText).toBeNull();
    expect(internals.changeTimer).toBeNull();
  });
});
