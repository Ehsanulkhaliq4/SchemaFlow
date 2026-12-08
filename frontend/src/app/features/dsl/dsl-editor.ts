import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import type {
  DiagramDocumentDto,
  DslSourceMap,
} from '../../core/api/api.models';
import { DiagramStore, type DiagramSelection } from '../../state/diagram.store';
import { semanticSignature, serializeDsl } from './dsl-parser';
import { editorRangeFor, mapOffsetAfterEdit, minimalTextEdit } from './text-edits';

type MonacoApi = typeof Monaco;

let languageRegistered = false;

function formatDsl(source: string): string {
  let depth = 0;
  const output: string[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      output.push('');
      continue;
    }
    if (line.startsWith('}')) {
      depth = Math.max(0, depth - 1);
    }
    output.push(`${'  '.repeat(depth)}${line}`);
    if (line.endsWith('{')) {
      depth += 1;
    }
  }
  return output.join('\n');
}

function registerLanguage(monaco: MonacoApi): void {
  if (languageRegistered) {
    return;
  }
  languageRegistered = true;
  monaco.languages.register({ id: 'erd-dsl', extensions: ['.erd', '.erdsl'] });
  monaco.languages.setLanguageConfiguration('erd-dsl', {
    comments: { lineComment: '#' },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
    ],
    folding: {
      markers: { start: /^\s*.*\{\s*$/, end: /^\s*\}\s*$/ },
    },
  });
  monaco.languages.setMonarchTokensProvider('erd-dsl', {
    defaultToken: '',
    keywords: ['service', 'table', 'pk', 'fk', 'unique', 'nullable', 'not', 'null', 'identity', 'default', 'comment'],
    tokenizer: {
      root: [
        [/#.*$/, 'comment'],
        [/\/\/.*$/, 'comment'],
        [/--.*$/, 'comment'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'([^'\\]|\\.)*'/, 'string'],
        [/#[\da-fA-F]{3,8}\b/, 'number.hex'],
        [/\b(?:service|table)\b/, 'keyword'],
        [/\b(?:pk|fk|unique|nullable|not\s+null|identity|default|comment)\b/i, 'keyword.modifier'],
        [/\b(?:BIGINT|INTEGER|INT|SMALLINT|SERIAL|BIGSERIAL|UUID|VARCHAR|CHAR|TEXT|BOOLEAN|BOOL|NUMERIC|DECIMAL|DOUBLE|REAL|FLOAT|DATE|TIME|TIMESTAMP|TIMESTAMPTZ|DATETIME|JSON|JSONB|BYTEA|BLOB)\b/i, 'type'],
        [/[<>]/, 'operator.relationship'],
        [/(?<!<)-(?!>)/, 'operator.application'],
        [/[A-Za-z_][\w.-]*/, 'identifier'],
        [/\{|\}/, 'delimiter.curly'],
        [/\[|\]/, 'delimiter.square'],
        [/\d+/, 'number'],
        [/[ \t]+/, 'white'],
      ],
    },
  });
  monaco.languages.registerCompletionItemProvider('erd-dsl', {
    triggerCharacters: [' ', '[', ':', '<', '-'],
    provideCompletionItems: (model, position) => {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const keywords = ['service', 'table', 'pk', 'fk', 'unique', 'nullable', 'not null', 'identity', 'default', 'comment'];
      const types = ['BIGINT', 'UUID', 'VARCHAR(255)', 'TEXT', 'BOOLEAN', 'NUMERIC(10,2)', 'TIMESTAMPTZ', 'JSONB'];
      const suggestions: Monaco.languages.CompletionItem[] = [
        ...keywords.map((label) => ({
          label,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: label,
          range,
        })),
        ...types.map((label) => ({
          label,
          kind: monaco.languages.CompletionItemKind.TypeParameter,
          insertText: label,
          range,
        })),
        {
          label: 'service group',
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: 'service ${1:NAME} [icon: ${2:hub}, color: #60a5fa] {\n\t$0\n}',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
        },
        {
          label: 'table',
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: '${1:table_name} [icon: ${2:table}, color: #60a5fa] {\n\tid BIGINT pk\n\t$0\n}',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
        },
        {
          label: 'database FK',
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: '${1:parent.id} < ${2:child.parent_id} [onDelete: CASCADE]',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
        },
        {
          label: 'application join',
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: '${1:source.id} - ${2:target.source_id} [join: LEFT]',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
        },
      ];
      return { suggestions };
    },
  });
  monaco.languages.registerDocumentFormattingEditProvider('erd-dsl', {
    provideDocumentFormattingEdits: (model) => [
      { range: model.getFullModelRange(), text: formatDsl(model.getValue()) },
    ],
  });
  monaco.editor.defineTheme('erd-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '7a8699', fontStyle: 'italic' },
      { token: 'keyword', foreground: '6d4cc2' },
      { token: 'keyword.modifier', foreground: '1f5fbf' },
      { token: 'type', foreground: '1e7a4c' },
      { token: 'string', foreground: '0b6b8a' },
      { token: 'number.hex', foreground: 'b45309' },
      { token: 'operator.relationship', foreground: '3f51b5', fontStyle: 'bold' },
      { token: 'operator.application', foreground: 'd97706', fontStyle: 'bold' },
      { token: 'identifier', foreground: '1f2a44' },
    ],
    colors: {
      'editor.background': '#fbfdff',
      'editor.foreground': '#1f2a44',
      'editorLineNumber.foreground': '#8a97ad',
      'editorLineNumber.activeForeground': '#3f51b5',
      'editor.lineHighlightBackground': '#f0f5ff',
      'editor.selectionBackground': '#d7e3ff',
      'editor.inactiveSelectionBackground': '#e6ecf8',
      'editorCursor.foreground': '#3f51b5',
      'editorCursor.background': '#ffffff',
      'editor.selectionHighlightBackground': '#e6ecf8',
      'editorGutter.background': '#f6f9ff',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#d7e1f0',
    },
  });
}

