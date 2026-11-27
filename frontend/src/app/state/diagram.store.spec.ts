import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ApiError } from '../core/api/api-error';
import type { DiagramDocumentDto } from '../core/api/api.models';
import { DiagramService } from '../features/diagram/diagram.service';
import { emptyDocument, newColumn, newRelationship } from '../features/diagram/diagram.commands';
import { DiagramStore } from './diagram.store';

function sampleDocument(): DiagramDocumentDto {
  return {
    ...emptyDocument('d1', 'p1', 'Demo'),
    tables: [
      {
        id: 't1',
        name: 'users',
        description: null,
        x: 0,
        y: 0,
        width: 260,
        height: null,
        fillColor: null,
        columns: [
          {
            id: 'c1',
            name: 'id',
            dataType: 'BIGINT',
            typeArgs: {},
            ordinal: 0,
            primaryKey: true,
            nullable: false,
            unique: true,
            identity: true,
            defaultValue: null,
            comment: null,
          },
        ],
      },
    ],
  };
}

describe('DiagramStore command bus', () => {
  let store: InstanceType<typeof DiagramStore>;
  let service: { updateDiagram: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    service = { updateDiagram: vi.fn(() => of(sampleDocument())) };
    TestBed.configureTestingModule({
      providers: [{ provide: DiagramService, useValue: service }],
    });
    store = TestBed.inject(DiagramStore);
    store.setDocument(sampleDocument());
  });

  it('routes edits through one undo/redo timeline', () => {
    expect(store.canUndo()).toBe(false);
    store.addTable(100, 50);
    expect(store.document()?.tables).toHaveLength(2);
    expect(store.dirty()).toBe(true);
    expect(store.canUndo()).toBe(true);

    store.undo();
    expect(store.document()?.tables).toHaveLength(1);
    expect(store.canRedo()).toBe(true);

    store.redo();
    expect(store.document()?.tables).toHaveLength(2);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
  });

  it('does not add viewport changes to semantic history', () => {
    store.addTable(100, 50);
    const depth = store.undoStack().length;
    store.updateViewport({ x: 12, y: -8, zoom: 1.25 });
    expect(store.document()?.canvas.viewport).toEqual({ x: 12, y: -8, zoom: 1.25 });
    expect(store.undoStack()).toHaveLength(depth);
    expect(store.dirty()).toBe(true);
  });

  it('sends the current revision and replaces the document from the API response', async () => {
    const saved = { ...sampleDocument(), revision: 2 };
    service.updateDiagram.mockReturnValue(of(saved));
    store.addTable(100, 50);

    const ok = await store.save();

    expect(ok).toBe(true);
    expect(service.updateDiagram).toHaveBeenCalledWith(
      'd1',
      expect.objectContaining({ revision: 1, tables: expect.any(Array) }),
    );
    expect(store.document()?.revision).toBe(2);
    expect(store.dirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  it('surfaces stale revision failures without losing local edits', async () => {
    service.updateDiagram.mockReturnValue(
      throwError(() => new ApiError('STALE_REVISION', 'Diagram was changed by another user')),
    );
    store.addTable(100, 50);

    const ok = await store.save();

    expect(ok).toBe(false);
    expect(store.error()).toContain('changed by another user');
    expect(store.document()?.tables).toHaveLength(2);
    expect(store.dirty()).toBe(true);
  });

  it('repairs duplicate and orphaned relationships when a document is loaded', () => {
    const base = sampleDocument();
    const targetColumn = { ...newColumn(0, true), id: 'c2', name: 'id' };
    const target = {
      ...base.tables[0],
      id: 't2',
      name: 'orders',
      x: 400,
      columns: [targetColumn],
    };
    const valid = newRelationship('t1', 'c1', 't2', 'c2');
    const duplicate = { ...valid, id: 'duplicate-id' };
    const orphan = newRelationship('t1', 'c1', 'missing-table', 'c2');

    store.setDocument({
      ...base,
      tables: [...base.tables, target],
      relationships: [valid, valid, duplicate, orphan],
    });

    expect(store.document()?.relationships.map((relationship) => relationship.id)).toEqual([
      valid.id,
    ]);
    expect(store.document()).not.toBeNull();
  });

  it('does not select a phantom relationship when a duplicate drag is rejected', () => {
    const base = sampleDocument();
    const target = {
      ...base.tables[0],
      id: 't2',
      name: 'orders',
      x: 400,
      columns: [{ ...newColumn(0, true), id: 'c2', name: 'id' }],
    };
    const existing = newRelationship('t1', 'c1', 't2', 'c2');
    store.setDocument({ ...base, tables: [...base.tables, target], relationships: [existing] });
    store.select(null);

    store.addRelationship(newRelationship('t1', 'c1', 't2', 'c2'));

    expect(store.document()?.relationships).toHaveLength(1);
    expect(store.selection()).toBeNull();
    expect(store.canUndo()).toBe(false);
  });

  it('does not create undo entries for a no-op table move', () => {
    store.moveTable('t1', 0, 0);
    expect(store.canUndo()).toBe(false);
    expect(store.dirty()).toBe(false);

    store.moveTable('t1', 80, 40);
    expect(store.canUndo()).toBe(true);
    expect(store.document()?.tables[0].x).toBe(80);
    expect(store.document()?.tables[0].y).toBe(40);
  });
});
