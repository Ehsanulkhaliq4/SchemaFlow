import {
  afterNextRender,
  Component,
  effect,
  ElementRef,
  HostListener,
  inject,
  Injector,
  OnDestroy,
  ViewChild,
  ViewContainerRef,
} from '@angular/core';
import { DagreLayout } from '@antv/layout';
import { Graph, type Edge as X6Edge, type Node as X6Node } from '@antv/x6';
import { register } from '@antv/x6-angular-shape';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type {
  DiagramDocumentDto,
  RelationshipDto,
  TableDto,
  ViewportDto,
} from '../../core/api/api.models';
import { DiagramStore, type DiagramSelection } from '../../state/diagram.store';
import { UiStore } from '../../state/ui.store';
import { newRelationship, setLayout } from './diagram.commands';
import { TableNode } from './table-node';

const TABLE_SHAPE = 'erd-table';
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

function columnFromPort(portId: string | null | undefined, prefix: string): string | null {
  return portId?.startsWith(prefix) ? portId.slice(prefix.length) : null;
}

const PORT_GROUPS = {
  out: {
    position: { name: 'absolute' },
    attrs: {
      circle: {
        r: 5,
        magnet: true,
        stroke: '#3f51b5',
        fill: '#ffffff',
        strokeWidth: 1.5,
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
        stroke: '#f59e0b',
        fill: '#ffffff',
        strokeWidth: 1.5,
        cursor: 'crosshair',
      },
    },
    zIndex: 10,
  },
};

/**
 * X6 is a pure view of the canonical diagram document. Every table move,
 * relationship connection, selection and layout is reported to DiagramStore;
 * no graph-local history is used.
 */
@Component({
  selector: 'app-diagram-canvas',
  imports: [MatButtonModule, MatDividerModule, MatIconModule, MatTooltipModule],
  template: `
    <div class="canvas-toolbar">
      <button mat-button (click)="addTable()" [disabled]="!store.hasDocument()">
        <mat-icon>table_chart</mat-icon> Add table
      </button>
      <button mat-button (click)="autoLayout()" [disabled]="!store.hasDocument()">
        <mat-icon>account_tree</mat-icon> Auto layout
      </button>
      <button mat-button (click)="fit()" [disabled]="!store.hasDocument()">
        <mat-icon>fit_screen</mat-icon> Fit
      </button>
      <mat-divider vertical />
      <button mat-button (click)="deleteSelected()" [disabled]="!store.selection()"
              matTooltip="Delete selected table, column or relationship">
        <mat-icon>delete</mat-icon> Delete
      </button>
      <button mat-button (click)="refreshCanvas()" [disabled]="!store.hasDocument()"
              matTooltip="Refresh canvas from saved diagram state (removes stray lines)">
        <mat-icon>refresh</mat-icon> Refresh
      </button>
      <span class="toolbar-spacer"></span>
      <span class="canvas-hint">Drag a column port to another column port to connect</span>
    </div>
    <div #host class="x6-host" (wheel)="onWheel($event)"></div>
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
      background: #fbfcff;
    }

    .canvas-toolbar {
      flex: 0 0 40px;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-bottom: 1px solid #dfe5f0;
      background: #ffffff;
      font-size: 12px;
      z-index: 2;
    }

    .canvas-toolbar button {
      font-size: 12px;
      min-width: 0;
      padding: 0 10px;
    }

    .toolbar-spacer {
      flex: 1;
    }

    .canvas-hint {
      color: #8592a8;
      white-space: nowrap;
    }

    .x6-host {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      background-image: radial-gradient(#d5dce9 1px, transparent 1px);
      background-size: 20px 20px;
    }
  `,
})
export class DiagramCanvas implements OnDestroy {
  @ViewChild('host', { static: true }) private readonly host!: ElementRef<HTMLDivElement>;

  readonly store = inject(DiagramStore);
  private readonly ui = inject(UiStore);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly viewContainerRef = inject(ViewContainerRef);

  private graph: Graph | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private suppressGraphEvents = false;
  private lastSignature = '';
  private lastSelectionKey = '';
  private lastDocumentId = '';
  private tempEdgeSequence = 0;
  private readonly tempEdgeIds = new Set<string>();

  private readonly sync = effect(() => {
    const document = this.store.document();
    const visibility = this.ui.relationshipVisibility();
    const selection = this.store.selection();
    if (this.graph && document) {
      this.reconcile(document, visibility, selection);
    }
  });

