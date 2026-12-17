import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  Injector,
  OnDestroy,
  signal,
  ViewChild,
  ViewContainerRef,
} from '@angular/core';
import { DagreLayout } from '@antv/layout';
import {
  Export as X6Export,
  Graph,
  MiniMap,
  Transform,
  type Edge as X6Edge,
  type Node as X6Node,
} from '@antv/x6';
import { register } from '@antv/x6-angular-shape';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import type {
  CanvasAnnotation,
  DiagramDocumentDto,
  RelationshipDto,
  ServiceMeta,
  TableDto,
  ViewportDto,
} from '../../core/api/api.models';
import { DiagramStore, type DiagramSelection } from '../../state/diagram.store';
import { UiStore } from '../../state/ui.store';
import {
  databaseIdForTable,
  newRelationship,
  servicesOf,
  setLayout,
} from './diagram.commands';
import {
  canvasInteractions,
  normalizePortConnection,
} from './diagram-interactions';
import { nextCanvasZoom } from './diagram-zoom';
import { NameDialog, type NameDialogData, type NameDialogResult } from './name-dialog';
import { parseDsl, serializeDsl } from '../dsl/dsl-parser';
import {
  edgeSignature,
  isDuplicateConnection,
  portSignature,
  relationshipCardinalitySymbol,
  relationshipColor,
  relationshipRoutingConfig,
  relationshipStrokeDasharray,
  relationshipEdgeSpecs,
  relationshipLabel,
  type RelationshipEdgeSpec,
  type RelationshipVisibility,
} from './relationship-edges';
import {
  suggestRelationships,
  suggestionPreviewColor,
  suggestionToRelationship,
  type RelationshipSuggestion,
} from './relationship-suggestions';
import { RelationshipSuggestionsPanel } from './relationship-suggestions-panel';
import { registerSmartRelationshipRouter } from './relationship-router';
import { nodeDataSignature } from './node-data';
import { ServiceNode } from './service-node';
import { IconComponent } from '../../shared/ui/icon';
import { TableNode } from './table-node';

const TABLE_SHAPE = 'erd-table';
const SERVICE_SHAPE = 'erd-service';
const HEADER_HEIGHT = 34;
const ROW_HEIGHT = 26;

function nodeHeight(table: TableDto): number {
  return HEADER_HEIGHT + Math.max(table.columns.length, 1) * ROW_HEIGHT + 2;
}

type PortItem = {
  id: string;
  group: string;
  args: { x: number; y: number };
};

function portItems(table: TableDto): PortItem[] {
  return table.columns.flatMap((column, index) => {
    const y = HEADER_HEIGHT + index * ROW_HEIGHT + ROW_HEIGHT / 2;
    return [
      { id: `out-${column.id}`, group: 'out', args: { x: table.width, y } },
      { id: `in-${column.id}`, group: 'in', args: { x: 0, y } },
    ];
  });
}

const PORT_GROUPS = {
  out: {
    position: { name: 'absolute' },
    attrs: {
      circle: {
        r: 5,
        magnet: true,
        stroke: '#2563eb',
        fill: '#ffffff',
        strokeWidth: 1.75,
        cursor: 'crosshair',
      },
    },
    zIndex: 10,
  },
  in: {
    position: { name: 'absolute' },
    attrs: {
      circle: {
        r: 5,
        magnet: true,
        stroke: '#d97706',
        fill: '#ffffff',
        strokeWidth: 1.75,
        cursor: 'crosshair',
      },
    },
    zIndex: 10,
  },
};

function matches(table: TableDto, query: string): boolean {
  if (!query) {
    return false;
  }
  return (
    table.name.toLowerCase().includes(query) ||
    table.columns.some(
      (column) =>
        column.name.toLowerCase().includes(query) || column.dataType.toLowerCase().includes(query),
    )
  );
}

/**
 * X6 is a pure view of the canonical diagram document. Every table move,
 * relationship connection, selection and layout is reported to DiagramStore;
 * no graph-local history is used.
 */