/** Monaco-based DSL document editor with semantic validation and canvas navigation. */
@Component({
  selector: 'app-dsl-editor',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  template: `
    <div class="dsl-editor">
      <div class="editor-toolbar">
        <mat-icon>description</mat-icon>
        <span class="editor-title">DSL Document</span>
        <span class="status" [class.has-errors]="errorCount() > 0">
          {{ errorCount() }} error{{ errorCount() === 1 ? '' : 's' }} ·
          {{ warningCount() }} warning{{ warningCount() === 1 ? '' : 's' }}
        </span>
        <span class="spacer"></span>
        <button mat-icon-button (click)="format()" matTooltip="Format document (Shift+Alt+F)"><mat-icon>format_align_left</mat-icon></button>
        <button mat-icon-button (click)="find()" matTooltip="Find and replace (Ctrl+F)"><mat-icon>search</mat-icon></button>
        <button mat-icon-button (click)="validate()" matTooltip="Re-validate document"><mat-icon>check_circle</mat-icon></button>
        <button mat-icon-button (click)="resetDocument()" matTooltip="Regenerate DSL from the canvas"><mat-icon>restart_alt</mat-icon></button>
      </div>
      <div class="editor-body">
        @if (loading()) {
          <div class="loading"><mat-icon>hourglass_top</mat-icon> Loading Monaco editor…</div>
        }
        <div #host class="monaco-host"></div>
      </div>
      @if (diagnostics().length > 0) {
        <div class="diagnostics">
          @for (diagnostic of diagnostics(); track $index) {
            <button class="diagnostic" [class.error]="diagnostic.severity === 'error'"
                    (click)="goToLine(diagnostic.line)">
              <span class="line">Ln {{ diagnostic.line }}:{{ diagnostic.column }}</span>
              <span class="code">{{ diagnostic.code }}</span>
              <span class="message">{{ diagnostic.message }}</span>
            </button>
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: block; width: 100%; height: 100%; min-height: 0; }
    .dsl-editor { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; background: #fbfdff; color: #1f2a44; }
    .editor-toolbar {
      flex: 0 0 38px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 8px;
      border-bottom: 1px solid #d7e1f0;
      background: #ffffff;
      font-size: 11px;
    }
    .editor-title { font-weight: 700; color: #1a2b4c; text-transform: uppercase; letter-spacing: 0.06em; }
    .status { color: #66738a; }
    .status.has-errors { color: #d14343; }
    .spacer { flex: 1; }
    .editor-toolbar button { color: #3f51b5; }
    .editor-body { position: relative; flex: 1 1 auto; min-height: 0; background: #fbfdff; }
    .monaco-host { position: absolute; inset: 0; pointer-events: auto; }
    .loading { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; gap: 8px; background: #fbfdff; color: #66738a; pointer-events: none; }
    .diagnostics { flex: 0 0 auto; max-height: 116px; overflow-y: auto; border-top: 1px solid #d7e1f0; background: #f7faff; }
    .diagnostic { display: flex; gap: 8px; width: 100%; padding: 5px 10px; border: 0; background: transparent; color: #1f2a44; text-align: left; font-size: 10px; cursor: pointer; }
    .diagnostic:hover { background: #edf2ff; }
    .diagnostic.error .line, .diagnostic.error .code { color: #d14343; }
    .diagnostic .line, .diagnostic .code { color: #b45309; font-weight: 700; }
    .diagnostic .message { color: #66738a; }
    .erd-selected-line { background: rgb(63 81 181 / 10%); }
  `,
})
export class DslEditor implements OnDestroy {
  @ViewChild('host', { static: true }) private readonly host!: ElementRef<HTMLDivElement>;