  constructor() {
    afterNextRender(() => this.initialize());
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.graph?.dispose();
    this.graph = null;
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (this.dialog.openDialogs.length > 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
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
    } else if (key === 'escape') {
      this.cleanupTempEdges();
    } else if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      this.deleteSelected();
    }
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

  addTable(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const zoom = Math.max(graph.zoom(), 0.1);
    const translation = graph.translate();
    const x = -translation.tx / zoom + 80;
    const y = -translation.ty / zoom + 80;
    this.store.addTable(x, y);
  }

  async autoLayout(): Promise<void> {
    const document = this.store.document();
    if (!document || document.tables.length === 0) {
      return;
    }
    const layout = new DagreLayout({
      type: 'dagre',
      rankdir: 'LR',
      nodesep: 60,
      ranksep: 120,
    });
    const data = {
      nodes: document.tables.map((table) => ({ id: table.id, size: [table.width, nodeHeight(table)] })),
      edges: document.relationships.map((relationship) => ({
        id: relationship.id,
        source: relationship.sourceTableId,
        target: relationship.targetTableId,
      })),
    };
    await layout.execute(data);
    const positions: Record<string, { x: number; y: number }> = {};
    layout.forEachNode((node) => {
      positions[node.id] = { x: node.x, y: node.y };
    });
    this.store.execute('Auto layout', (current) => setLayout(current, positions));
    this.fit();
  }

  fit(): void {
    if (this.graph) {
      this.graph.zoomToFit({ padding: 40, maxScale: 1 });
      this.store.updateViewport({
        x: this.graph.translate().tx,
        y: this.graph.translate().ty,
        zoom: this.graph.zoom(),
      });
    }
  }