@Component({
  selector: 'app-diagram-canvas',
  imports: [
    IconComponent,
    MatButtonModule,
    MatDividerModule,
    MatMenuModule,
    MatTooltipModule,
    RelationshipSuggestionsPanel,
  ],
  template: `
    <div class="canvas-topbar">
      <span class="canvas-name">{{ store.document()?.name ?? 'Untitled diagram' }}</span>
      <span class="spacer"></span>
      <button mat-button (click)="zoomOut()" [disabled]="!store.hasDocument()" matTooltip="Zoom out">
        <app-icon name="minus" [size]="15" />
      </button>
      <span class="zoom-percent">{{ zoomPercent() }}%</span>
      <button mat-button (click)="zoomIn()" [disabled]="!store.hasDocument()" matTooltip="Zoom in">
        <app-icon name="plus" [size]="15" />
      </button>
      <button mat-button (click)="fit()" [disabled]="!store.hasDocument()" matTooltip="Fit to screen">
        <app-icon name="scan" [size]="15" /> Fit
      </button>
      <button mat-button [matMenuTriggerFor]="layoutMenu" [disabled]="!store.hasDocument()">
        <app-icon name="list-tree" [size]="15" /> Layout
      </button>
      <button mat-button class="suggest-button" (click)="openRelationshipSuggestions()"
              [disabled]="!store.hasDocument()" [class.active]="suggestionsOpen()"
              matTooltip="Analyze the schema and suggest missing relationships">
        <app-icon name="sparkles" [size]="15" /> Suggest Relationships
      </button>
      <button mat-icon-button (click)="toggleFullscreen()"
              [matTooltip]="fullscreen ? 'Exit full screen' : 'Expand canvas to full screen'"
              [attr.aria-label]="fullscreen ? 'Exit full screen' : 'Expand canvas to full screen'">
        <app-icon [name]="fullscreen ? 'minimize-2' : 'maximize-2'" [size]="16" />
      </button>
      <button mat-icon-button (click)="ui.toggleRightSidebar()"
              [matTooltip]="ui.rightSidebarOpen() ? 'Hide properties panel to expand canvas' : 'Show properties panel'"
              [attr.aria-label]="ui.rightSidebarOpen() ? 'Hide properties panel' : 'Show properties panel'">
        <app-icon [name]="ui.rightSidebarOpen() ? 'panel-right-close' : 'panel-right-open'" [size]="16" />
      </button>
    </div>
    <mat-menu #layoutMenu="matMenu">
      <button mat-menu-item (click)="autoLayout()"><app-icon name="sparkles" [size]="15" /> Auto layout</button>
      <button mat-menu-item (click)="hierarchicalLayout()"><app-icon name="list-tree" [size]="15" /> Hierarchical layout</button>
      <button mat-menu-item (click)="groupByServiceLayout()"><app-icon name="layers" [size]="15" /> Group by service</button>
      <button mat-menu-item (click)="compactLayout()"><app-icon name="grid-3x3" [size]="15" /> Compact layout</button>
      <button mat-menu-item (click)="resetLayout()"><app-icon name="rotate-ccw" [size]="15" /> Reset layout</button>
    </mat-menu>
    <div
      #host
      class="x6-host"
      [class.connecting]="connectMode"
      [class.no-grid]="!ui.showGrid()"
      (wheel)="onWheel($event)"
    ></div>

    <div class="floating-toolbar" role="toolbar" aria-label="Canvas tools">
      <button mat-icon-button (click)="selectMode()" matTooltip="Select a relationship to move its path or drag a colored endpoint to a valid column port (V)" [class.active]="!panMode && !connectMode">
        <app-icon name="mouse-pointer-2" [size]="16" />
      </button>
      <button mat-icon-button (click)="togglePanMode()" matTooltip="Move / pan canvas (H)" [class.active]="panMode">
        <app-icon name="hand" [size]="16" />
      </button>
      <mat-divider />
      <button mat-icon-button (click)="addTable()" [disabled]="!store.hasDocument()" matTooltip="Add table">
        <app-icon name="table-2" [size]="16" />
      </button>
      <button mat-icon-button (click)="toggleConnectMode()" [disabled]="!store.hasDocument()"
              [class.active]="connectMode" [attr.aria-pressed]="connectMode"
              [matTooltip]="connectMode ? 'Cancel relationship — Esc' : 'Add relationship — drag between column ports'">
        <app-icon name="link-2" [size]="16" />
      </button>
      <button mat-icon-button (click)="addAnnotation()" [disabled]="!store.hasDocument()" matTooltip="Add text annotation">
        <app-icon name="type" [size]="16" />
      </button>
      <button mat-icon-button (click)="addServiceGroup()" [disabled]="!store.hasDocument()" matTooltip="Add service group">
        <app-icon name="layers" [size]="16" />
      </button>
      <button mat-icon-button (click)="openRelationshipSuggestions()" [disabled]="!store.hasDocument()"
              [class.active]="suggestionsOpen()" matTooltip="Suggest Relationships"
              aria-label="Suggest Relationships">
        <app-icon name="sparkles" [size]="16" />
      </button>
      <mat-divider />
      <button mat-icon-button (click)="deleteSelected()" [disabled]="!store.selection()" matTooltip="Delete selection (Delete)">
        <app-icon name="trash-2" [size]="16" />
      </button>
      <button mat-icon-button (click)="refreshCanvas()" [disabled]="!store.hasDocument()" matTooltip="Refresh canvas">
        <app-icon name="refresh-cw" [size]="16" />
      </button>
    </div>

    @if (connectMode) {
      <div class="connect-hint" role="status">
        Drag between a blue and an orange column port. Press Esc to cancel.
      </div>
    }
    @if (fullscreenError) {
      <div class="fullscreen-error" role="alert">{{ fullscreenError }}</div>
    }
    @if (suggestionsOpen()) {
      <app-relationship-suggestions-panel
        [suggestions]="suggestions()"
        [previewId]="previewedSuggestion()?.id ?? null"
        (preview)="previewSuggestion($event)"
        (accept)="acceptSuggestion($event)"
        (reject)="rejectSuggestion($event)"
        (acceptAll)="acceptAllSuggestions()"
        (dismiss)="closeRelationshipSuggestions()"
      />
    }
    <div #minimap class="minimap" [class.hidden]="!ui.showMinimap() || suggestionsOpen()"></div>
    <div #contextAnchor class="context-anchor" [style.left.px]="contextX" [style.top.px]="contextY"></div>
    <mat-menu #contextMenu="matMenu">
      <button mat-menu-item (click)="contextAction('table')"><app-icon name="table-2" [size]="15" /> Add table here</button>
      <button mat-menu-item (click)="contextAction('service')"><app-icon name="layers" [size]="15" /> Add service group here</button>
      <button mat-menu-item (click)="contextAction('annotation')"><app-icon name="type" [size]="15" /> Add annotation here</button>
      <mat-divider />
      <button mat-menu-item (click)="contextAction('focus')" [disabled]="!store.selection()"><app-icon name="scan" [size]="15" /> Focus selection</button>
      <button mat-menu-item (click)="contextAction('collapse')" [disabled]="contextSelection()?.kind !== 'service'"><app-icon name="chevron-up" [size]="15" /> Toggle group collapse</button>
      <button mat-menu-item (click)="contextAction('visibility')" [disabled]="contextSelection()?.kind !== 'service'"><app-icon name="eye-off" [size]="15" /> Toggle group visibility</button>
      <button mat-menu-item (click)="contextAction('delete')" [disabled]="!store.selection()" color="warn"><app-icon name="trash-2" [size]="15" /> Delete selection</button>
    </mat-menu>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      position: relative;
      overflow: hidden;
      background: transparent;
      color: var(--sf-text-secondary);
      font-family: 'Inter', 'Segoe UI', sans-serif;
    }
    .canvas-topbar {
      flex: 0 0 44px;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 0 12px;
      border-bottom: 1px solid var(--sf-border);
      background: rgb(255 255 255 / 96%);
      font-size: 12px;
      z-index: 3;
      box-shadow: 0 1px 0 rgb(15 23 42 / 3%);
    }
    .canvas-name {
      overflow: hidden;
      max-width: 240px;
      padding: 4px 10px;
      border: 1px solid color-mix(in srgb, var(--sf-blue) 18%, white);
      border-radius: 8px;
      background: var(--sf-blue-soft);
      color: #1e40af;
      font-weight: 600;
      letter-spacing: 0.01em;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .spacer { flex: 1; }
    .zoom-percent {
      min-width: 48px;
      text-align: center;
      color: var(--sf-text-muted);
      font-size: 11px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .canvas-topbar button {
      color: var(--sf-text-muted);
      font-size: 11px;
      font-weight: 600;
      min-width: 0;
      padding: 0 10px;
      border-radius: 8px;
      transition: background 150ms ease, color 150ms ease;
    }
    .canvas-topbar button:hover:not(:disabled) { background: var(--sf-surface-hover); color: var(--sf-text); }
    .canvas-topbar button:disabled { color: var(--sf-text-subtle); }
    .canvas-topbar .suggest-button {
      color: var(--sf-blue-hover);
      background: var(--sf-blue-soft);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sf-blue) 18%, transparent);
    }
    .canvas-topbar .suggest-button:hover:not(:disabled) {
      color: #1d4ed8;
      background: #dbeafe;
    }
    .canvas-topbar .suggest-button.active {
      color: #fff;
      background: var(--sf-blue-hover);
      box-shadow: 0 2px 8px rgb(37 99 235 / 24%);
    }
    .x6-host {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      background-color: var(--sf-canvas, #f4f7fb);
      background-image:
        radial-gradient(circle at 1px 1px, var(--sf-canvas-grid, #d7e0ed) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .x6-host.no-grid { background-image: none; }
    .floating-toolbar {
      position: absolute;
      top: 58px;
      left: 14px;
      z-index: 4;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px;
      border: 1px solid var(--sf-border);
      border-radius: 14px;
      background: rgb(255 255 255 / 96%);
      box-shadow: 0 12px 30px rgb(15 23 42 / 12%), 0 2px 6px rgb(15 23 42 / 6%);
    }
    .floating-toolbar button { color: var(--sf-text-muted); border-radius: 10px; transition: background 150ms ease, color 150ms ease; }
    .floating-toolbar button:hover:not(:disabled) { color: var(--sf-text); background: var(--sf-surface-hover); }
    .floating-toolbar button:disabled { color: var(--sf-text-subtle); }
    .floating-toolbar button.active {
      color: var(--sf-blue-hover);
      background: var(--sf-blue-soft);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sf-blue) 26%, transparent);
    }
    .floating-toolbar mat-divider { border-top-color: var(--sf-border); margin: 4px 6px; }
    .connect-hint {
      position: absolute;
      top: 58px;
      left: 62px;
      z-index: 4;
      padding: 8px 12px;
      border: 1px solid color-mix(in srgb, var(--sf-blue) 24%, white);
      border-radius: 10px;
      background: #fff;
      color: var(--sf-text-secondary);
      font-size: 11px;
      box-shadow: var(--sf-shadow-md);
    }
    .fullscreen-error {
      position: absolute;
      top: 52px;
      right: 12px;
      z-index: 5;
      padding: 6px 10px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: var(--sf-danger-soft);
      color: #b91c1c;
      font-size: 11px;
    }
    .minimap {
      position: absolute;
      right: 14px;
      bottom: 14px;
      z-index: 4;
      width: 190px;
      height: 120px;
      border: 1px solid var(--sf-border);
      border-radius: 12px;
      overflow: hidden;
      background: #fff;
      box-shadow: var(--sf-shadow-md);
    }
    .minimap.hidden { display: none; }
    .minimap ::ng-deep .x6-widget-minimap {
      background: transparent;
    }
    .minimap ::ng-deep .x6-widget-minimap .x6-graph {
      box-shadow: none;
    }
    .minimap ::ng-deep .x6-widget-minimap-viewport {
      border-color: var(--sf-blue);
      background: rgb(59 130 246 / 8%);
    }
    .minimap ::ng-deep .x6-widget-minimap-viewport-zoom {
      background: #fff;
      border-color: var(--sf-blue);
    }
    .context-anchor { position: absolute; width: 1px; height: 1px; pointer-events: none; }
    .x6-host ::ng-deep .x6-available-magnet {
      filter: drop-shadow(0 0 4px rgb(37 99 235 / 38%));
    }
    .x6-host ::ng-deep .x6-available-node {
      filter: drop-shadow(0 0 5px rgb(37 99 235 / 24%));
    }
    .x6-host ::ng-deep circle.x6-available-magnet {
      r: 7.5;
      stroke: var(--sf-blue-hover);
      stroke-width: 2.5;
      fill: #fff;
    }
    .x6-host ::ng-deep .x6-available-magnet.x6-magnet-adsorbed {
      r: 9;
      stroke: #16a34a;
      stroke-width: 3;
      fill: #ecfdf5;
      filter: drop-shadow(0 0 5px rgb(22 163 74 / 45%));
    }
    .x6-host ::ng-deep .x6-edge .x6-edge-wrap {
      stroke: transparent;
      stroke-width: 16;
      cursor: pointer;
      pointer-events: stroke;
    }
    .x6-host ::ng-deep .x6-edge-tool {
      cursor: grab;
    }
    .x6-host ::ng-deep .x6-edge-tool:active {
      cursor: grabbing;
    }
    .x6-host ::ng-deep .x6-edge-tool-segment {
      cursor: grab;
    }
    .x6-host ::ng-deep .x6-edge-tool-vertices circle {
      filter: drop-shadow(0 1px 2px rgb(15 23 42 / 22%));
    }
    @media (max-width: 900px) {
      .canvas-topbar .suggest-button { gap: 4px; padding: 0 8px; font-size: 10px; }
      .canvas-topbar { overflow-x: auto; }
    }
  `,
})
export class DiagramCanvas implements OnDestroy {
  @ViewChild('host', { static: true }) private readonly host!: ElementRef<HTMLDivElement>;
  @ViewChild('minimap') private readonly minimapHost?: ElementRef<HTMLDivElement>;
  @ViewChild('contextAnchor') private readonly contextAnchor!: ElementRef<HTMLDivElement>;
  @ViewChild('contextMenuTrigger') private readonly contextMenuTrigger?: MatMenuTrigger;

  readonly store = inject(DiagramStore);
  readonly ui = inject(UiStore);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly viewContainerRef = inject(ViewContainerRef);

  private graph: Graph | null = null;
  private minimap: MiniMap | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private suppressGraphEvents = false;
  private nodeDragInProgress = false;
  private nodeMovedDuringDrag = false;
  private draggedNodeId: string | null = null;
  private lastStructureSignature = '';
  private lastPositionsSignature = '';
  private lastEdgeSignature = '';
  private lastNodeDataSignature = '';
  private lastPortSignatures = new Map<string, string>();
  private lastHighlightKey = '';
  private toolsEdge: X6Edge | null = null;
  private previewEdgeId: string | null = null;
  private suppressVertexPersistCount = 0;
  private pendingVertexPersistEdgeId: string | null = null;
  private lastDocumentId = '';
  private tempEdgeSequence = 0;
  private readonly tempEdgeIds = new Set<string>();
  private viewCleanupScheduled = false;
  private readonly hovered = signal<string | null>(null);
  private readonly contextSelection = signal<DiagramSelection | null>(null);
  private readonly rejectedSuggestionIds = signal<ReadonlySet<string>>(new Set());

  readonly suggestionsOpen = signal(false);
  readonly previewedSuggestion = signal<RelationshipSuggestion | null>(null);
  readonly suggestions = computed<RelationshipSuggestion[]>(() => {
    const document = this.store.document();
    if (!document) {
      return [];
    }
    const rejected = this.rejectedSuggestionIds();
    return suggestRelationships(document).filter((suggestion) => !rejected.has(suggestion.id));
  });

  panMode = false;
  connectMode = false;
  readonly zoomPercent = signal(100);
  contextX = 0;
  contextY = 0;
  fullscreen = false;
  fullscreenError: string | null = null;

