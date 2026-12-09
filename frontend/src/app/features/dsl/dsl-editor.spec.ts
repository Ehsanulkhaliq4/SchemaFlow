import { TestBed } from '@angular/core/testing';
import type { DiagramDocumentDto } from '../../core/api/api.models';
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
  decorations: { set: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> } | null;
  lastAcceptedText: string;
  lastCursorLine: number;
  pendingLocalText: string | null;
  changeTimer: number | null;
  applyExternalText(text: string, documentChanged: boolean): void;
  cancelPendingEdit(): void;
  updateMarkers(document: DiagramDocumentDto): void;
  updateCursorStatus(): void;
  updateSelectionDecoration(
    document: DiagramDocumentDto,
    selection: { kind: 'table'; id: string } | null,
  ): void;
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

  it('marks the full diagnostic line so parser errors are visible while editing', () => {
    const { component } = createEditor();
    const internals = component as unknown as EditorInternals;
    const model = { getLineMaxColumn: vi.fn(() => 18) };
    const setModelMarkers = vi.fn();
    internals.editor = { getModel: () => model, dispose: vi.fn() };
    internals.monaco = {
      MarkerSeverity: { Error: 8, Warning: 4 },
      editor: { setModelMarkers },
    };

    internals.updateMarkers({
      canvas: {
        diagnostics: [
          {
            severity: 'error',
            code: 'UNKNOWN_STATEMENT',
            message: 'Unrecognized DSL statement',
            line: 2,
            column: 1,
          },
        ],
      },
    } as unknown as DiagramDocumentDto);

    expect(setModelMarkers).toHaveBeenCalledWith(model, 'erd-dsl', [
      expect.objectContaining({
        startLineNumber: 2,
        startColumn: 1,
        endLineNumber: 2,
        endColumn: 18,
      }),
    ]);
  });

  it('shows the line, column, and word under the cursor', () => {
    const { component } = createEditor();
    const internals = internalsFor(component);
    internals.editor = {
      getPosition: () => ({ lineNumber: 4, column: 8 }),
      getModel: () => ({ getWordAtPosition: () => ({ word: 'products' }) }),
      dispose: vi.fn(),
    };

    internals.updateCursorStatus();

    expect(component.cursorPosition()).toEqual({ line: 4, column: 8 });
    expect(component.cursorWord()).toBe('products');
  });

  it('moves the caret to a canvas-selected line when the editor is unfocused', () => {
    const { component } = createEditor();
    const internals = internalsFor(component);
    let position = { lineNumber: 1, column: 1 };
    const editor = {
      hasTextFocus: () => false,
      getPosition: () => position,
      getModel: () => ({ getWordAtPosition: () => ({ word: 'user_role' }) }),
      setPosition: vi.fn((next: typeof position) => {
        position = next;
      }),
      revealLineInCenterIfOutsideViewport: vi.fn(),
      dispose: vi.fn(),
    };
    internals.editor = editor;
    internals.monaco = {
      Range: class {
        constructor(
          readonly startLineNumber: number,
          readonly startColumn: number,
          readonly endLineNumber: number,
          readonly endColumn: number,
        ) {}
      },
      editor: { OverviewRulerLane: { Full: 4 } },
    };
    internals.decorations = { set: vi.fn(), clear: vi.fn() };

    internals.updateSelectionDecoration(
      {
        canvas: {
          sourceMap: {
            services: {},
            tables: { 'table-1': { line: 12, column: 1 } },
            columns: {},
            relationships: {},
          },
        },
      } as unknown as DiagramDocumentDto,
      { kind: 'table', id: 'table-1' },
    );

    expect(editor.setPosition).toHaveBeenCalledWith({ lineNumber: 12, column: 1 });
    expect(editor.revealLineInCenterIfOutsideViewport).toHaveBeenCalledWith(12);
    expect(component.cursorPosition()).toEqual({ line: 12, column: 1 });
    expect(component.cursorWord()).toBe('user_role');
  });

  it('does not move the caret while the user is editing the DSL', () => {
    const { component } = createEditor();
    const internals = internalsFor(component);
    const editor = {
      hasTextFocus: () => true,
      getPosition: () => ({ lineNumber: 3, column: 4 }),
      getModel: () => ({ getWordAtPosition: () => ({ word: 'users' }) }),
      setPosition: vi.fn(),
      revealLineInCenterIfOutsideViewport: vi.fn(),
      dispose: vi.fn(),
    };
    internals.editor = editor;
    internals.monaco = {
      Range: class {
        constructor(
          readonly startLineNumber: number,
          readonly startColumn: number,
          readonly endLineNumber: number,
          readonly endColumn: number,
        ) {}
      },
      editor: { OverviewRulerLane: { Full: 4 } },
    };
    internals.decorations = { set: vi.fn(), clear: vi.fn() };

    internals.updateSelectionDecoration(
      {
        canvas: {
          sourceMap: {
            services: {},
            tables: { 'table-1': { line: 12, column: 1 } },
            columns: {},
            relationships: {},
          },
        },
      } as unknown as DiagramDocumentDto,
      { kind: 'table', id: 'table-1' },
    );

    expect(editor.setPosition).not.toHaveBeenCalled();
    expect(editor.revealLineInCenterIfOutsideViewport).not.toHaveBeenCalled();
  });
});

function internalsFor(component: DslEditor): EditorInternals {
  return component as unknown as EditorInternals;
}