  refreshCanvas(): void {
    const graph = this.graph;
    const document = this.store.document();
    if (!graph || !document) {
      return;
    }
    this.cleanupStrayEdges(graph, document);
    this.lastSignature = '';
    this.reconcile(document, this.ui.relationshipVisibility(), this.store.selection());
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

  private cleanupStrayEdges(graph: Graph, document: DiagramDocumentDto): void {
    this.cleanupTempEdges();
    const validIds = new Set(document.relationships.map((relationship) => relationship.id));
    for (const edge of [...graph.getEdges()]) {
      if (!validIds.has(edge.id)) {
        edge.remove();
      }
    }
  }

  private resizeGraph(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const host = this.host.nativeElement;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width > 0 && height > 0) {
      graph.resize(width, height);
    }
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
    } else {
      this.store.deleteRelationship(selection.id);
    }
  }

  private initialize(): void {
    if (this.graph) {
      return;
    }
    register({
      shape: TABLE_SHAPE,
      injector: Injector.create({
        providers: [{ provide: ViewContainerRef, useValue: this.viewContainerRef }],
        parent: this.injector,
      }),
      content: TableNode,
      width: 260,
      height: 60,
      ports: { groups: PORT_GROUPS, items: [] },
    });

    const graph: Graph = new Graph({
      container: this.host.nativeElement,
      width: this.host.nativeElement.clientWidth || 900,
      height: this.host.nativeElement.clientHeight || 600,
      background: { color: 'transparent' },
      grid: { visible: true, type: 'dot', args: { color: '#d5dce9', thickness: 1 } },
      interacting: { nodeMovable: true, edgeMovable: true },
      connecting: {
        snap: { radius: 24 },
        allowBlank: false,
        allowLoop: false,
        allowNode: false,
        allowEdge: false,
        allowPort: true,
        allowMulti: false,
        highlight: true,
        router: { name: 'manhattan', args: { padding: 20 } },
        connector: { name: 'rounded', args: { radius: 8 } },
        validateConnection: (args) => this.validateConnection(args),
        validateEdge: ({ edge }: { edge: X6Edge }) => {
          const sourceTableId = edge.getSourceCellId();
          const targetTableId = edge.getTargetCellId();
          const sourceColumnId = columnFromPort(edge.getSourcePortId(), 'out-');
          const targetColumnId = columnFromPort(edge.getTargetPortId(), 'in-');
          return (
            !!sourceTableId &&
            !!targetTableId &&
            sourceTableId !== targetTableId &&
            !!sourceColumnId &&
            !!targetColumnId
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
            attrs: { line: { stroke: '#3f51b5', strokeWidth: 2 } },
            zIndex: 1,
          });
          this.tempEdgeIds.add(edge.id);
          return edge;
        },
      },
    });
    this.graph = graph;

    // X6 3.x's official plugin packages are unusable (3.0.0 ships no JS and
    // 2.x peers target X6 2.x). Core events provide the required behaviour:
    // store-backed selection, 10px snapping, wheel pan/zoom and keyboard edits.
    graph.on('node:moved', ({ node }: { node: X6Node }) => {
      if (this.suppressGraphEvents) {
        return;
      }
      const position = node.position();
      const x = Math.round(position.x / 10) * 10;
      const y = Math.round(position.y / 10) * 10;
      if (x !== position.x || y !== position.y) {
        node.position(x, y);
      }
      this.store.moveTable(node.id, x, y);
    });
    graph.on('node:click', ({ node }: { node: X6Node }) => {
      this.blurActiveField();
      this.store.select({ kind: 'table', id: node.id });
    });
    graph.on('edge:click', ({ edge }: { edge: X6Edge }) => {
      this.blurActiveField();
      this.store.select({ kind: 'relationship', id: edge.id });
    });
    graph.on('blank:click', () => {
      this.blurActiveField();
      this.store.select(null);
    });
    graph.on('edge:connected', ({ edge }: { edge: X6Edge }) => this.onEdgeConnected(edge));
    // X6 delegates a port drag's mouseup to the source node view, not to the
    // target under the pointer. Clean up after every possible mouseup target so
    // cancelled/invalid connections never leave a visible temporary edge.
    const cleanupAfterDrag = (): void => {
      queueMicrotask(() => {
        const document = this.store.document();
        if (document) {
          this.cleanupStrayEdges(graph, document);
        }
      });
    };
    graph.on('blank:mouseup', cleanupAfterDrag);
    graph.on('node:mouseup', cleanupAfterDrag);
    graph.on('edge:mouseup', cleanupAfterDrag);
    graph.on('edge:removed', ({ edge }: { edge: X6Edge }) => {
      this.tempEdgeIds.delete(edge.id);
    });
    graph.on('scale', () => this.captureViewport());
    graph.on('translate', () => this.captureViewport());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeGraph());
      this.resizeObserver.observe(this.host.nativeElement);
    }
    // Ensure the graph fills the host once layout is fully settled.
    requestAnimationFrame(() => this.resizeGraph());

    const document = this.store.document();
    if (document) {
      this.lastSignature = '';
      this.reconcile(document, this.ui.relationshipVisibility(), this.store.selection());
    }
  }

  private blurActiveField(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) {
      active.blur();
    }
  }

  private validateConnection(args: {
    sourcePort?: string | null;
    targetPort?: string | null;
    sourceCell?: { id: string } | null;
    targetCell?: { id: string } | null;
  }): boolean {
    const document = this.store.document();
    if (!document || !args.sourceCell || !args.targetCell || args.sourceCell.id === args.targetCell.id) {
      return false;
    }
    const sourceColumnId = columnFromPort(args.sourcePort, 'out-');
    const targetColumnId = columnFromPort(args.targetPort, 'in-');
    if (!sourceColumnId || !targetColumnId) {
      return false;
    }
    const source = document.tables.find((table) => table.id === args.sourceCell?.id);
    const target = document.tables.find((table) => table.id === args.targetCell?.id);
    return (
      !!source &&
      !!target &&
      source.columns.some((column) => column.id === sourceColumnId) &&
      target.columns.some((column) => column.id === targetColumnId)
    );
  }

  private onEdgeConnected(edge: X6Edge): void {
    const sourceTableId = edge.getSourceCellId();
    const targetTableId = edge.getTargetCellId();
    const sourceColumnId = columnFromPort(edge.getSourcePortId(), 'out-');
    const targetColumnId = columnFromPort(edge.getTargetPortId(), 'in-');
    this.tempEdgeIds.delete(edge.id);
    edge.remove();
    if (!sourceTableId || !targetTableId || !sourceColumnId || !targetColumnId) {
      return;
    }
    this.store.addRelationship(
      newRelationship(sourceTableId, sourceColumnId, targetTableId, targetColumnId),
    );
  }

  private reconcile(
    document: DiagramDocumentDto,
    visibility: 'DATABASE_ONLY' | 'APPLICATION_ONLY' | 'ALL',
    selection: DiagramSelection | null,
  ): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    const signature = JSON.stringify({
      tables: document.tables.map((table) => ({
        id: table.id,
        name: table.name,
        x: table.x,
        y: table.y,
        width: table.width,
        height: nodeHeight(table),
        columns: table.columns.map((column) => ({
          id: column.id,
          name: column.name,
          dataType: column.dataType,
          primaryKey: column.primaryKey,
        })),
      })),
      relationships: document.relationships,
      visibility,
    });
    const selectionKey = JSON.stringify(selection ?? null);

    this.suppressGraphEvents = true;
    try {
      if (signature !== this.lastSignature) {
        this.cleanupTempEdges();
        this.rebuildCells(graph, document, visibility, selection);
        this.lastSignature = signature;
      } else if (selectionKey !== this.lastSelectionKey) {
        this.updateNodeSelection(graph, document, selection);
      }
      if (document.id !== this.lastDocumentId) {
        this.applyViewport(graph, document.canvas.viewport);
        this.lastDocumentId = document.id;
      }
      this.lastSelectionKey = selectionKey;
    } finally {
      this.suppressGraphEvents = false;
    }
  }

  private rebuildCells(
    graph: Graph,
    document: DiagramDocumentDto,
    visibility: 'DATABASE_ONLY' | 'APPLICATION_ONLY' | 'ALL',
    selection: DiagramSelection | null,
  ): void {
    const visibleRelationships = document.relationships.filter((relationship) =>
      visibility === 'ALL' ? true : relationship.kind === (visibility === 'DATABASE_ONLY' ? 'DATABASE' : 'APPLICATION'),
    );
    const tableIds = new Set(document.tables.map((table) => table.id));
    const edgeIds = new Set(visibleRelationships.map((relationship) => relationship.id));

    for (const cell of [...graph.getCells()]) {
      if (!tableIds.has(cell.id) && !edgeIds.has(cell.id)) {
        cell.remove();
      }
    }

    for (const table of document.tables) {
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
          data: {
            tableId: table.id,
            ngArguments: { table, selected: selection?.id === table.id },
          },
          ports: { groups: PORT_GROUPS, items: portItems(table) },
        });
        continue;
      }
      const node = existing as X6Node;
      if (node.position().x !== table.x || node.position().y !== table.y) {
        node.position(table.x, table.y);
      }
      if (node.size().width !== table.width || node.size().height !== nodeHeight(table)) {
        node.size(table.width, nodeHeight(table));
      }
      // Do not pass { silent: true }: x6-angular-shape listens for change:data to
      // push new ngArguments into the Angular component inputs.
      node.setData({ tableId: table.id, ngArguments: { table, selected: selection?.id === table.id } });
      const existingPorts = node.getPorts().map((port) => port.id).filter(Boolean) as string[];
      if (existingPorts.length > 0) {
        node.removePorts(existingPorts);
      }
      node.addPorts(portItems(table));
    }

    for (const relationship of visibleRelationships) {
      const existing = graph.getCellById(relationship.id);
      if (existing) {
        existing.remove();
      }
      graph.addEdge({
        id: relationship.id,
        shape: 'edge',
        source: { cell: relationship.sourceTableId, port: `out-${relationship.sourceColumnId}` },
        target: { cell: relationship.targetTableId, port: `in-${relationship.targetColumnId}` },
        router: { name: 'manhattan', args: { padding: 20 } },
        connector: { name: 'rounded', args: { radius: 8 } },
        zIndex: 1,
        attrs: {
          line: {
            stroke: edgeColor(relationship),
            strokeWidth: 2,
            strokeDasharray: relationship.kind === 'APPLICATION' ? '6 5' : undefined,
            targetMarker: { name: 'block', args: { width: 9, height: 9 } },
            cursor: 'pointer',
          },
        },
        labels: [
          {
            attrs: {
              text: {
                text: relationship.name || relationship.cardinality.replaceAll('_', ' ').toLowerCase(),
                fill: edgeColor(relationship),
                fontSize: 11,
                fontWeight: 600,
              },
              rect: { fill: '#ffffff', stroke: edgeColor(relationship), rx: 4, ry: 4 },
            },
          },
        ],
      });
    }
  }

  private updateNodeSelection(
    graph: Graph,
    document: DiagramDocumentDto,
    selection: DiagramSelection | null,
  ): void {
    for (const table of document.tables) {
      const cell = graph.getCellById(table.id);
      if (!cell || !cell.isNode()) {
        continue;
      }
      const data = cell.getData<{ tableId: string; ngArguments: Record<string, unknown> }>();
      const selected = selection?.id === table.id;
      if (data.ngArguments['selected'] !== selected) {
        cell.setData({
          ...data,
          ngArguments: { ...data.ngArguments, table, selected },
        });
      }
    }
  }

  private applyViewport(graph: Graph, viewport: ViewportDto): void {
    graph.zoomTo(viewport.zoom || 1);
    graph.translate(viewport.x || 0, viewport.y || 0);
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
}

function edgeColor(relationship: RelationshipDto): string {
  return relationship.kind === 'DATABASE' ? '#3f51b5' : '#f59e0b';
}