  private readonly sync = effect(() => {
    const document = this.store.document();
    const visibility = this.ui.relationshipVisibility();
    const selection = this.store.selection();
    const multiSelection = this.store.multiSelection();
    const hovered = this.hovered();
    const hiddenServices = this.ui.hiddenServiceIds();
    const query = this.ui.searchQuery();
    const grid = this.ui.showGrid();
    const preview = this.suggestionsOpen() ? this.previewedSuggestion() : null;
    if (this.graph && document) {
      this.reconcile(
        document,
        visibility,
        selection,
        multiSelection,
        hovered,
        hiddenServices,
        query,
        preview,
      );
      this.updateSelectedRelationshipTools();
      this.syncSuggestionPreview(preview);
      if (grid) {
        this.graph.grid.show();
      } else {
        this.graph.grid.hide();
      }
    }
  });

  constructor() {
    afterNextRender(() => this.initialize());
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.minimap?.dispose();
    this.minimap = null;
    this.graph?.dispose();
    this.graph = null;
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (this.dialog.openDialogs.length > 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable ||
        (typeof target.closest === 'function' && target.closest('.monaco-editor')))
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.store.redo();
      } else {
        this.store.undo();
      }
    } else if ((event.ctrlKey || event.metaKey) && key === 'y') {
      event.preventDefault();
      this.store.redo();
    } else if ((event.ctrlKey || event.metaKey) && key === 's') {
      event.preventDefault();
    } else if (key === 'escape') {
      if (this.suggestionsOpen()) {
        this.closeRelationshipSuggestions();
      }
      this.connectMode = false;
      this.panMode = false;
      this.togglePanning();
      this.cleanupTempEdges();
    } else if (key === 'v') {
      this.selectMode();
    } else if (key === 'h') {
      this.togglePanMode();
    } else if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      this.deleteSelected();
    }
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.fullscreen = document.fullscreenElement === this.canvasArea();
    this.resizeGraph();
  }

  @HostListener('document:erd-column-context', ['$event'])
  onColumnContext(event: Event): void {
    const detail = (event as CustomEvent<{
      tableId: string;
      columnId: string;
      event: MouseEvent;
    }>).detail;
    const selection: DiagramSelection = {
      kind: 'column',
      id: detail.columnId,
      tableId: detail.tableId,
    };
    this.store.select(selection);
    this.contextSelection.set(selection);
    this.openContextMenu(detail.event);
  }

  onWheel(event: WheelEvent): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      graph.zoom(event.deltaY > 0 ? 0.9 : 1.1);
    } else {
      graph.translateBy(-event.deltaX, -event.deltaY);
    }
    this.captureViewport();
  }

  /** Mouseup outside the X6 host (toolbar, menus, minimap) must also end a connection. */
  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    this.finishNodeDrag(this.graph);
    if (this.tempEdgeIds.size > 0) {
      queueMicrotask(() => this.cleanupTempEdges());
    }
  }

  selectMode(): void {
    this.connectMode = false;
    this.panMode = false;
    this.cleanupTempEdges();
    this.togglePanning();
    this.updateSelectedRelationshipTools();
  }

  togglePanMode(): void {
    this.panMode = !this.panMode;
    this.connectMode = false;
    this.cleanupTempEdges();
    this.togglePanning();
    this.updateSelectedRelationshipTools();
  }

  toggleConnectMode(): void {
    this.connectMode = !this.connectMode;
    this.panMode = false;
    this.cleanupTempEdges();
    this.togglePanning();
    this.updateSelectedRelationshipTools();
  }

  openRelationshipSuggestions(): void {
    if (this.suggestionsOpen()) {
      this.closeRelationshipSuggestions();
      return;
    }
    this.selectMode();
    this.rejectedSuggestionIds.set(new Set());
    this.previewedSuggestion.set(null);
    this.suggestionsOpen.set(true);
  }

  closeRelationshipSuggestions(): void {
    this.previewedSuggestion.set(null);
    this.suggestionsOpen.set(false);
  }

  previewSuggestion(id: string): void {
    if (this.previewedSuggestion()?.id === id) {
      this.previewedSuggestion.set(null);
      return;
    }
    const suggestion = this.suggestions().find((item) => item.id === id) ?? null;
    this.previewedSuggestion.set(suggestion);
  }

  rejectSuggestion(id: string): void {
    const rejected = new Set(this.rejectedSuggestionIds());
    rejected.add(id);
    this.rejectedSuggestionIds.set(rejected);
    if (this.previewedSuggestion()?.id === id) {
      this.previewedSuggestion.set(null);
    }
  }

  acceptSuggestion(id: string): void {
    const suggestion = this.suggestions().find((item) => item.id === id);
    if (!suggestion) {
      return;
    }
    if (this.previewedSuggestion()?.id === id) {
      this.previewedSuggestion.set(null);
    }
    this.store.addRelationship(
      suggestionToRelationship(suggestion),
      suggestion.kind === 'APPLICATION',
    );
  }

  acceptAllSuggestions(): void {
    const pending = [...this.suggestions()];
    if (pending.length === 0) {
      return;
    }
    this.previewedSuggestion.set(null);
    for (const suggestion of pending) {
      this.store.addRelationship(
        suggestionToRelationship(suggestion),
        suggestion.kind === 'APPLICATION',
      );
    }
  }

  async toggleFullscreen(): Promise<void> {
    const area = this.canvasArea();
    if (!area) {
      this.fullscreenError = 'Could not find the canvas to expand.';
      return;
    }
    this.fullscreenError = null;
    try {
      if (document.fullscreenElement === area) {
        await document.exitFullscreen();
      } else {
        await area.requestFullscreen();
      }
    } catch {
      this.fullscreenError = 'Full-screen mode is unavailable in this browser.';
    }
  }

  private canvasArea(): HTMLElement | null {
    return this.host.nativeElement.closest('.canvas-area');
  }

  private togglePanning(): void {
    if (!this.graph) {
      return;
    }
    if (this.panMode) {
      this.graph.enablePanning();
    } else {
      this.graph.disablePanning();
    }
  }

  addTable(): void {
    this.store.addTable(this.viewCenter().x, this.viewCenter().y);
  }

  addServiceGroup(): void {
    const center = this.viewCenter();
    this.store.addServiceGroup(center.x - 300, center.y - 150);
  }

  async addAnnotation(): Promise<void> {
    const data: NameDialogData = {
      title: 'Add annotation',
      submitLabel: 'Add annotation',
      nameLabel: 'Annotation text',
      initialName: 'Architecture note',
    };
    const result = await firstValueFrom(
      this.dialog.open(NameDialog, { data, width: '420px' }).afterClosed(),
    ) as NameDialogResult | undefined;
    if (result) {
      const center = this.viewCenter(this.contextX, this.contextY);
      this.store.addAnnotation(result.name, center.x, center.y);
    }
  }

  async autoLayout(): Promise<void> {
    await this.dagreLayout('LR');
  }

  async hierarchicalLayout(): Promise<void> {
    await this.dagreLayout('TB');
  }

  groupByServiceLayout(): void {
    const positions: Record<string, { x: number; y: number }> = {};
    servicesOf(this.store.document()!).forEach((service, serviceIndex) => {
      service.tableIds.forEach((tableId, tableIndex) => {
        positions[tableId] = {
          x: 80 + serviceIndex * 980 + (tableIndex % 3) * 320,
          y: 180 + Math.floor(tableIndex / 3) * 330,
        };
      });
    });
    this.store.setLayout(positions);
    this.fit();
  }

  compactLayout(): void {
    const positions: Record<string, { x: number; y: number }> = {};
    this.store.document()?.tables.forEach((table, index) => {
      positions[table.id] = { x: 60 + (index % 5) * 290, y: 120 + Math.floor(index / 5) * 280 };
    });
    this.store.setLayout(positions);
    this.fit();
  }

  resetLayout(): void {
    const document = this.store.document();
    if (!document) {
      return;
    }
    const fresh = parseDsl(document.canvas.dslText ?? serializeDsl(document), { base: document })
      .document;
    this.store.execute('Reset layout', (current) => ({
      ...current,
      tables: current.tables.map((table) => {
        const original = fresh.tables.find((item) => item.id === table.id);
        return original ? { ...table, x: original.x, y: original.y } : table;
      }),
      canvas: { ...current.canvas, services: fresh.canvas.services ?? [] },
    }));
    this.fit();
  }

  private async dagreLayout(rankdir: 'LR' | 'TB'): Promise<void> {
    const document = this.store.document();
    if (!document || document.tables.length === 0) {
      return;
    }
    const layout = new DagreLayout({
      type: 'dagre',
      rankdir,
      nodesep: 60,
      ranksep: 120,
    });
    await layout.execute({
      nodes: document.tables.map((table) => ({
        id: table.id,
        size: [table.width, nodeHeight(table)],
      })),
      edges: document.relationships.map((relationship) => ({
        id: relationship.id,
        source: relationship.sourceTableId,
        target: relationship.targetTableId,
      })),
    });
    const positions: Record<string, { x: number; y: number }> = {};
    layout.forEachNode((node) => {
      positions[node.id] = { x: node.x, y: node.y };
    });
    this.store.setLayout(positions);
    this.fit();
  }

  fit(): void {
    if (this.graph) {
      this.graph.zoomToFit({ padding: 40, maxScale: 1 });
      this.updateZoomLabel();
      this.store.updateViewport({
        x: this.graph.translate().tx,
        y: this.graph.translate().ty,
        zoom: this.graph.zoom(),
      });
    }
  }

  async exportDiagram(format: 'PNG' | 'SVG' | 'PDF'): Promise<void> {
    const graph = this.graph;
    if (!graph) {
      throw new Error('The diagram canvas is not ready');
    }
    const name = this.fileName();
    if (format === 'SVG') {
      const svg = await graph.toSVGAsync({ preserveDimensions: true, copyStyles: true });
      this.downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${name}.svg`);
      return;
    }
    const dataUri = await graph.toPNGAsync({
      preserveDimensions: true,
      copyStyles: true,
      backgroundColor: '#f7faff',
      ratio: 2,
    });
    if (format === 'PNG') {
      this.downloadDataUri(dataUri, `${name}.png`);
      return;
    }
    const { jsPDF } = await import('jspdf');
    const image = new Image();
    image.src = dataUri;
    await new Promise<void>((resolve) => {
      if (image.complete) {
        resolve();
      } else {
        image.onload = () => resolve();
        image.onerror = () => resolve();
      }
    });
    const width = image.naturalWidth || 1600;
    const height = image.naturalHeight || 900;
    const orientation = width >= height ? 'landscape' : 'portrait';
    const pdf = new jsPDF({ orientation, unit: 'pt', format: [width, height] });
    pdf.addImage(dataUri, 'PNG', 0, 0, width, height);
    pdf.save(`${name}.pdf`);
  }

  private fileName(): string {
    return (this.store.document()?.name ?? 'diagram')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'diagram';
  }

  private downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = globalThis.document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private downloadDataUri(dataUri: string, fileName: string): void {
    const anchor = globalThis.document.createElement('a');
    anchor.href = dataUri;
    anchor.download = fileName;
    anchor.click();
  }

  zoomIn(): void {
    if (this.graph) {
      this.graph.zoomTo(nextCanvasZoom(this.graph.zoom(), 'in'));
    }
    this.updateZoomLabel();
    this.captureViewport();
  }

  zoomOut(): void {
    if (this.graph) {
      this.graph.zoomTo(nextCanvasZoom(this.graph.zoom(), 'out'));
    }
    this.updateZoomLabel();
    this.captureViewport();
  }

  refreshCanvas(): void {
    const graph = this.graph;
    const document = this.store.document();
    if (!graph || !document) {
      return;
    }
    this.cleanupStrayEdges(graph, document, true);
    this.lastStructureSignature = '';
    this.lastNodeDataSignature = '';
    this.toolsEdge = null;
    this.reconcile(
      document,
      this.ui.relationshipVisibility(),
      this.store.selection(),
      this.store.multiSelection(),
      this.hovered(),
      this.ui.hiddenServiceIds(),
      this.ui.searchQuery(),
      this.suggestionsOpen() ? this.previewedSuggestion() : null,
    );
    this.updateSelectedRelationshipTools();
  }

  deleteSelected(): void {
    const selection = this.store.selection();
    if (!selection) {
      return;
    }
    if (selection.kind === 'table') {
      this.store.deleteTable(selection.id);
    } else if (selection.kind === 'column') {
      this.store.deleteColumn(selection.tableId, selection.id);
    } else if (selection.kind === 'service') {
      this.store.deleteServiceGroup(selection.id);
    } else if (selection.kind === 'annotation') {
      this.store.deleteAnnotation(selection.id);
    } else {
      this.store.deleteRelationship(selection.id);
    }
  }

  private viewCenter(clientX?: number, clientY?: number): { x: number; y: number } {
    const graph = this.graph;
    if (!graph) {
      return { x: 80, y: 80 };
    }
    if (clientX !== undefined && clientY !== undefined) {
      const point = graph.clientToLocal(clientX, clientY);
      return { x: point.x, y: point.y };
    }
    const host = this.host.nativeElement;
    const point = graph.clientToLocal(
      host.getBoundingClientRect().left + host.clientWidth / 2,
      host.getBoundingClientRect().top + host.clientHeight / 2,
    );
    return { x: point.x, y: point.y };
  }

  private initialize(): void {
    if (this.graph) {
      return;
    }
    registerSmartRelationshipRouter();
    const angularInjector = Injector.create({
      providers: [{ provide: ViewContainerRef, useValue: this.viewContainerRef }],
      parent: this.injector,
    });
    register({
      shape: TABLE_SHAPE,
      injector: angularInjector,
      content: TableNode,
      width: 260,
      height: 60,
      ports: { groups: PORT_GROUPS, items: [] },
    });
    register({
      shape: SERVICE_SHAPE,
      injector: angularInjector,
      content: ServiceNode,
      width: 600,
      height: 320,
    });

    const graph: Graph = new Graph({
      container: this.host.nativeElement,
      width: this.host.nativeElement.clientWidth || 900,
      height: this.host.nativeElement.clientHeight || 600,
      background: { color: 'transparent' },
      grid: {
        size: 24,
        visible: true,
        type: 'dot',
        args: { color: 'rgba(100, 116, 139, 0.14)', thickness: 1 },
      },
      interacting: () => canvasInteractions(this.connectMode),
      highlighting: {
        default: {
          name: 'stroke',
          args: {
            padding: 3,
            attrs: { stroke: '#2563eb', 'stroke-width': 2.5 },
          },
        },
        nodeAvailable: {
          name: 'className',
          args: { className: 'x6-available-node' },
        },
        magnetAvailable: {
          name: 'className',
          args: { className: 'x6-available-magnet' },
        },
        magnetAdsorbed: {
          name: 'className',
          args: { className: 'x6-magnet-adsorbed' },
        },
      },
      connecting: {
        snap: { radius: 24 },
        allowBlank: false,
        allowLoop: true,
        allowNode: false,
        allowEdge: false,
        allowPort: true,
        allowMulti: 'withPort',
        highlight: true,
        ...relationshipRoutingConfig('smart'),
        validateConnection: (args) => this.validateConnection(args),
        validateEdge: ({ edge }: { edge: X6Edge }) => {
          return !!normalizePortConnection(
            edge.getSourceCellId(),
            edge.getSourcePortId(),
            edge.getTargetCellId(),
            edge.getTargetPortId(),
          );
        },
        createEdge: (args): X6Edge => {
          const edge = graph.createEdge({
            id: `temp-edge-${++this.tempEdgeSequence}`,
            shape: 'edge',
            source: {
              cell: args.sourceCell.id,
              port: args.sourceMagnet.getAttribute('port') ?? undefined,
            },
            attrs: { line: { stroke: '#2563eb', strokeWidth: 2, strokeDasharray: '6 4' } },
            zIndex: 1,
          });
          this.tempEdgeIds.add(edge.id);
          return edge;
        },
      },
    });
    this.graph = graph;
    graph.use(new X6Export());
    graph.use(new Transform({
      resizing: {
        enabled: (node) => !!node.getData<{ serviceId?: string }>()?.serviceId,
        minWidth: 320,
        minHeight: 140,
        maxWidth: 2400,
        maxHeight: 1800,
      },
    }));
    graph.disablePanning();

    if (this.minimapHost?.nativeElement) {
      this.minimap = new MiniMap({
        container: this.minimapHost.nativeElement,
        width: 188,
        height: 118,
        padding: 8,
      });
      graph.use(this.minimap);
    }

    graph.on('node:moved', ({ node }: { node: X6Node }) => {
      if (this.suppressGraphEvents) {
        return;
      }
      const data = node.getData<{ serviceId?: string; annotationId?: string }>();
      const position = node.position();
      const x = Math.round(position.x / 10) * 10;
      const y = Math.round(position.y / 10) * 10;
      if (x !== position.x || y !== position.y) {
        node.position(x, y);
      }
      if (data.serviceId) {
        this.store.moveServiceGroup(data.serviceId, x, y);
      } else if (!data.annotationId) {
        this.store.moveTable(node.id, x, y);
      }
      this.draggedNodeId = null;
      this.nodeDragInProgress = false;
      this.nodeMovedDuringDrag = false;
    });
    graph.on('node:resized', ({ node }: { node: X6Node }) => {
      if (this.suppressGraphEvents) {
        return;
      }
      const serviceId = node.getData<{ serviceId?: string }>()?.serviceId;
      if (!serviceId) {
        return;
      }
      const position = node.position();
      const size = node.size();
      this.store.updateServiceGroup(serviceId, {
        x: Math.round(position.x),
        y: Math.round(position.y),
        width: Math.round(size.width),
        height: Math.round(size.height),
        autoSize: false,
      });
    });
    graph.on('node:click', ({ node, e }: { node: X6Node; e: MouseEvent }) => {
      this.blurActiveField();
      const data = node.getData<{ serviceId?: string; annotationId?: string }>();
      const selection: DiagramSelection = data.serviceId
        ? { kind: 'service', id: data.serviceId }
        : data.annotationId
          ? { kind: 'annotation', id: data.annotationId }
          : { kind: 'table', id: node.id };
      if (e.shiftKey) {
        this.store.toggleSelection(selection);
      } else {
        this.store.select(selection);
      }
    });
    graph.on('node:dblclick', ({ node }: { node: X6Node }) => {
      const data = node.getData<{ serviceId?: string }>();
      this.store.focus(
        data.serviceId ? { kind: 'service', id: data.serviceId } : { kind: 'table', id: node.id },
      );
    });
    graph.on('edge:click', ({ edge }: { edge: X6Edge }) => {
      if (edge.id === this.previewEdgeId) {
        return;
      }
      this.blurActiveField();
      this.store.select({ kind: 'relationship', id: edge.id });
      this.ui.openRightSidebar();
      this.updateSelectedRelationshipTools();
    });
    graph.on('edge:dblclick', ({ edge }: { edge: X6Edge }) => {
      this.store.focus({ kind: 'relationship', id: edge.id });
    });
    graph.on('blank:click', () => {
      this.blurActiveField();
      this.store.select(null);
      this.updateSelectedRelationshipTools();
    });
    graph.on('node:mouseenter', ({ node }: { node: X6Node }) => this.hovered.set(node.id));
    graph.on('node:mouseleave', () => this.hovered.set(null));
    graph.on('edge:mouseenter', ({ edge }: { edge: X6Edge }) => this.hovered.set(edge.id));
    graph.on('edge:mouseleave', () => this.hovered.set(null));
    graph.on('node:contextmenu', ({ node, e }: { node: X6Node; e: MouseEvent }) => {
      e.preventDefault();
      const data = node.getData<{ serviceId?: string; annotationId?: string }>();
      const selection: DiagramSelection = data.serviceId
        ? { kind: 'service', id: data.serviceId }
        : data.annotationId
          ? { kind: 'annotation', id: data.annotationId }
          : { kind: 'table', id: node.id };
      this.contextSelection.set(selection);
      this.store.select(selection);
      this.openContextMenu(e);
    });
    graph.on('edge:contextmenu', ({ edge, e }: { edge: X6Edge; e: MouseEvent }) => {
      e.preventDefault();
      this.contextSelection.set({ kind: 'relationship', id: edge.id });
      this.store.select({ kind: 'relationship', id: edge.id });
      this.ui.openRightSidebar();
      this.updateSelectedRelationshipTools();
      this.openContextMenu(e);
    });
    graph.on('blank:contextmenu', ({ e }: { e: MouseEvent }) => {
      e.preventDefault();
      this.contextSelection.set(null);
      this.store.select(null);
      this.openContextMenu(e);
    });
    graph.on(
      'edge:connected',
      ({ edge, isNew }: { edge: X6Edge; isNew: boolean }) => this.onEdgeConnected({ edge, isNew }),
    );

    const cleanupAfterDrag = (rebuildRoutes = false): void => {
      requestAnimationFrame(() => {
        const current = this.store.document();
        if (current) {
          this.cleanupStrayEdges(graph, current, rebuildRoutes);
        }
      });
    };
    graph.on('node:mousedown', ({ node }: { node: X6Node }) => {
      this.nodeDragInProgress = true;
      this.nodeMovedDuringDrag = false;
      this.draggedNodeId = node.id;
    });
    // X6 emits `node:moving` continuously while dragging and `node:moved` only
    // after the pointer is released. Track the gesture from `node:moving` so the
    // drag-end cleanup is not skipped.
    graph.on('node:moving', ({ node }: { node: X6Node }) => {
      if (this.nodeDragInProgress && node.id === this.draggedNodeId) {
        this.nodeMovedDuringDrag = true;
      }
    });
    graph.on('blank:mouseup', () => {
      this.finishNodeDrag(graph);
      if (this.pendingVertexPersistEdgeId) {
        const pending = graph.getCellById(this.pendingVertexPersistEdgeId);
        if (pending?.isEdge()) {
          const edgeId = this.pendingVertexPersistEdgeId;
          this.pendingVertexPersistEdgeId = null;
          this.persistEdgeVertices(pending as X6Edge);
        } else {
          this.pendingVertexPersistEdgeId = null;
        }
      }
      cleanupAfterDrag();
    });
    graph.on('node:mouseup', () => this.finishNodeDrag(graph));
    // Persist bend/segment edits once at the end of the gesture to avoid
    // flooding history and to never capture transient endpoint drags.
    graph.on('edge:mouseup', ({ edge }: { edge: X6Edge }) => {
      if (this.pendingVertexPersistEdgeId === edge.id) {
        this.pendingVertexPersistEdgeId = null;
        this.persistEdgeVertices(edge);
      } else {
        // If an endpoint drag ended in an invalid/transient state, restore the
        // canonical edge instead of leaving a displaced arrow behind.
        this.restoreEdgeIfEndpointsMismatch(edge);
      }
      cleanupAfterDrag();
    });
    graph.on('edge:removed', ({ edge }: { edge: X6Edge }) => {
      this.tempEdgeIds.delete(edge.id);
    });
    graph.on('scale', () => {
      this.updateZoomLabel();
      this.captureViewport();
    });
    graph.on('translate', () => this.captureViewport());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeGraph());
      const resizeTarget = this.canvasArea();
      if (resizeTarget) {
        this.resizeObserver.observe(resizeTarget);
      }
    }
    requestAnimationFrame(() => this.resizeGraph());

    const document = this.store.document();
    if (document) {
      this.lastStructureSignature = '';
      this.lastNodeDataSignature = '';
      this.reconcile(
        document,
        this.ui.relationshipVisibility(),
        this.store.selection(),
        this.store.multiSelection(),
        this.hovered(),
        this.ui.hiddenServiceIds(),
        this.ui.searchQuery(),
        this.suggestionsOpen() ? this.previewedSuggestion() : null,
      );
    }
  }

  private openContextMenu(event?: MouseEvent): void {
    if (!event || !this.contextAnchor?.nativeElement || !this.contextMenuTrigger) {
      return;
    }
    const root = this.host.nativeElement.getBoundingClientRect();
    this.contextX = event.clientX - root.left;
    this.contextY = event.clientY - root.top;
    queueMicrotask(() => this.contextMenuTrigger?.openMenu());
  }

  contextAction(action: string): void {
    const selection = this.contextSelection();
    if (action === 'table') {
      const point = this.viewCenter(this.contextX, this.contextY);
      this.store.addTable(point.x, point.y);
    } else if (action === 'service') {
      const point = this.viewCenter(this.contextX, this.contextY);
      this.store.addServiceGroup(point.x - 300, point.y - 150);
    } else if (action === 'annotation') {
      void this.addAnnotation();
    } else if (action === 'focus' && selection) {
      this.store.focus(selection);
    } else if (action === 'collapse' && selection?.kind === 'service') {
      this.store.toggleServiceGroup(selection.id);
    } else if (action === 'visibility' && selection?.kind === 'service') {
      this.ui.toggleServiceVisibility(selection.id);
    } else if (action === 'delete') {
      this.deleteSelected();
    }
  }

  private blurActiveField(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) {
      active.blur();
    }
  }

  private validateConnection(args: {
    edge?: X6Edge | null;
    sourcePort?: string | null;
    targetPort?: string | null;
    sourceCell?: { id: string } | null;
    targetCell?: { id: string } | null;
  }): boolean {
    const document = this.store.document();
    if (!document || !args.sourceCell || !args.targetCell) {
      return false;
    }
    const connection = normalizePortConnection(
      args.sourceCell.id,
      args.sourcePort,
      args.targetCell.id,
      args.targetPort,
    );
    if (!connection) {
      return false;
    }
    const source = document.tables.find((table) => table.id === connection.sourceTableId);
    const target = document.tables.find((table) => table.id === connection.targetTableId);
    if (
      !source ||
      !target ||
      !source.columns.some((column) => column.id === connection.sourceColumnId) ||
      !target.columns.some((column) => column.id === connection.targetColumnId)
    ) {
      return false;
    }
    const kind = this.relationshipKindForConnection(document, connection);
    return !isDuplicateConnection(
      document,
      connection.sourceTableId,
      connection.sourceColumnId,
      connection.targetTableId,
      connection.targetColumnId,
      kind,
      args.edge?.id,
    );
  }

  private persistEdgeVertices(edge: X6Edge): void {
    if (
      this.suppressGraphEvents ||
      this.tempEdgeIds.has(edge.id) ||
      edge.id === this.previewEdgeId
    ) {
      return;
    }
    if (this.suppressVertexPersistCount > 0) {
      this.suppressVertexPersistCount -= 1;
      return;
    }
    const document = this.store.document();
    if (!document) {
      return;
    }
    const relationship = document.relationships.find((item) => item.id === edge.id);
    if (!relationship) {
      return;
    }
    // Ignore transient states (e.g. arrowhead drag) where the edge endpoints no
    // longer match the canonical relationship. Persisting those vertices causes
    // displaced/broken routes after reconnect.
    const source = edge.getSource() as { cell?: string; port?: string };
    const target = edge.getTarget() as { cell?: string; port?: string };
    if (
      source.cell !== relationship.sourceTableId ||
      source.port !== `out-${relationship.sourceColumnId}` ||
      target.cell !== relationship.targetTableId ||
      target.port !== `in-${relationship.targetColumnId}`
    ) {
      return;
    }
    const current = document.canvas.relationshipMeta?.[edge.id]?.routeVertices ?? [];
    const vertices = edge.getVertices().map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
    if (
      current.length === vertices.length &&
      current.every((vertex, index) => vertex.x === vertices[index].x && vertex.y === vertices[index].y)
    ) {
      return;
    }
    this.store.updateRelationshipRoute(edge.id, vertices);
  }

  private updateSelectedRelationshipTools(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const selection = this.store.selection();
    const selectedCell =
      selection?.kind === 'relationship' ? graph.getCellById(selection.id) : null;
    const selectedEdge =
      selectedCell?.isEdge() ? (selectedCell as X6Edge) : null;
    if (this.toolsEdge && this.toolsEdge !== selectedEdge) {
      if (graph.getCellById(this.toolsEdge.id) === this.toolsEdge) {
        this.toolsEdge.removeTools();
      }
      this.toolsEdge = null;
    }
    if (!selectedEdge) {
      return;
    }
    if (selectedEdge === this.toolsEdge && selectedEdge.hasTools()) {
      return;
    }
    if (selectedEdge.hasTools()) {
      selectedEdge.removeTools();
    }
    selectedEdge.addTools([
      {
        name: 'vertices',
        args: {
          stopPropagation: false,
          attrs: {
            r: 6,
            fill: '#ffffff',
            stroke: '#2563eb',
            'stroke-width': 2,
            cursor: 'move',
          },
          onChanged: ({ edge }: { edge: X6Edge }) => {
            this.pendingVertexPersistEdgeId = edge.id;
          },
        },
      },
      {
        name: 'segments',
        args: {
          threshold: 30,
          attrs: {
            stroke: '#94a3b8',
            'stroke-width': 2,
            'stroke-dasharray': '3 3',
            cursor: 'crosshair',
          },
          onChanged: ({ edge }: { edge: X6Edge }) => {
            this.pendingVertexPersistEdgeId = edge.id;
          },
        },
      },
      {
        name: 'source-arrowhead',
        args: {
          attrs: {
            d: 'M 0 0 m -7 0 a 7 7 0 1 0 14 0 a 7 7 0 1 0 -14 0',
            fill: '#fff',
            stroke: '#2563eb',
            'stroke-width': 3,
            cursor: 'grab',
          },
        },
      },
      {
        name: 'target-arrowhead',
        args: {
          attrs: {
            d: 'M 0 0 m -7 0 a 7 7 0 1 0 14 0 a 7 7 0 1 0 -14 0',
            fill: '#fff',
            stroke: '#d97706',
            'stroke-width': 3,
            cursor: 'grab',
          },
        },
      },
    ]);
    this.toolsEdge = selectedEdge;
  }

  private onEdgeConnected({ edge, isNew }: { edge: X6Edge; isNew: boolean }): void {
    const graph = this.graph;
    const document = this.store.document();
    if (!graph || !document) {
      return;
    }
    this.pendingVertexPersistEdgeId = null;
    const connection = normalizePortConnection(
      edge.getSourceCellId(),
      edge.getSourcePortId(),
      edge.getTargetCellId(),
      edge.getTargetPortId(),
    );

    // A new edge only exists while the user is drawing a connection. Never
    // treat a reconnected canonical edge as a second relationship.
    if (this.tempEdgeIds.has(edge.id)) {
      this.tempEdgeIds.delete(edge.id);
      edge.remove();
      if (connection && isNew) {
        const kind = this.relationshipKindForConnection(document, connection);
        const topologyManaged = kind === 'APPLICATION';
        this.store.addRelationship(
          newRelationship(
            connection.sourceTableId,
            connection.sourceColumnId,
            connection.targetTableId,
            connection.targetColumnId,
            kind,
          ),
          topologyManaged,
        );
      }
      return;
    }

    const current = document.relationships.find((relationship) => relationship.id === edge.id);
    if (!current) {
      edge.remove();
      return;
    }
    if (
      !connection ||
      isDuplicateConnection(
        document,
        connection.sourceTableId,
        connection.sourceColumnId,
        connection.targetTableId,
        connection.targetColumnId,
        current.kind,
        current.id,
      )
    ) {
      this.suppressVertexPersistCount = 3;
      this.restoreEdgeFromCanonical(graph, current.id);
      return;
    }
    // Reconnecting an existing endpoint edits the one canonical relationship;
    // it does not create a new id or a second edge. Endpoint changes clear
    // persisted bend points so the fresh route reconnects cleanly.
    const endpointsChanged =
      connection.sourceTableId !== current.sourceTableId ||
      connection.sourceColumnId !== current.sourceColumnId ||
      connection.targetTableId !== current.targetTableId ||
      connection.targetColumnId !== current.targetColumnId;
    this.suppressVertexPersistCount = 3;
    if (endpointsChanged) {
      // Drop stale manual vertices immediately; the router will recompute a
      // clean path for the new endpoint position.
      edge.setVertices([]);
    }
    this.store.updateRelationship(current.id, {
      sourceTableId: connection.sourceTableId,
      sourceColumnId: connection.sourceColumnId,
      targetTableId: connection.targetTableId,
      targetColumnId: connection.targetColumnId,
    });
  }

  private relationshipKindForConnection(
    document: DiagramDocumentDto,
    connection: {
      sourceTableId: string;
      targetTableId: string;
    },
  ): 'DATABASE' | 'APPLICATION' {
    return databaseIdForTable(document, connection.sourceTableId) ===
      databaseIdForTable(document, connection.targetTableId)
      ? 'DATABASE'
      : 'APPLICATION';
  }

  private reconcile(
    document: DiagramDocumentDto,
    visibility: RelationshipVisibility,
    selection: DiagramSelection | null,
    multiSelection: string[],
    hovered: string | null,
    hiddenServices: string[],
    query: string,
    preview: RelationshipSuggestion | null = null,
  ): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const services = document.canvas.services ?? [];
    const tableMeta = document.canvas.tableMeta ?? {};
    const documentChanged = document.id !== this.lastDocumentId;
    if (documentChanged) {
      // A different document must not inherit cached signatures or ports.
      this.cleanupTempEdges();
      this.lastStructureSignature = '';
      this.lastEdgeSignature = '';
      this.lastPositionsSignature = '';
      this.lastNodeDataSignature = '';
      this.lastPortSignatures.clear();
    }

    // Positions, relationships and relationship metadata are deliberately excluded.
    // X6 keeps edge endpoints attached to their node/handle views, so node moves
    // propagate to every connected edge without rebuilding the edge cells.
    // Only node/port structure belongs here.
    const structure = JSON.stringify({
      tables: document.tables.map((table) => ({
        id: table.id,
        name: table.name,
        width: table.width,
        columns: table.columns.map((column) => ({
          id: column.id,
          name: column.name,
          dataType: column.dataType,
          primaryKey: column.primaryKey,
        })),
      })),
      // Service bounds change whenever a member table moves; only semantic
      // service fields belong in the structural signature.
      services: services.map((service) => ({
        id: service.id,
        name: service.name,
        color: service.color,
        icon: service.icon,
        collapsed: service.collapsed,
        metadata: service.metadata,
        tableIds: service.tableIds,
      })),
      tableMeta,
      columnMeta: document.canvas.columnMeta ?? {},
      annotations: document.canvas.annotations ?? [],
      visibility,
      hiddenServices,
    });
    // Non-structural column metadata changes (flags, defaults, comments, type
    // args, order) only need fresh TableNode inputs, not a cell rebuild.
    const nodeData = nodeDataSignature(document);
    const positions = JSON.stringify({
      tables: document.tables.map((table) => [table.id, table.x, table.y]),
      services: services.map((service) => [
        service.id,
        service.x,
        service.y,
        service.width,
        service.height,
      ]),
      annotations: (document.canvas.annotations ?? []).map((annotation) => [
        annotation.id,
        annotation.x,
        annotation.y,
      ]),
    });
    const specs = relationshipEdgeSpecs(document, visibility, hiddenServices);
    const edgesKey = edgeSignature(specs);
    const highlightKey = JSON.stringify({
      selection,
      multiSelection,
      hovered,
      query,
      preview: preview
        ? {
            id: preview.id,
            sourceTableId: preview.sourceTableId,
            sourceColumnId: preview.sourceColumnId,
            targetTableId: preview.targetTableId,
            targetColumnId: preview.targetColumnId,
            manyToMany: preview.manyToMany,
            kind: preview.kind,
          }
        : null,
    });
    const structureChanged = documentChanged || structure !== this.lastStructureSignature;
    const nodeDataChanged = nodeData !== this.lastNodeDataSignature;
    const edgesChanged = edgesKey !== this.lastEdgeSignature;
    const positionsChanged = positions !== this.lastPositionsSignature;

    this.suppressGraphEvents = true;
    try {
      if (structureChanged) {
        this.cleanupTempEdges();
        this.rebuildCells(graph, document, specs, hiddenServices);
        this.lastStructureSignature = structure;
        this.lastEdgeSignature = edgesKey;
        this.lastPositionsSignature = positions;
      } else {
        if (edgesChanged) {
          this.cleanupTempEdges();
          this.reconcileEdges(graph, specs);
          this.lastEdgeSignature = edgesKey;
        }
        if (positionsChanged) {
          this.updatePositions(graph, document, hiddenServices);
          this.lastPositionsSignature = positions;
        }
      }
      if (
        highlightKey !== this.lastHighlightKey ||
        structureChanged ||
        edgesChanged ||
        nodeDataChanged ||
        positionsChanged
      ) {
        this.updateHighlights(graph, document, selection, multiSelection, hovered, query, preview);
      }
      if (documentChanged) {
        this.applyViewport(graph, document.canvas.viewport);
        this.lastDocumentId = document.id;
      }
      this.lastHighlightKey = highlightKey;
      this.lastNodeDataSignature = nodeData;
    } finally {
      this.suppressGraphEvents = false;
    }
  }

  private rebuildCells(
    graph: Graph,
    document: DiagramDocumentDto,
    specs: RelationshipEdgeSpec[],
    hiddenServices: string[],
  ): void {
    const services = servicesOf(document);
    const hidden = new Set(hiddenServices);
    const tableMeta = document.canvas.tableMeta ?? {};
    const serviceOfTable = (tableId: string, fallback: string | null = null): string | null =>
      tableMeta[tableId]?.serviceId ?? fallback;
    const visibleTables = document.tables.filter((table) => {
      const serviceId = serviceOfTable(table.id, table.serviceId ?? null);
      return !serviceId || !hidden.has(serviceId);
    });
    const visibleTableIds = new Set(visibleTables.map((table) => table.id));
    const annotations = document.canvas.annotations ?? [];
    const validIds = new Set<string>([
      ...visibleTableIds,
      ...specs.map((spec) => spec.id),
      ...services.filter((service) => !hidden.has(service.id)).map((service) => service.id),
      ...annotations.map((annotation) => annotation.id),
      ...(this.previewEdgeId && graph.getCellById(this.previewEdgeId)
        ? [this.previewEdgeId]
        : []),
    ]);

    for (const cell of [...graph.getCells()]) {
      if (!validIds.has(cell.id)) {
        cell.remove();
        if (cell.isNode()) {
          this.lastPortSignatures.delete(cell.id);
        }
      }
    }

    const serviceNameById = new Map(services.map((service) => [service.id, service.name]));
    const columnMeta = document.canvas.columnMeta ?? {};

    for (const service of services) {
      if (hidden.has(service.id)) {
        continue;
      }
      const data = {
        serviceId: service.id,
        ngArguments: { service, selected: false },
      };
      const cell = graph.getCellById(service.id);
      if (!cell) {
        graph.addNode({
          id: service.id,
          shape: SERVICE_SHAPE,
          x: service.x,
          y: service.y,
          width: service.width,
          height: service.height,
          zIndex: 0,
          data,
        });
      } else {
        const node = cell as X6Node;
        node.position(service.x, service.y);
        node.size(service.width, service.height);
        node.setData(data, { overwrite: true });
      }
    }

    for (const table of visibleTables) {
      const meta = tableMeta[table.id] ?? null;
      const serviceId = serviceOfTable(table.id, table.serviceId ?? null);
      const data = {
        tableId: table.id,
        ngArguments: {
          table,
          selected: false,
          meta,
          columnMeta,
          highlightedColumns: [],
          matched: false,
          related: false,
          serviceName: serviceId ? serviceNameById.get(serviceId) ?? null : null,
        },
      };
      const existing = graph.getCellById(table.id);
      if (!existing) {
        graph.addNode({
          id: table.id,
          shape: TABLE_SHAPE,
          x: table.x,
          y: table.y,
          width: table.width,
          height: nodeHeight(table),
          zIndex: 2,
          data,
          ports: { groups: PORT_GROUPS, items: portItems(table) },
        });
        this.lastPortSignatures.set(table.id, portSignature(table));
        continue;
      }
      const node = existing as X6Node;
      if (node.position().x !== table.x || node.position().y !== table.y) {
        node.position(table.x, table.y);
      }
      if (node.size().width !== table.width || node.size().height !== nodeHeight(table)) {
        node.size(table.width, nodeHeight(table));
      }
      node.setData(data, { overwrite: true });
      // Only touch ports when columns/width actually changed. Removing ports on a
      // plain table move detaches in-flight edges and produces ghost paths.
      const signature = portSignature(table);
      if (this.lastPortSignatures.get(table.id) !== signature) {
        const existingPorts = node.getPorts().map((port) => port.id).filter(Boolean) as string[];
        if (existingPorts.length > 0) {
          node.removePorts(existingPorts);
        }
        node.addPorts(portItems(table));
        this.lastPortSignatures.set(table.id, signature);
      }
    }

    for (const annotation of annotations) {
      const existing = graph.getCellById(annotation.id);
      if (existing) {
        existing.remove();
      }
      graph.addNode({
        id: annotation.id,
        shape: 'rect',
        x: annotation.x,
        y: annotation.y,
        width: 220,
        height: 54,
        zIndex: 3,
        movable: false,
        attrs: {
          body: {
            fill: '#fffbeb',
            stroke: '#d97706',
            strokeWidth: 1,
            rx: 8,
            ry: 8,
          },
          label: {
            text: annotation.text,
            fill: '#78350f',
            fontSize: 11,
            textWrap: { width: 200, ellipsis: true },
          },
        },
        data: { annotationId: annotation.id },
      });
    }

    this.reconcileEdges(graph, specs);
  }

  /** Position-only updates leave ports and edges untouched; X6 moves endpoints itself. */
  private updatePositions(
    graph: Graph,
    document: DiagramDocumentDto,
    hiddenServices: string[],
  ): void {
    const hidden = new Set(hiddenServices);
    const tableMeta = document.canvas.tableMeta ?? {};
    const activelyDragged = (id: string): boolean =>
      this.nodeDragInProgress && this.draggedNodeId === id;
    for (const table of document.tables) {
      // The canonical document is committed on drag end; syncing the old
      // position mid-gesture would fight X6's live drag and snap the table back.
      if (activelyDragged(table.id)) {
        continue;
      }
      const serviceId = tableMeta[table.id]?.serviceId ?? table.serviceId ?? null;
      if (serviceId && hidden.has(serviceId)) {
        continue;
      }
      const cell = graph.getCellById(table.id);
      if (cell?.isNode() && (cell.position().x !== table.x || cell.position().y !== table.y)) {
        cell.position(table.x, table.y);
      }
    }
    for (const service of servicesOf(document)) {
      if (hidden.has(service.id) || activelyDragged(service.id)) {
        continue;
      }
      const cell = graph.getCellById(service.id);
      if (!cell?.isNode()) {
        continue;
      }
      if (cell.position().x !== service.x || cell.position().y !== service.y) {
        cell.position(service.x, service.y);
      }
      if (cell.size().width !== service.width || cell.size().height !== service.height) {
        cell.size(service.width, service.height);
      }
    }
    for (const annotation of document.canvas.annotations ?? []) {
      if (activelyDragged(annotation.id)) {
        continue;
      }
      const cell = graph.getCellById(annotation.id);
      if (
        cell?.isNode() &&
        (cell.position().x !== annotation.x || cell.position().y !== annotation.y)
      ) {
        cell.position(annotation.x, annotation.y);
      }
    }
  }

  /**
   * Applies the canonical edge spec in place. Existing edge cells are never
   * removed/re-added: X6 recalculates every path from the live node and handle
   * positions, and doing a same-id remove/add leaves the previous SVG view
   * orphaned in the stage (the ghost line seen while dragging).
   */
  private reconcileEdges(
    graph: Graph,
    specs: RelationshipEdgeSpec[],
  ): void {
    const desired = new Map(specs.map((spec) => [spec.id, spec]));
    for (const edge of [...graph.getEdges()]) {
      if (edge.id === this.previewEdgeId) {
        continue;
      }
      if (!desired.has(edge.id) && !this.tempEdgeIds.has(edge.id)) {
        edge.remove();
      }
    }
    for (const spec of specs) {
      const existing = graph.getCellById(spec.id);
      if (existing?.isEdge()) {
        this.applyEdgeSpec(existing as X6Edge, spec);
        continue;
      }
      existing?.remove();
      graph.addEdge({
        id: spec.id,
        shape: 'edge',
        source: { cell: spec.sourceTableId, port: `out-${spec.sourceColumnId}` },
        target: { cell: spec.targetTableId, port: `in-${spec.targetColumnId}` },
        vertices: spec.vertices,
        ...relationshipRoutingConfig(spec.routeStyle),
        zIndex: 1,
        attrs: this.edgeAttrs(spec),
        labels: this.edgeLabels(spec),
      });
    }
    this.scheduleViewCleanup(graph);
  }

  /** Restores an edge after a rejected or invalid endpoint drag. */
  private restoreEdgeFromCanonical(graph: Graph, relationshipId: string): void {
    const document = this.store.document();
    if (!document) {
      return;
    }
    const spec = relationshipEdgeSpecs(
      document,
      this.ui.relationshipVisibility(),
      this.ui.hiddenServiceIds(),
    ).find((candidate) => candidate.id === relationshipId);
    const edge = graph.getCellById(relationshipId);
    if (!spec || !edge?.isEdge()) {
      edge?.remove();
      return;
    }
    this.applyEdgeSpec(edge as X6Edge, spec);
  }

  private restoreEdgeIfEndpointsMismatch(edge: X6Edge): void {
    if (this.suppressGraphEvents || this.tempEdgeIds.has(edge.id) || edge.id === this.previewEdgeId) {
      return;
    }
    const document = this.store.document();
    if (!document) {
      return;
    }
    const relationship = document.relationships.find((item) => item.id === edge.id);
    if (!relationship || !this.graph) {
      return;
    }
    const source = edge.getSource() as { cell?: string; port?: string };
    const target = edge.getTarget() as { cell?: string; port?: string };
    const matches =
      source.cell === relationship.sourceTableId &&
      source.port === `out-${relationship.sourceColumnId}` &&
      target.cell === relationship.targetTableId &&
      target.port === `in-${relationship.targetColumnId}`;
    if (!matches) {
      this.suppressVertexPersistCount = 2;
      this.restoreEdgeFromCanonical(this.graph, relationship.id);
    }
  }

  private applyEdgeSpec(edge: X6Edge, spec: RelationshipEdgeSpec): void {
    const routing = relationshipRoutingConfig(spec.routeStyle);
    const source = { cell: spec.sourceTableId, port: `out-${spec.sourceColumnId}` };
    const target = { cell: spec.targetTableId, port: `in-${spec.targetColumnId}` };
    const currentSource = edge.getSource() as { cell?: string; port?: string };
    const currentTarget = edge.getTarget() as { cell?: string; port?: string };
    if (currentSource.cell !== source.cell || currentSource.port !== source.port) {
      edge.setSource(source);
    }
    if (currentTarget.cell !== target.cell || currentTarget.port !== target.port) {
      edge.setTarget(target);
    }
    const currentVertices = edge.getVertices();
    if (
      currentVertices.length !== spec.vertices.length ||
      currentVertices.some(
        (vertex, index) =>
          vertex.x !== spec.vertices[index].x || vertex.y !== spec.vertices[index].y,
      )
    ) {
      edge.setVertices(spec.vertices);
    }
    const currentRouter = edge.getRouter() as { name?: string; args?: Record<string, unknown> } | undefined;
    if (
      currentRouter?.name !== routing.router.name ||
      JSON.stringify(currentRouter?.args ?? {}) !== JSON.stringify(routing.router.args ?? {})
    ) {
      edge.setRouter(routing.router.name, routing.router.args);
    }
    const currentConnector = edge.getConnector() as { name?: string; args?: Record<string, unknown> } | undefined;
    if (
      currentConnector?.name !== routing.connector.name ||
      JSON.stringify(currentConnector?.args ?? {}) !== JSON.stringify(routing.connector.args ?? {})
    ) {
      edge.setConnector(routing.connector.name, routing.connector.args);
    }
    edge.setAttrs(this.edgeAttrs(spec));
    edge.setLabels(this.edgeLabels(spec));
  }

  private edgeLineAttrs(spec: RelationshipEdgeSpec) {
    return {
      stroke: spec.color,
      strokeWidth: 2,
      strokeDasharray: relationshipStrokeDasharray(spec.kind),
      targetMarker: { name: 'block', args: { width: 9, height: 9 } },
      cursor: 'pointer',
      pointerEvents: 'stroke',
    };
  }

  private edgeAttrs(spec: RelationshipEdgeSpec) {
    return {
      line: this.edgeLineAttrs(spec),
      wrap: {
        stroke: 'transparent',
        strokeWidth: 16,
        cursor: 'grab',
        pointerEvents: 'stroke',
      },
    };
  }

  private edgeLabels(spec: RelationshipEdgeSpec) {
    return [
      {
        attrs: {
          text: {
            text: spec.label,
            fill: spec.color,
            fontSize: 11,
            fontWeight: 700,
          },
          rect: { fill: '#ffffff', stroke: spec.color, rx: 4, ry: 4 },
        },
      },
    ];
  }

  private updateHighlights(
    graph: Graph,
    document: DiagramDocumentDto,
    selection: DiagramSelection | null,
    multiSelection: string[],
    hovered: string | null,
    query: string,
    preview: RelationshipSuggestion | null = null,
  ): void {
    const focusedRelationship =
      (selection?.kind === 'relationship'
        ? document.relationships.find((item) => item.id === selection.id)
        : null) ??
      (hovered
        ? document.relationships.find((item) => item.id === hovered) ?? null
        : null);
    const focusedTableId =
      selection?.kind === 'table'
        ? selection.id
        : selection?.kind === 'column'
          ? selection.tableId
          : hovered && document.tables.some((table) => table.id === hovered)
            ? hovered
            : null;
    const relatedTables = new Set<string>();
    const highlightedColumns = new Set<string>();
    if (focusedRelationship) {
      relatedTables.add(focusedRelationship.sourceTableId);
      relatedTables.add(focusedRelationship.targetTableId);
      highlightedColumns.add(focusedRelationship.sourceColumnId);
      highlightedColumns.add(focusedRelationship.targetColumnId);
    }
    if (focusedTableId) {
      relatedTables.add(focusedTableId);
      for (const item of document.relationships) {
        if (item.sourceTableId === focusedTableId || item.targetTableId === focusedTableId) {
          highlightedColumns.add(item.sourceColumnId);
          highlightedColumns.add(item.targetColumnId);
        }
      }
    }

    const columnMeta = document.canvas.columnMeta ?? {};
    const tableMeta = document.canvas.tableMeta ?? {};
    const services = servicesOf(document);
    const serviceNameById = new Map(services.map((service) => [service.id, service.name]));

    for (const table of document.tables) {
      const cell = graph.getCellById(table.id);
      if (!cell || !cell.isNode()) {
        continue;
      }
      const selected =
        selection?.id === table.id ||
        multiSelection.includes(table.id) ||
        (selection?.kind === 'column' && selection.tableId === table.id);
      const isPreviewSource = preview?.sourceTableId === table.id;
      const isPreviewTarget = preview?.targetTableId === table.id;
      const previewRole = isPreviewSource && isPreviewTarget
        ? 'both'
        : isPreviewSource
          ? 'source'
          : isPreviewTarget
            ? 'target'
            : null;
      const previewColumns = preview
        ? [
            ...(isPreviewSource ? [preview.sourceColumnId] : []),
            ...(isPreviewTarget ? [preview.targetColumnId] : []),
          ]
        : [];
      const data = cell.getData<{ ngArguments: Record<string, unknown> }>();
      cell.setData(
        {
          ...data,
          ngArguments: {
            table,
            selected,
            meta: tableMeta[table.id] ?? null,
            columnMeta,
            highlightedColumns: [...highlightedColumns],
            matched: matches(table, query),
            related: relatedTables.has(table.id) || !!previewRole,
            previewRole,
            previewColumns,
            previewColor: preview ? suggestionPreviewColor(preview) : null,
            serviceName: tableMeta[table.id]?.serviceId
              ? serviceNameById.get(tableMeta[table.id].serviceId!) ?? null
              : null,
          },
        },
        { overwrite: true },
      );
    }
    for (const service of services) {
      const cell = graph.getCellById(service.id);
      if (!cell || !cell.isNode()) {
        continue;
      }
      const data = cell.getData<{ ngArguments: Record<string, unknown>; serviceId: string }>();
      cell.setData(
        {
          ...data,
          ngArguments: {
            ...data.ngArguments,
            service,
            selected: selection?.kind === 'service' && selection.id === service.id,
          },
        },
        { overwrite: true },
      );
    }
    for (const relationship of document.relationships) {
      const edge = graph.getCellById(relationship.id);
      if (!edge || !edge.isEdge()) {
        continue;
      }
      const highlighted =
        (focusedRelationship?.id === relationship.id) ||
        (focusedTableId !== null &&
          (relationship.sourceTableId === focusedTableId ||
            relationship.targetTableId === focusedTableId));
      const warning = document.canvas.relationshipMeta?.[relationship.id]?.warning ?? null;
      (edge as X6Edge).setAttrs({
        line: {
          stroke: relationshipColor(relationship),
          strokeWidth: highlighted ? 3.5 : 2,
          strokeDasharray: relationshipStrokeDasharray(relationship.kind),
          targetMarker: { name: 'block', args: { width: 9, height: 9 } },
          cursor: 'pointer',
          pointerEvents: 'stroke',
          opacity: focusedRelationship && !highlighted ? 0.55 : 1,
        },
      });
      (edge as X6Edge).setLabels([
        {
          attrs: {
            text: {
              text: relationshipLabel(relationship, warning),
              fill: relationshipColor(relationship),
              fontSize: 11,
              fontWeight: 700,
            },
            rect: { fill: '#ffffff', stroke: relationshipColor(relationship), rx: 4, ry: 4 },
          },
        },
      ]);
    }
  }

  private syncSuggestionPreview(suggestion: RelationshipSuggestion | null): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const removePreview = (): void => {
      if (this.previewEdgeId) {
        graph.getCellById(this.previewEdgeId)?.remove();
        this.previewEdgeId = null;
      }
    };
    if (!suggestion) {
      removePreview();
      return;
    }
    const document = this.store.document();
    const sourceTable = document?.tables.find((table) => table.id === suggestion.sourceTableId);
    const targetTable = document?.tables.find((table) => table.id === suggestion.targetTableId);
    const sourceColumn = sourceTable?.columns.find((column) => column.id === suggestion.sourceColumnId);
    const targetColumn = targetTable?.columns.find((column) => column.id === suggestion.targetColumnId);
    if (!sourceTable || !targetTable || !sourceColumn || !targetColumn) {
      removePreview();
      return;
    }
    const edgeId = `suggestion-preview:${suggestion.sourceTableId}:${suggestion.sourceColumnId}:${suggestion.targetTableId}:${suggestion.targetColumnId}`;
    if (this.previewEdgeId && this.previewEdgeId !== edgeId) {
      graph.getCellById(this.previewEdgeId)?.remove();
      this.previewEdgeId = null;
    }
    const color = suggestionPreviewColor(suggestion);
    const label = `${relationshipCardinalitySymbol(suggestion.cardinality)} · Preview`;
    const attrs = {
      line: {
        stroke: color,
        strokeWidth: 2.5,
        strokeDasharray: '7 5',
        targetMarker: { name: 'block', args: { width: 9, height: 9 } },
        pointerEvents: 'none',
      },
      wrap: {
        stroke: 'transparent',
        strokeWidth: 18,
        pointerEvents: 'none',
      },
    };
    const labels = [
      {
        attrs: {
          text: {
            text: label,
            fill: color,
            fontSize: 11,
            fontWeight: 700,
          },
          rect: {
            fill: '#ffffff',
            stroke: color,
            strokeDasharray: '4 3',
            rx: 4,
            ry: 4,
          },
        },
      },
    ];
    const existing = graph.getCellById(edgeId);
    if (existing?.isEdge()) {
      existing.setAttrs(attrs);
      existing.setLabels(labels);
      this.previewEdgeId = edgeId;
      return;
    }
    graph.addEdge({
      id: edgeId,
      shape: 'edge',
      source: { cell: sourceTable.id, port: `out-${sourceColumn.id}` },
      target: { cell: targetTable.id, port: `in-${targetColumn.id}` },
      ...relationshipRoutingConfig('smart'),
      zIndex: 5,
      attrs,
      labels,
      data: { suggestionPreview: true },
    });
    this.previewEdgeId = edgeId;
  }

  private applyViewport(graph: Graph, viewport: ViewportDto): void {
    graph.zoomTo(viewport.zoom || 1);
    graph.translate(viewport.x || 0, viewport.y || 0);
    this.updateZoomLabel();
  }

  private updateZoomLabel(): void {
    if (this.graph) {
      this.zoomPercent.set(Math.round(this.graph.zoom() * 100));
    }
  }

  private captureViewport(): void {
    if (this.suppressGraphEvents || !this.graph) {
      return;
    }
    this.store.updateViewport({
      x: this.graph.translate().tx,
      y: this.graph.translate().ty,
      zoom: this.graph.zoom(),
    });
  }

  private resizeGraph(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const host = this.host.nativeElement;
    const resizeTarget = this.canvasArea();
    if (!resizeTarget) {
      return;
    }
    const targetRect = resizeTarget.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const width = resizeTarget.clientWidth;
    const height = targetRect.bottom - hostRect.top;
    if (width > 0 && height > 0) {
      graph.resize(width, height);
    }
  }

  private cleanupTempEdges(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    for (const edgeId of [...this.tempEdgeIds]) {
      graph.getCellById(edgeId)?.remove();
      this.tempEdgeIds.delete(edgeId);
    }
  }

  private finishNodeDrag(graph: Graph | null): void {
    if (!this.nodeDragInProgress) {
      return;
    }
    const moved = this.nodeMovedDuringDrag;
    this.nodeDragInProgress = false;
    this.nodeMovedDuringDrag = false;
    this.draggedNodeId = null;
    if (moved && graph && this.graph === graph) {
      this.scheduleViewCleanup(graph);
    }
  }

  /**
   * X6 keeps a renderer-side view per cell. Removing and re-adding a cell with
   * the same id in the same tick can leave the previous SVG group attached to
   * the stage (a ghost edge with an old path and label). This removes any view
   * element that is no longer the renderer's current view for its cell, while
   * leaving the live node/edge views untouched.
   */
  private removeOrphanedCellViews(graph: Graph): void {
    const stage = graph.view.stage;
    const current = new Set<Element>();
    for (const cell of graph.getCells()) {
      const container = graph.findViewByCell(cell)?.container;
      if (container) {
        current.add(container);
      }
    }
    for (const element of [...stage.querySelectorAll('.x6-cell[data-cell-id]')]) {
      if (!current.has(element)) {
        element.remove();
      }
    }
  }

  private scheduleViewCleanup(graph: Graph): void {
    if (this.viewCleanupScheduled) {
      return;
    }
    this.viewCleanupScheduled = true;
    requestAnimationFrame(() => {
      this.viewCleanupScheduled = false;
      if (this.graph === graph) {
        this.removeOrphanedCellViews(graph);
      }
    });
  }

  private cleanupStrayEdges(
    graph: Graph,
    document: DiagramDocumentDto,
    rebuildCanvas = false,
  ): void {
    this.cleanupTempEdges();
    const specs = relationshipEdgeSpecs(
      document,
      this.ui.relationshipVisibility(),
      this.ui.hiddenServiceIds(),
    );
    if (rebuildCanvas) {
      const previousSuppressGraphEvents = this.suppressGraphEvents;
      this.suppressGraphEvents = true;
      try {
        graph.clearCells();
        this.lastPortSignatures.clear();
        this.rebuildCells(graph, document, specs, this.ui.hiddenServiceIds());
        this.updateHighlights(
          graph,
          document,
          this.store.selection(),
          this.store.multiSelection(),
          this.hovered(),
          this.ui.searchQuery(),
          this.suggestionsOpen() ? this.previewedSuggestion() : null,
        );
      } finally {
        this.suppressGraphEvents = previousSuppressGraphEvents;
      }
      this.scheduleViewCleanup(graph);
      return;
    }

    const validIds = new Set(specs.map((spec) => spec.id));
    for (const edge of [...graph.getEdges()]) {
      if (edge.id === this.previewEdgeId) {
        continue;
      }
      if (!validIds.has(edge.id) && !this.tempEdgeIds.has(edge.id)) {
        edge.remove();
      }
    }
    // Restore any canonical edge that an invalid drag or view-only removal dropped.
    // The canonical id stays the same; only the X6 view is repaired.
    this.reconcileEdges(graph, specs);
    this.scheduleViewCleanup(graph);
  }
}
