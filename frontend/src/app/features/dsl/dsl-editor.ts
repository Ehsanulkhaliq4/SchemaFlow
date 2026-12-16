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
import { MatTooltipModule } from '@angular/material/tooltip';
import 'monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetController2.js';
import 'monaco-editor/esm/vs/editor/contrib/format/browser/formatActions.js';
import 'monaco-editor/esm/vs/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js';
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/esm/vs/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import 'monaco-editor/esm/vs/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js';
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import type {
  DiagramDocumentDto,
  DslPosition,
  DslSourceMap,
} from '../../core/api/api.models';
import { DiagramStore, type DiagramSelection } from '../../state/diagram.store';
import { IconComponent } from '../../shared/ui/icon';
import { parseDsl, semanticSignature, serializeDsl } from './dsl-parser';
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
        [/#[\da-fA-F]{3,8}\b/, 'number.hex'],
        [/#.*$/, 'comment'],
        [/\/\/.*$/, 'comment'],
        [/--.*$/, 'comment'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'([^'\\]|\\.)*'/, 'string'],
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
      'editor.background': '#ffffff',
      'editor.foreground': '#18243b',
      'editorLineNumber.foreground': '#8995a8',
      'editorLineNumber.activeForeground': '#4058b5',
      'editor.lineHighlightBackground': '#f3f5fc',
      'editor.selectionBackground': '#dce4ff',
      'editor.inactiveSelectionBackground': '#e9edff',
      'editorCursor.foreground': '#3B82F6',
      'editorCursor.background': '#ffffff',
      'editor.selectionHighlightBackground': '#e9edff',
      'editorGutter.background': '#f7f8fc',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#e2e7f0',
    },
  });
}

