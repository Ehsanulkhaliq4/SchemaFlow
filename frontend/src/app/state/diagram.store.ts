import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../core/api/api.client';
import type {
  ColumnDto,
  CreateDiagramRequest,
  DatabaseTopology,
  DiagramDocumentDto,
  RelationshipDto,
  RelationshipRouteStyle,
  ServiceMeta,
  TableDto,
  TableVisualMeta,
  ViewportDto,
} from '../core/api/api.models';
import {
  addAnnotation,
  assignTableToService,
  addColumn,
  addRelationship,
  addService,
  addTable,
  moveService,
  moveTable,
  markRelationshipTopologyManaged,
  newColumn,
  newId,
  newService,
  nextColumnOrdinal,
  removeAnnotation,
  removeColumn,
  removeRelationship,
  removeService,
  removeTable,
  duplicateTable,
  servicesOf,
  setDatabaseTopology,
  setServiceDatabase,
  setLayout,
  setViewport,
  toggleService,
  reorderColumn,
  updateColumn,
  updateColumnProperties,
  updateDocumentMeta,
  updateRelationship,
  updateRelationshipRoute,
  updateRelationshipRouteStyle,
  updateService,
  updateTable,
  updateTableMeta,
} from '../features/diagram/diagram.commands';
import type { ColumnPropertyPatch } from '../features/diagram/diagram.commands';
import { repairRelationships } from '../features/diagram/relationship-edges';
import {
  applyDsl,
  patchDslColumnOrder,
  patchDslText,
  regenerateDslFromDocument,
  semanticSignature,
} from '../features/dsl/dsl-parser';
import { DiagramService } from '../features/diagram/diagram.service';

export type DiagramSelection =
  | { kind: 'table'; id: string }
  | { kind: 'column'; id: string; tableId: string }
  | { kind: 'relationship'; id: string }
  | { kind: 'service'; id: string }
  | { kind: 'annotation'; id: string };

export interface DiagramCommand {
  readonly id: string;
  readonly label: string;
  readonly before: DiagramDocumentDto;
  readonly after: DiagramDocumentDto;
}

export interface DiagramFocusRequest {
  readonly selection: DiagramSelection;
  readonly token: number;
}

/** Selections can be invalidated by DSL reparses or cascading deletes. */
function selectionIsValid(
  document: DiagramDocumentDto | null,
  selection: DiagramSelection | null,
): boolean {
  if (!selection || !document) {
    return selection === null;
  }
  switch (selection.kind) {
    case 'table':
      return document.tables.some((table) => table.id === selection.id);
    case 'column':
      return document.tables.some(
        (table) =>
          table.id === selection.tableId &&
          table.columns.some((column) => column.id === selection.id),
      );
    case 'relationship':
      return document.relationships.some((item) => item.id === selection.id);
    case 'service':
      return servicesOf(document).some((service) => service.id === selection.id);
    case 'annotation':
      return (document.canvas.annotations ?? []).some((item) => item.id === selection.id);
    default:
      return false;
  }
}

interface DiagramState {
  document: DiagramDocumentDto | null;
  selection: DiagramSelection | null;
  multiSelection: string[];
  focusRequest: DiagramFocusRequest | null;
  undoStack: DiagramCommand[];
  redoStack: DiagramCommand[];
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
}