  readonly store = inject(DiagramStore);
  readonly loading = signal(true);
  readonly diagnostics = computed(() => this.store.document()?.canvas.diagnostics ?? []);
  readonly errorCount = computed(
    () => this.diagnostics().filter((item) => item.severity === 'error').length,
  );
  readonly warningCount = computed(
    () => this.diagnostics().filter((item) => item.severity === 'warning').length,
  );

  private monaco: MonacoApi | null = null;
  private editor: Monaco.editor.IStandaloneCodeEditor | null = null;
  private decorations: Monaco.editor.IEditorDecorationsCollection | null = null;
  private changeTimer: number | null = null;
  private applyingFromStore = false;
  private applyingCursorSelection = false;
  private disposed = false;
  private regenerationQueued = false;
  private pendingLocalText: string | null = null;
  private lastAcceptedText = '';
  private lastDocumentId = '';
  private lastSelectionKey = '';
  private lastCursorLine = -1;
  private lastDecoratedLine = -1;

  private readonly sync = effect(() => {
    const document = this.store.document();
    const selection = this.store.selection();
    if (!document || !this.editor || !this.monaco || this.applyingFromStore) {
      return;
    }
    // Never rewrite the buffer while the user is typing. The accepted text
    // will become canonical when the debounce fires.
    if (this.pendingLocalText !== null) {
      this.updateMarkers(document);
      return;
    }
    const signature = semanticSignature(document);
    if (document.canvas.dslText && document.canvas.dslSignature !== signature) {
      if (!this.regenerationQueued) {
        this.regenerationQueued = true;
        queueMicrotask(() => {
          this.regenerationQueued = false;
          if (!this.disposed && this.pendingLocalText === null) {
            this.store.regenerateDsl();
          }
        });
      }
      return;
    }
    const text = document.canvas.dslText ?? serializeDsl(document);
    const documentChanged = document.id !== this.lastDocumentId;
    if (this.editor.getValue() !== text) {
      this.applyExternalText(text, documentChanged);
    }
    this.lastDocumentId = document.id;
    this.updateMarkers(document);
    const selectionKey = JSON.stringify(selection);
    if (selectionKey !== this.lastSelectionKey) {
      this.lastSelectionKey = selectionKey;
      this.updateSelectionDecoration(document, selection);
    }
  });

  constructor() {
    afterNextRender(() => void this.initialize());
  }

  ngOnDestroy(): void {
    this.disposed = true;
    if (this.changeTimer !== null) {
      window.clearTimeout(this.changeTimer);
    }
    this.decorations?.clear();
    this.editor?.dispose();
    this.editor = null;
    this.monaco = null;
  }

