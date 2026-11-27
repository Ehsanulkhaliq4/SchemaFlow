import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../core/api/api.client';
import type {
  ColumnDto,
  CreateDiagramRequest,
  DiagramDocumentDto,
  RelationshipDto,
  ServiceMeta,
  TableDto,
  ViewportDto,
} from '../core/api/api.models';
import {
  addColumn,
  addRelationship,
  addService,
  addTable,
  moveService,
  moveTable,
  newColumn,
  newId,
  newService,
  removeColumn,
  removeRelationship,
  removeService,
  removeTable,
  servicesOf,
  setDslState,
  setLayout,
  setViewport,
  toggleService,
  updateColumn,
  updateDocumentMeta,
  updateRelationship,
  updateService,
  updateTable,
} from '../features/diagram/diagram.commands';
import { applyDsl, semanticSignature, serializeDsl } from '../features/dsl/dsl-parser';
import { DiagramService } from '../features/diagram/diagram.service';

export type DiagramSelection =
  | { kind: 'table'; id: string }
  | { kind: 'column'; id: string; tableId: string }
  | { kind: 'relationship'; id: string }
  | { kind: 'service'; id: string };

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
    serviceGroups: computed<ServiceMeta[]>(() => {
      const current = document();
      return current ? servicesOf(current) : [];
    }),
  })),
  withMethods(
    (store, service = inject(DiagramService)) => ({
      setDocument(document: DiagramDocumentDto, dirty = false): void {
        patchState(store, {
          document,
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
            document,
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
            document,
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
          patchState(store, {
            document: saved,
            saving: false,
            dirty: false,
            undoStack: [],
            redoStack: [],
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
      applyDslText(source: string): void {
        store.execute('Edit DSL', (document) => applyDsl(document, source));
      },
      regenerateDsl(): void {
        const current = store.document();
        if (!current) {
          return;
        }
        const signature = semanticSignature(current);
        if (current.canvas.dslText && current.canvas.dslSignature === signature) {
          return;
        }
        store.execute('Regenerate DSL', (document) =>
          setDslState(document, {
            dslText: serializeDsl(document),
            dslSignature: signature,
            diagnostics: [],
          }),
        );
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
        store.execute('Add table', (document) => addTable(document, table));
        store.select({ kind: 'table', id: table.id });
      }
    },
    moveTable(id: string, x: number, y: number): void {
      store.execute('Move table', (document) => moveTable(document, id, x, y));
    },
    updateTable(id: string, patch: Partial<Omit<TableDto, 'id' | 'columns'>>): void {
      store.execute('Edit table', (document) => updateTable(document, id, patch));
    },
    deleteTable(id: string): void {
      store.execute('Delete table', (document) => removeTable(document, id));
      store.select(null);
    },
    addColumn(tableId: string): void {
      const current = store.document();
      const table = current?.tables.find((item) => item.id === tableId);
      if (!table) {
        return;
      }
      const column = newColumn(table.columns.length);
      store.execute('Add column', (document) => addColumn(document, tableId, column));
      store.select({ kind: 'column', id: column.id, tableId });
    },
    updateColumn(
      tableId: string,
      columnId: string,
      patch: Partial<Omit<ColumnDto, 'id' | 'ordinal'>>,
    ): void {
      store.execute('Edit column', (document) => updateColumn(document, tableId, columnId, patch));
    },
    deleteColumn(tableId: string, columnId: string): void {
      store.execute('Delete column', (document) => removeColumn(document, tableId, columnId));
      store.select({ kind: 'table', id: tableId });
    },
    addRelationship(relationship: RelationshipDto): void {
      store.execute('Add relationship', (document) => addRelationship(document, relationship));
      store.select({ kind: 'relationship', id: relationship.id });
    },
    updateRelationship(id: string, patch: Partial<Omit<RelationshipDto, 'id'>>): void {
      store.execute('Edit relationship', (document) =>
        updateRelationship(document, id, patch),
      );
    },
    deleteRelationship(id: string): void {
      store.execute('Delete relationship', (document) => removeRelationship(document, id));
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
      store.execute('Add service group', (document) => addService(document, service));
      store.select({ kind: 'service', id: service.id });
    },
    moveServiceGroup(id: string, x: number, y: number): void {
      store.execute('Move service group', (document) => moveService(document, id, x, y));
    },
    updateServiceGroup(id: string, patch: Partial<Omit<ServiceMeta, 'id'>>): void {
      store.execute('Edit service group', (document) => updateService(document, id, patch));
    },
    toggleServiceGroup(id: string): void {
      store.execute('Toggle service group', (document) => toggleService(document, id));
    },
    deleteServiceGroup(id: string): void {
      store.execute('Delete service group', (document) => removeService(document, id));
      store.select(null);
    },
  })),
);