/** Canonical diagram state. X6 is only a view; every edit goes through a command. */
export const DiagramStore = signalStore(
  { providedIn: 'root' },
  withState<DiagramState>({
    document: null,
    selection: null,
    multiSelection: [],
    focusRequest: null,
    undoStack: [],
    redoStack: [],
    dirty: false,
    loading: false,
    saving: false,
    error: null,
  }),
  withComputed(({ document, selection, undoStack, redoStack }) => ({
    hasDocument: computed(() => document() !== null),
    canUndo: computed(() => undoStack().length > 0),
    canRedo: computed(() => redoStack().length > 0),
    selectedTable: computed<TableDto | null>(() => {
      const current = document();
      const selected = selection();
      if (!current || !selected || selected.kind === 'relationship') {
        return null;
      }
      const tableId = selected.kind === 'column' ? selected.tableId : selected.id;
      return current.tables.find((table) => table.id === tableId) ?? null;
    }),
    selectedColumn: computed<ColumnDto | null>(() => {
      const current = document();
      const selected = selection();
      if (!current || selected?.kind !== 'column') {
        return null;
      }
      return (
        current.tables
          .find((table) => table.id === selected.tableId)
          ?.columns.find((column) => column.id === selected.id) ?? null
      );
    }),
    selectedRelationship: computed<RelationshipDto | null>(() => {
      const current = document();
      const selected = selection();
      if (!current || selected?.kind !== 'relationship') {
        return null;
      }
      return current.relationships.find((item) => item.id === selected.id) ?? null;
    }),
    selectedService: computed<ServiceMeta | null>(() => {
      const selected = selection();
      if (!selected || selected.kind !== 'service') {
        return null;
      }
      return servicesOf(document()!).find((service) => service.id === selected.id) ?? null;
    }),
    selectedAnnotation: computed(() => {
      const selected = selection();
      if (!selected || selected.kind !== 'annotation') {
        return null;
      }
      return document()?.canvas.annotations?.find((item) => item.id === selected.id) ?? null;
    }),
    serviceGroups: computed<ServiceMeta[]>(() => {
      const current = document();
      return current ? servicesOf(current) : [];
    }),
  })),
  withMethods(
    (store, service = inject(DiagramService)) => ({
      setDocument(document: DiagramDocumentDto, dirty = false): void {
        patchState(store, {
          document: repairRelationships(document),
          dirty,
          selection: null,
          multiSelection: [],
          focusRequest: null,
          undoStack: [],
          redoStack: [],
          error: null,
        });
      },
      clear(): void {
        patchState(store, {
          document: null,
          selection: null,
          multiSelection: [],
          focusRequest: null,
          undoStack: [],
          redoStack: [],
          dirty: false,
          loading: false,
          saving: false,
          error: null,
        });
      },
      async load(id: string): Promise<void> {
        patchState(store, { loading: true, error: null });
        try {
          const document = await firstValueFrom(service.getDiagram(id));
          patchState(store, {
            document: repairRelationships(document),
            loading: false,
            dirty: false,
            selection: null,
            multiSelection: [],
            focusRequest: null,
            undoStack: [],
            redoStack: [],
          });
        } catch (error) {
          patchState(store, { loading: false, error: apiError(error).message });
        }
      },
      async create(projectId: string, request: CreateDiagramRequest): Promise<void> {
        patchState(store, { loading: true, error: null });
        try {
          const document = await firstValueFrom(service.createDiagram(projectId, request));
          patchState(store, {
            document: repairRelationships(document),
            loading: false,
            dirty: false,
            selection: null,
            multiSelection: [],
            focusRequest: null,
            undoStack: [],
            redoStack: [],
          });
        } catch (error) {
          patchState(store, { loading: false, error: apiError(error).message });
        }
      },
      execute(label: string, mutate: (current: DiagramDocumentDto) => DiagramDocumentDto): void {
        const current = store.document();
        if (!current) {
          return;
        }
        const after = mutate(current);
        if (after === current) {
          return;
        }
        const command: DiagramCommand = { id: newId(), label, before: current, after };
        patchState(store, {
          document: after,
          dirty: true,
          undoStack: [...store.undoStack(), command],
          redoStack: [],
          error: null,
          ...(selectionIsValid(after, store.selection())
            ? {}
            : { selection: null, multiSelection: [] }),
        });
      },
      undo(): void {
        const stack = store.undoStack();
        const command = stack.at(-1);
        const current = store.document();
        if (!command || !current) {
          return;
        }
        patchState(store, {
          document: command.before,
          dirty: true,
          undoStack: stack.slice(0, -1),
          redoStack: [...store.redoStack(), { ...command, before: current }],
          selection: null,
          multiSelection: [],
        });
      },
      redo(): void {
        const stack = store.redoStack();
        const command = stack.at(-1);
        const current = store.document();
        if (!command || !current) {
          return;
        }
        patchState(store, {
          document: command.after,
          dirty: true,
          redoStack: stack.slice(0, -1),
          undoStack: [...store.undoStack(), { ...command, before: current }],
          selection: null,
          multiSelection: [],
        });
      },
      async save(): Promise<boolean> {
        const current = store.document();
        if (!current || !store.dirty()) {
          return true;
        }
        patchState(store, { saving: true, error: null });
        try {
          const saved = await firstValueFrom(
            service.updateDiagram(current.id, {
              name: current.name,
              description: current.description,
              databaseType: current.databaseType,
              revision: current.revision,
              canvas: current.canvas,
              tables: current.tables,
              relationships: current.relationships,
            }),
          );
          const repaired = repairRelationships(saved);
          patchState(store, {
            document: repaired,
            saving: false,
            dirty: false,
            undoStack: [],
            redoStack: [],
            ...(selectionIsValid(repaired, store.selection())
              ? {}
              : { selection: null, multiSelection: [] }),
          });
          return true;
        } catch (error) {
          patchState(store, { saving: false, error: apiError(error).message });
          return false;
        }
      },
      select(selection: DiagramSelection | null): void {
        patchState(store, { selection, multiSelection: [] });
      },
      toggleSelection(selection: DiagramSelection): void {
        const id = selection.kind === 'column' ? selection.id : selection.id;
        const existing = store.multiSelection();
        patchState(store, {
          multiSelection: existing.includes(id)
            ? existing.filter((item) => item !== id)
            : [...existing, id],
          selection,
        });
      },
      focus(selection: DiagramSelection): void {
        patchState(store, {
          selection,
          multiSelection: [],
          focusRequest: { selection, token: Date.now() + Math.random() },
        });
      },
      clearError(): void {
        patchState(store, { error: null });
      },
      /** Viewport changes are canvas state, not semantic commands (no undo entry). */
      updateViewport(viewport: ViewportDto): void {
        const current = store.document();
        if (!current) {
          return;
        }
        const canvas = { ...current.canvas, viewport };
        if (
          canvas.viewport.x === current.canvas.viewport.x &&
          canvas.viewport.y === current.canvas.viewport.y &&
          canvas.viewport.zoom === current.canvas.viewport.zoom
        ) {
          return;
        }
        patchState(store, { document: { ...current, canvas }, dirty: true });
      },
    }),
  ),
  withMethods((store) => ({
    applyDslText(source: string): void {
      store.execute('Edit DSL', (document) => applyDsl(document, source));
    },
    regenerateDsl(force = false): void {
      const current = store.document();
      if (!current) {
        return;
      }
      const signature = semanticSignature(current);
      if (!force && current.canvas.dslText && current.canvas.dslSignature === signature) {
        return;
      }
      store.execute('Regenerate DSL', (document) => regenerateDslFromDocument(document));
    },
    updateMeta(
      patch: Partial<Pick<DiagramDocumentDto, 'name' | 'description' | 'databaseType'>>,
    ): void {
      store.execute('Edit diagram', (document) => updateDocumentMeta(document, patch));
    },
    addTable(x: number, y: number): void {
      const current = store.document();
      if (current) {
        const table: TableDto = {
          id: newId(),
          name: `table_${current.tables.length + 1}`,
          description: null,
          x,
          y,
          width: 260,
          height: null,
          fillColor: null,
          columns: [newColumn(0, true)],
        };
        store.execute('Add table', (document) => regenerateDslFromDocument(addTable(document, table)));
        store.select({ kind: 'table', id: table.id });
      }
    },
    moveTable(id: string, x: number, y: number): void {
      store.execute('Move table', (document) => moveTable(document, id, x, y));
    },
    updateTable(id: string, patch: Partial<Omit<TableDto, 'id' | 'columns'>>): void {
      store.execute('Edit table', (document) =>
        patchDslText(updateTable(document, id, patch), { kind: 'table', id }),
      );
    },
    deleteTable(id: string): void {
      store.execute('Delete table', (document) =>
        regenerateDslFromDocument(removeTable(document, id)),
      );
      store.select(null);
    },
    duplicateTable(id: string): void {
      let copiedId: string | null = null;
      store.execute('Duplicate table', (document) => {
        const result = duplicateTable(document, id);
        copiedId = result.id;
        return result.document === document ? document : regenerateDslFromDocument(result.document);
      });
      if (copiedId) {
        store.select({ kind: 'table', id: copiedId });
      }
    },
    updateTableMeta(id: string, patch: Partial<TableVisualMeta>): void {
      store.execute('Edit table appearance', (document) =>
        patchDslText(updateTableMeta(document, id, patch), { kind: 'table', id }),
      );
    },
    assignTableToService(tableId: string, serviceId: string | null): void {
      store.execute('Assign table to service', (document) =>
        regenerateDslFromDocument(assignTableToService(document, tableId, serviceId)),
      );
    },
    addColumn(tableId: string): void {
      const current = store.document();
      const table = current?.tables.find((item) => item.id === tableId);
      if (!table) {
        return;
      }
      const column = newColumn(nextColumnOrdinal(table));
      store.execute('Add column', (document) =>
        regenerateDslFromDocument(addColumn(document, tableId, column)),
      );
      store.select({ kind: 'column', id: column.id, tableId });
    },
    updateColumn(
      tableId: string,
      columnId: string,
      patch: Partial<Omit<ColumnDto, 'id' | 'ordinal'>>,
    ): void {
      store.execute('Edit column', (document) =>
        patchDslText(updateColumn(document, tableId, columnId, patch), {
          kind: 'column',
          tableId,
          id: columnId,
        }),
      );
    },
    updateColumnProperties(
      tableId: string,
      columnId: string,
      patch: ColumnPropertyPatch,
    ): void {
      store.execute('Edit column properties', (document) => {
        const next = updateColumnProperties(document, tableId, columnId, patch);
        if (next === document) {
          return document;
        }
        // FK edits can add/remove relationships; regenerate so DSL stays canonical.
        if (next.relationships !== document.relationships) {
          return regenerateDslFromDocument(next);
        }
        return patchDslText(next, { kind: 'column', tableId, id: columnId });
      });
    },
    reorderColumn(tableId: string, columnId: string, direction: -1 | 1): void {
      store.execute('Reorder column', (document) => {
        const next = reorderColumn(document, tableId, columnId, direction);
        return next === document
          ? document
          : patchDslColumnOrder(next, tableId, columnId, direction);
      });
    },
    deleteColumn(tableId: string, columnId: string): void {
      store.execute('Delete column', (document) =>
        regenerateDslFromDocument(removeColumn(document, tableId, columnId)),
      );
      store.select({ kind: 'table', id: tableId });
    },
    addRelationship(relationship: RelationshipDto, topologyManaged = false): void {
      const before = store.document();
      store.execute('Add relationship', (document) => {
        let next = addRelationship(document, relationship);
        if (next === document) {
          return document;
        }
        if (topologyManaged) {
          next = markRelationshipTopologyManaged(next, relationship.id);
        }
        return regenerateDslFromDocument(next);
      });
      // A rejected duplicate must not leave an inspector selection pointing at a
      // relationship that was never added to canonical state.
      if (before && store.document() !== before) {
        store.select({ kind: 'relationship', id: relationship.id });
      }
    },
    updateRelationship(id: string, patch: Partial<Omit<RelationshipDto, 'id'>>): void {
      store.execute('Edit relationship', (document) => {
        const next = updateRelationship(document, id, patch);
        return next === document ? document : patchDslText(next, { kind: 'relationship', id });
      });
    },
    updateRelationshipRoute(id: string, routeVertices: Array<{ x: number; y: number }>): void {
      store.execute('Reroute relationship', (document) =>
        updateRelationshipRoute(document, id, routeVertices),
      );
    },
    updateRelationshipRouteStyle(id: string, routeStyle: RelationshipRouteStyle): void {
      store.execute('Change relationship routing', (document) =>
        updateRelationshipRouteStyle(document, id, routeStyle),
      );
    },
    deleteRelationship(id: string): void {
      store.execute('Delete relationship', (document) =>
        patchDslText(removeRelationship(document, id), { kind: 'relationship', id }, true),
      );
      store.select(null);
    },
    setLayout(positions: Record<string, { x: number; y: number }>): void {
      store.execute('Apply layout', (document) => setLayout(document, positions));
    },
    addServiceGroup(x: number, y: number): void {
      const current = store.document();
      if (!current) {
        return;
      }
      const service = newService(servicesOf(current).length + 1, x, y);
      store.execute('Add service group', (document) =>
        regenerateDslFromDocument(addService(document, service)),
      );
      store.select({ kind: 'service', id: service.id });
    },
    moveServiceGroup(id: string, x: number, y: number): void {
      store.execute('Move service group', (document) => moveService(document, id, x, y));
    },
    updateServiceGroup(id: string, patch: Partial<Omit<ServiceMeta, 'id'>>): void {
      store.execute('Edit service group', (document) =>
        patchDslText(updateService(document, id, patch), { kind: 'service', id }),
      );
    },
    updateServiceDatabase(id: string, databaseId: string): void {
      store.execute('Change service database', (document) => {
        const next = setServiceDatabase(document, id, databaseId);
        return next === document ? document : regenerateDslFromDocument(next);
      });
    },
    updateDatabaseTopology(topology: DatabaseTopology): void {
      store.execute('Change database topology', (document) => {
        const next = setDatabaseTopology(document, topology);
        return next === document ? document : regenerateDslFromDocument(next);
      });
    },
    toggleServiceGroup(id: string): void {
      store.execute('Toggle service group', (document) => toggleService(document, id));
    },
    deleteServiceGroup(id: string): void {
      store.execute('Delete service group', (document) =>
        regenerateDslFromDocument(removeService(document, id)),
      );
      store.select(null);
    },
    addAnnotation(text: string, x: number, y: number): void {
      const id = newId();
      store.execute('Add annotation', (document) =>
        addAnnotation(document, { id, text, x, y }),
      );
      store.select({ kind: 'annotation', id });
    },
    updateAnnotation(id: string, text: string): void {
      store.execute('Edit annotation', (current) => ({
        ...current,
        canvas: {
          ...current.canvas,
          annotations: (current.canvas.annotations ?? []).map((item) =>
            item.id === id ? { ...item, text } : item,
          ),
        },
      }));
    },
    deleteAnnotation(id: string): void {
      store.execute('Delete annotation', (document) => removeAnnotation(document, id));
      store.select(null);
    },
  })),
);