/** Monaco-based DSL document editor with semantic validation and canvas navigation. */
@Component({
  selector: 'app-dsl-editor',
  imports: [IconComponent, MatButtonModule, MatTooltipModule],
  template: `
    <div class="dsl-editor">
      <div class="editor-toolbar">
        <app-icon class="editor-file-icon" name="code" [size]="15" />
        <span class="editor-title">Schema DSL</span>
        <span class="status" [class.has-errors]="errorCount() > 0">
          {{ errorCount() }} error{{ errorCount() === 1 ? '' : 's' }} ·
          {{ warningCount() }} warning{{ warningCount() === 1 ? '' : 's' }}
        </span>
        <span class="spacer"></span>
        <button mat-icon-button aria-label="Undo DSL edit" (click)="runAction('undo')" matTooltip="Undo (Ctrl+Z)"><app-icon name="undo-2" [size]="15" /></button>
        <button mat-icon-button aria-label="Redo DSL edit" (click)="runAction('redo')" matTooltip="Redo (Ctrl+Y)"><app-icon name="redo-2" [size]="15" /></button>
        <button mat-icon-button aria-label="Format DSL" (click)="format()" matTooltip="Format document (Shift+Alt+F)"><app-icon name="align-left" [size]="15" /></button>
        <button mat-icon-button aria-label="Find in DSL" (click)="find()" matTooltip="Find (Ctrl+F)"><app-icon name="search" [size]="15" /></button>
        <button mat-icon-button aria-label="Toggle line wrapping" [class.active]="wordWrap()" (click)="toggleWordWrap()" matTooltip="Toggle line wrapping"><app-icon name="wrap-text" [size]="15" /></button>
        <button mat-icon-button aria-label="Decrease editor font size" (click)="adjustFontSize(-1)" matTooltip="Decrease font size"><app-icon name="zoom-out" [size]="15" /></button>
        <button mat-icon-button aria-label="Increase editor font size" (click)="adjustFontSize(1)" matTooltip="Increase font size"><app-icon name="zoom-in" [size]="15" /></button>
        <button mat-icon-button aria-label="Validate DSL" (click)="validate()" matTooltip="Validate and sync to canvas"><app-icon name="shield-check" [size]="15" /></button>
        <button mat-icon-button aria-label="Regenerate DSL from canvas" (click)="resetDocument()" matTooltip="Regenerate DSL from canvas"><app-icon name="rotate-ccw" [size]="15" /></button>
      </div>
      <div class="editor-body">
        @if (loading()) {
          <div class="loading"><app-icon name="hourglass" [size]="15" /> Loading Monaco editor…</div>
        }
        @if (editorError(); as error) {
          <div class="editor-error" role="alert">
            <app-icon name="circle-alert" [size]="30" />
            <span>{{ error }}</span>
            <button mat-button (click)="retryInitialization()">Retry</button>
          </div>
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
      <div class="editor-statusbar" [class.invalid]="syncState() === 'invalid'">
        <span class="sync-indicator">
          <app-icon
            [name]="
              syncState() === 'syncing'
                ? 'loader-circle'
                : syncState() === 'invalid'
                  ? 'triangle-alert'
                  : syncState() === 'unavailable'
                    ? 'circle-alert'
                    : 'circle-check'
            "
            [size]="12"
            [spin]="syncState() === 'syncing'"
          />
          {{ syncLabel() }}
        </span>
        <span class="status-spacer"></span>
        <span>Ln {{ cursorPosition().line }}, Col {{ cursorPosition().column }}</span>
        <span class="status-divider"></span>
        <code class="cursor-word" [title]="cursorWord() || 'No word at cursor'">
          {{ cursorWord() || '—' }}
        </code>
        <span class="status-divider"></span>
        <span>{{ wordWrap() ? 'Wrap' : 'No wrap' }}</span>
        <span class="status-divider"></span>
        <span>ERD DSL</span>
      </div>
    </div>
  `,
  styles: `
    :host { display: block; width: 100%; height: 100%; min-height: 0; }
    .dsl-editor { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; overflow: hidden; background: var(--app-surface); color: var(--app-ink); }
    .editor-toolbar {
      flex: 0 0 42px;
      display: flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px;
      border-bottom: 1px solid var(--app-border);
      background: var(--app-surface);
      font-size: 11px;
      overflow-x: auto;
      scrollbar-width: thin;
    }
    .editor-file-icon { flex: 0 0 auto; color: var(--app-primary); }
    .editor-title { flex: 0 0 auto; font-weight: 700; color: var(--app-ink); letter-spacing: 0.02em; }
    .status { flex: 0 0 auto; margin-left: 4px; color: var(--app-muted); font-size: 10px; white-space: nowrap; }
    .status.has-errors { color: var(--app-danger); }
    .spacer { flex: 1 0 4px; }
    .editor-toolbar button { flex: 0 0 30px; width: 30px; height: 30px; color: var(--app-text); }
    .editor-toolbar button:hover, .editor-toolbar button.active { color: var(--app-primary); background: var(--app-primary-soft); }
    .editor-body { position: relative; flex: 1 1 auto; min-height: 0; background: var(--app-surface); }
    .monaco-host { position: absolute; inset: 0; pointer-events: auto; }
    .loading { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; gap: 8px; background: var(--app-surface); color: var(--app-muted); pointer-events: none; }
    .editor-error { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; background: var(--app-surface); color: var(--app-danger); text-align: center; }
    .editor-error app-icon { color: inherit; }
    .diagnostics { flex: 0 0 auto; max-height: 116px; overflow-y: auto; border-top: 1px solid var(--app-border); background: var(--app-surface-soft); }
    .diagnostic { display: flex; gap: 8px; width: 100%; padding: 5px 10px; border: 0; background: transparent; color: var(--app-ink); text-align: left; font-size: 10px; cursor: pointer; }
    .diagnostic:hover { background: var(--app-primary-soft); }
    .diagnostic.error .line, .diagnostic.error .code { color: var(--app-danger); }
    .diagnostic .line, .diagnostic .code { color: #b45309; font-weight: 700; }
    .diagnostic .message { color: var(--app-muted); }
    .editor-statusbar { flex: 0 0 26px; display: flex; align-items: center; gap: 10px; padding: 0 10px; border-top: 1px solid var(--app-border); background: var(--app-surface-soft); color: var(--app-muted); font-size: 10px; }
    .sync-indicator { display: inline-flex; align-items: center; gap: 4px; color: var(--app-success); white-space: nowrap; }
    .sync-indicator app-icon { width: 14px; height: 14px; font-size: 14px; }
    .editor-statusbar.invalid .sync-indicator { color: var(--app-warning); }
    .status-spacer { flex: 1; }
    .status-divider { height: 12px; border-left: 1px solid var(--app-border-strong); }
    .cursor-word { max-width: 120px; overflow: hidden; color: var(--app-primary-strong); font: 600 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; text-overflow: ellipsis; white-space: nowrap; }
    @media (max-width: 520px) {
      .editor-title, .status { display: none; }
      .editor-statusbar { gap: 6px; }
    }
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
  readonly syncState = signal<'loading' | 'synced' | 'syncing' | 'invalid' | 'unavailable'>('loading');
  readonly syncLabel = computed(() => {
    switch (this.syncState()) {
      case 'loading':
        return 'Starting editor…';
      case 'syncing':
        return 'Syncing to canvas…';
      case 'invalid':
        return 'DSL has errors · canvas shows last valid version';
      case 'unavailable':
        return 'Editor unavailable';
      default:
        return 'Canvas in sync';
    }
  });
  readonly cursorPosition = signal({ line: 1, column: 1 });
  readonly cursorWord = signal('');
  readonly wordWrap = signal(true);
  readonly fontSize = signal(13);
  readonly editorError = signal<string | null>(null);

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
    this.syncState.set(this.errorCount() > 0 ? 'invalid' : 'synced');
    const selectionKey = JSON.stringify(selection);
    if (selectionKey !== this.lastSelectionKey) {
      this.lastSelectionKey = selectionKey;
      const sourceMap =
        document.canvas.sourceMap ??
        parseDsl(text, { base: document }).sourceMap;
      this.updateSelectionDecoration(selection, sourceMap);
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

  runAction(action: 'undo' | 'redo'): void {
    void this.editor?.getAction(action)?.run();
    this.editor?.focus();
  }

  toggleWordWrap(): void {
    this.wordWrap.update((enabled) => !enabled);
    this.editor?.updateOptions({ wordWrap: this.wordWrap() ? 'on' : 'off' });
    this.editor?.focus();
  }

  adjustFontSize(delta: number): void {
    if (!this.editor) {
      return;
    }
    this.fontSize.update((size) => Math.min(22, Math.max(11, size + delta)));
    this.editor.updateOptions({ fontSize: this.fontSize() });
    this.editor.focus();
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
    this.loading.set(true);
    this.editorError.set(null);
    this.syncState.set('loading');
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
        fontSize: this.fontSize(),
        lineHeight: 20,
        fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, 'DejaVu Sans Mono', monospace",
        cursorBlinking: 'blink',
        cursorStyle: 'line',
        cursorWidth: 2,
        editContext: false,
        readOnly: false,
        domReadOnly: false,
        lineNumbers: 'on',
        glyphMargin: true,
        folding: true,
        renderLineHighlight: 'all',
        occurrencesHighlight: 'singleFile',
        wordBasedSuggestions: 'currentDocument',
        matchBrackets: 'always',
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        tabSize: 2,
        wordWrap: this.wordWrap() ? 'on' : 'off',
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
      this.updateCursorStatus();
      this.editor.onDidChangeModelContent(() => {
        if (this.applyingFromStore || !this.editor) {
          return;
        }
        if (this.changeTimer !== null) {
          window.clearTimeout(this.changeTimer);
        }
        const text = this.editor.getValue();
        this.pendingLocalText = text;
        this.syncState.set('syncing');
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
        this.updateCursorStatus();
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
      this.syncState.set(this.errorCount() > 0 ? 'invalid' : 'synced');
      this.loading.set(false);
    } catch (error) {
      this.loading.set(false);
      this.syncState.set('unavailable');
      this.editorError.set(
        error instanceof Error ? `Could not start the DSL editor: ${error.message}` : 'Could not start the DSL editor.',
      );
      console.error('Monaco initialization failed', error);
    }
  }

  retryInitialization(): void {
    this.editor?.dispose();
    this.editor = null;
    this.monaco = null;
    void this.initialize();
  }

  private updateCursorStatus(): void {
    const position = this.editor?.getPosition();
    if (!position) {
      return;
    }
    this.cursorPosition.set({ line: position.lineNumber, column: position.column });
    this.cursorWord.set(
      this.editor?.getModel()?.getWordAtPosition(position)?.word ?? '',
    );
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
        endColumn: Math.max(
            diagnostic.column + 1,
            model.getLineMaxColumn(diagnostic.line),
        ),
      })),
    );
  }

  private updateSelectionDecoration(
    selection: DiagramSelection | null,
    sourceMap: DslSourceMap | undefined,
  ): void {
    if (!this.monaco || !this.editor || !this.decorations) {
      return;
    }
    const position = lineForSelection(selection, sourceMap);
    if (!position) {
      this.decorations.clear();
      return;
    }
    const { line } = position;
    this.decorations.set([
      {
        range: new this.monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: 'erd-selected-line',
        },
      },
    ]);
    this.lastDecoratedLine = line;
    // Keep the text column when an editor-originated selection is on this line.
    if (this.editor.getPosition()?.lineNumber !== line) {
      this.lastCursorLine = line;
      this.applyingCursorSelection = true;
      try {
        this.editor.setPosition({ lineNumber: line, column: position.column });
      } finally {
        this.applyingCursorSelection = false;
      }
      this.updateCursorStatus();
    }
    this.editor.revealLineInCenterIfOutsideViewport(line);
  }
}

function lineForSelection(
  selection: DiagramSelection | null,
  map: DslSourceMap | undefined,
): DslPosition | null {
  if (!selection || !map) {
    return null;
  }
  if (selection.kind === 'column') {
    return map.columns[selection.id] ?? map.tables[selection.tableId] ?? null;
  }
  const collection =
    selection.kind === 'table'
      ? map.tables
      : selection.kind === 'relationship'
        ? map.relationships
        : map.services;
  return collection[selection.id] ?? null;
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