  /**
   * Applies canonical text with a minimal Monaco edit so the model, undo
   * history, decorations, scroll and caret are not flushed on every sync.
   */
  private applyExternalText(text: string, documentChanged: boolean): void {
    const editor = this.editor;
    const monaco = this.monaco;
    if (!editor || !monaco) {
      return;
    }
    const model = editor.getModel();
    if (!model) {
      return;
    }
    const current = editor.getValue();
    const edit = minimalTextEdit(current, text);
    if (!edit) {
      return;
    }
    const range = editorRangeFor(current, edit);
    const selection = editor.getSelection();
    const startOffset = selection ? model.getOffsetAt(selection.getStartPosition()) : null;
    const endOffset = selection ? model.getOffsetAt(selection.getEndPosition()) : null;
    const undoStop = documentChanged || text !== this.lastAcceptedText;

    this.applyingFromStore = true;
    try {
      if (undoStop) {
        editor.pushUndoStop();
      }
      editor.executeEdits('erd-dsl-sync', [
        {
          range: {
            startLineNumber: range.startLineNumber,
            startColumn: range.startColumn,
            endLineNumber: range.endLineNumber,
            endColumn: range.endColumn,
          },
          text: edit.text,
          forceMoveMarkers: true,
        },
      ]);
      if (startOffset !== null && endOffset !== null) {
        const start = model.getPositionAt(mapOffsetAfterEdit(startOffset, edit));
        const end = model.getPositionAt(mapOffsetAfterEdit(endOffset, edit));
        editor.setSelection(monaco.Selection.fromPositions(start, end));
        this.lastCursorLine = start.lineNumber;
      }
      if (documentChanged) {
        editor.setPosition({ lineNumber: 1, column: 1 });
        editor.revealLine(1);
      }
      if (undoStop) {
        editor.pushUndoStop();
      }
    } finally {
      this.applyingFromStore = false;
    }
  }

  /** Discards a debounced local edit that is being accepted synchronously. */
  private cancelPendingEdit(): void {
    if (this.changeTimer !== null) {
      window.clearTimeout(this.changeTimer);
      this.changeTimer = null;
    }
    this.pendingLocalText = null;
  }

  format(): void {
    void this.editor?.getAction('editor.action.formatDocument')?.run();
    this.editor?.focus();
  }

  find(): void {
    void this.editor?.getAction('actions.find')?.run();
  }

  validate(): void {
    this.cancelPendingEdit();
    const source = this.editor?.getValue();
    if (source !== undefined) {
      this.lastAcceptedText = source;
      this.store.applyDslText(source);
    }
    this.editor?.focus();
  }

  resetDocument(): void {
    this.cancelPendingEdit();
    this.store.regenerateDsl(true);
    this.editor?.focus();
  }

  goToLine(line: number): void {
    if (!this.editor) {
      return;
    }
    this.editor.revealLineInCenter(line);
    this.editor.setPosition({ lineNumber: line, column: 1 });
    this.editor.focus();
  }

  private async initialize(): Promise<void> {
    try {
      (globalThis as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
        getWorker: () =>
          new Worker(
            new URL(
              '../../../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js',
              import.meta.url,
            ),
            { type: 'module' },
          ),
      };
      const monaco = await import('monaco-editor/esm/vs/editor/editor.api.js');
      if (this.disposed) {
        return;
      }
      this.monaco = monaco;
      registerLanguage(monaco);
      const document = this.store.document();
      const initialText = document
        ? document.canvas.dslText ?? serializeDsl(document)
        : '# Open or create a diagram to start writing DSL';
      this.editor = monaco.editor.create(this.host.nativeElement, {
        value: initialText,
        language: 'erd-dsl',
        theme: 'erd-light',
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 13,
        lineHeight: 20,
        fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, 'DejaVu Sans Mono', monospace",
        cursorBlinking: 'smooth',
        cursorStyle: 'line',
        cursorWidth: 2,
        editContext: false,
        readOnly: false,
        domReadOnly: false,
        lineNumbers: 'on',
        folding: true,
        renderLineHighlight: 'line',
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        tabSize: 2,
        wordWrap: 'on',
        bracketPairColorization: { enabled: true },
        quickSuggestions: true,
        suggestOnTriggerCharacters: true,
        mouseWheelZoom: true,
        find: {
          addExtraSpaceOnTop: false,
          autoFindInSelection: 'never',
          seedSearchStringFromSelection: 'always',
        },
      });
      this.decorations = this.editor.createDecorationsCollection();
      this.lastAcceptedText = initialText;
      this.lastDocumentId = document?.id ?? '';
      this.editor.onDidChangeModelContent(() => {
        if (this.applyingFromStore || !this.editor) {
          return;
        }
        if (this.changeTimer !== null) {
          window.clearTimeout(this.changeTimer);
        }
        const text = this.editor.getValue();
        this.pendingLocalText = text;
        this.changeTimer = window.setTimeout(() => {
          this.changeTimer = null;
          const pending = this.pendingLocalText;
          this.pendingLocalText = null;
          if (pending !== null) {
            this.lastAcceptedText = pending;
            this.store.applyDslText(pending);
          }
        }, 220);
      });
      this.editor.onDidChangeCursorPosition(() => {
        if (this.applyingFromStore || this.applyingCursorSelection || !this.editor || !this.monaco) {
          return;
        }
        const line = this.editor.getPosition()?.lineNumber;
        const current = this.store.document();
        if (!line || !current || line === this.lastCursorLine) {
          return;
        }
        this.lastCursorLine = line;
        const selection = selectionForLine(line, current, current.canvas.sourceMap);
        if (selection) {
          this.applyingCursorSelection = true;
          this.store.select(selection);
          this.applyingCursorSelection = false;
        }
      });
      if (document) {
        this.updateMarkers(document);
      }
      this.loading.set(false);
    } catch (error) {
      this.loading.set(false);
      console.error('Monaco initialization failed', error);
    }
  }

  private updateMarkers(document: DiagramDocumentDto): void {
    if (!this.monaco || !this.editor) {
      return;
    }
    const model = this.editor.getModel();
    if (!model) {
      return;
    }
    this.monaco.editor.setModelMarkers(
      model,
      'erd-dsl',
      (document.canvas.diagnostics ?? []).map((diagnostic) => ({
        severity:
          diagnostic.severity === 'error'
            ? this.monaco!.MarkerSeverity.Error
            : this.monaco!.MarkerSeverity.Warning,
        message: `${diagnostic.code}: ${diagnostic.message}`,
        startLineNumber: diagnostic.line,
        startColumn: diagnostic.column,
        endLineNumber: diagnostic.line,
        endColumn: diagnostic.column + 1,
      })),
    );
  }

  private updateSelectionDecoration(
    document: DiagramDocumentDto,
    selection: DiagramSelection | null,
  ): void {
    if (!this.monaco || !this.editor || !this.decorations) {
      return;
    }
    const map = document.canvas.sourceMap;
    const line = lineForSelection(selection, map);
    if (!line) {
      this.decorations.clear();
      return;
    }
    this.decorations.set([
      {
        range: new this.monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: 'erd-selected-line',
          glyphMarginClassName: 'erd-selected-glyph',
          overviewRuler: {
            color: '#3f51b5',
            position: this.monaco.editor.OverviewRulerLane.Full,
          },
        },
      },
    ]);
    this.lastDecoratedLine = line;
    if (!this.editor.hasTextFocus()) {
      this.editor.revealLineInCenterIfOutsideViewport(line);
    }
  }
}

function lineForSelection(
  selection: DiagramSelection | null,
  map: DslSourceMap | undefined,
): number | null {
  if (!selection || !map) {
    return null;
  }
  if (selection.kind === 'column') {
    return map.columns[selection.id]?.line ?? map.tables[selection.tableId]?.line ?? null;
  }
  const collection =
    selection.kind === 'table'
      ? map.tables
      : selection.kind === 'relationship'
        ? map.relationships
        : map.services;
  return collection[selection.id]?.line ?? null;
}

function selectionForLine(
  line: number,
  document: DiagramDocumentDto,
  map: DslSourceMap | undefined,
): DiagramSelection | null {
  if (!map) {
    return null;
  }
  const tableEntry = Object.entries(map.tables).find(([, position]) => position.line === line);
  if (tableEntry) {
    return { kind: 'table', id: tableEntry[0] };
  }
  const columnEntry = Object.entries(map.columns).find(([, position]) => position.line === line);
  if (columnEntry) {
    const table = document.tables.find((item) =>
      item.columns.some((column) => column.id === columnEntry[0]),
    );
    if (table) {
      return { kind: 'column', id: columnEntry[0], tableId: table.id };
    }
  }
  const relationshipEntry = Object.entries(map.relationships).find(
    ([, position]) => position.line === line,
  );
  if (relationshipEntry) {
    return { kind: 'relationship', id: relationshipEntry[0] };
  }
  const serviceEntry = Object.entries(map.services).find(([, position]) => position.line === line);
  if (serviceEntry) {
    return { kind: 'service', id: serviceEntry[0] };
  }
  return null;
}
