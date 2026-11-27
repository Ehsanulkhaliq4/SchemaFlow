import type { DiagramDocumentDto, RelationshipDto, TableDto } from '../../core/api/api.models';
import {
  addRelationship,
  addTable,
  emptyDocument,
  moveTable,
  newColumn,
  newId,
  newRelationship,
  removeColumn,
  removeTable,
  setLayout,
  updateRelationship,
  visibleRelationships,
} from './diagram.commands';

const tableA: TableDto = {
  id: 'table-a',
  name: 'users',
  description: null,
  x: 0,
  y: 0,
  width: 260,
  height: null,
  fillColor: null,
  columns: [
    { ...newColumn(0, true), id: 'col-a-id', name: 'id' },
    { ...newColumn(1), id: 'col-a-email', name: 'email' },
  ],
};

const tableB: TableDto = {
  ...tableA,
  id: 'table-b',
  name: 'orders',
  x: 400,
  y: 0,
  columns: [{ ...newColumn(0, true), id: 'col-b-id', name: 'id' }],
};

function documentWithTables(): DiagramDocumentDto {
  return { ...emptyDocument('doc-1', 'project-1', 'Demo'), tables: [tableA, tableB] };
}

describe('diagram commands', () => {
  it('adds and moves tables immutably', () => {
    const original = documentWithTables();
    const added = addTable(original, { ...tableA, id: 'table-c', name: 'audit' });
    expect(original.tables).toHaveLength(2);
    expect(added.tables).toHaveLength(3);

    const moved = moveTable(original, 'table-a', 120, 80);
    expect(moved.tables[0].x).toBe(120);
    expect(moved.tables[0].y).toBe(80);
    expect(original.tables[0].x).toBe(0);
  });

  it('removes relationships when a related table or column is deleted', () => {
    const relationship = newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id');
    const document = addRelationship(documentWithTables(), relationship);
    expect(document.relationships).toHaveLength(1);

    const afterColumnDelete = removeColumn(document, 'table-a', 'col-a-id');
    expect(afterColumnDelete.relationships).toHaveLength(0);

    const afterTableDelete = removeTable(document, 'table-b');
    expect(afterTableDelete.tables).toHaveLength(1);
    expect(afterTableDelete.relationships).toHaveLength(0);
  });

  it('does not add the same relationship twice when a drag fires repeatedly', () => {
    const relationship = newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id');
    const once = addRelationship(documentWithTables(), relationship);
    const twice = addRelationship(once, {
      ...newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id'),
    });

    expect(once.relationships).toHaveLength(1);
    expect(twice).toBe(once);
    expect(twice.relationships).toHaveLength(1);
  });

  it('prevents a kind change from duplicating an existing database relationship', () => {
    const database = newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id');
    const application: RelationshipDto = {
      ...newRelationship('table-a', 'col-a-email', 'table-b', 'col-b-id'),
      id: 'app-1',
      kind: 'APPLICATION',
    };
    const document = addRelationship(
      addRelationship(documentWithTables(), database),
      application,
    );
    const switchedToDuplicate = updateRelationship(document, 'app-1', {
      kind: 'DATABASE',
      sourceColumnId: 'col-a-id',
    });

    expect(switchedToDuplicate).toBe(document);
    expect(switchedToDuplicate.relationships).toHaveLength(2);
    expect(
      switchedToDuplicate.relationships.filter(
        (item) =>
          item.kind === 'DATABASE' &&
          item.sourceTableId === 'table-a' &&
          item.sourceColumnId === 'col-a-id',
      ),
    ).toHaveLength(1);
  });

  it('treats a reversed database connection as the same relationship but keeps other columns', () => {
    const document = addRelationship(
      documentWithTables(),
      newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id'),
    );
    const reversed = addRelationship(
      document,
      newRelationship('table-b', 'col-b-id', 'table-a', 'col-a-id'),
    );
    expect(reversed).toBe(document);

    const anotherColumn = addRelationship(
      document,
      newRelationship('table-a', 'col-a-email', 'table-b', 'col-b-id'),
    );
    expect(anotherColumn.relationships).toHaveLength(2);
  });

  it('keeps application relationships free of FK metadata', () => {
    const application: RelationshipDto = {
      ...newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id'),
      id: newId(),
      kind: 'APPLICATION',
      joinType: 'LEFT',
      constraintName: 'must_not_be_saved',
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE',
      deferrable: true,
    };
    const document = addRelationship(documentWithTables(), application);
    const saved = document.relationships[0];
    expect(saved.kind).toBe('APPLICATION');
    expect(saved.joinType).toBe('LEFT');
    expect(saved.constraintName).toBeNull();
    expect(saved.onDelete).toBeNull();
    expect(saved.onUpdate).toBeNull();
    expect(saved.deferrable).toBe(false);

    const switched = updateRelationship(document, saved.id, { kind: 'DATABASE' });
    expect(switched.relationships[0].joinType).toBeNull();
  });

  it('filters relationships by visibility and applies dagre positions', () => {
    const database = newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id');
    const application: RelationshipDto = {
      ...newRelationship('table-a', 'col-a-email', 'table-b', 'col-b-id'),
      id: 'app-1',
      kind: 'APPLICATION',
    };
    const document = addRelationship(
      addRelationship(documentWithTables(), database),
      application,
    );
    expect(visibleRelationships(document, 'DATABASE_ONLY')).toHaveLength(1);
    expect(visibleRelationships(document, 'APPLICATION_ONLY')).toHaveLength(1);
    expect(visibleRelationships(document, 'ALL')).toHaveLength(2);

    const laidOut = setLayout(document, { 'table-a': { x: 10, y: 20 } });
    expect(laidOut.tables[0].x).toBe(10);
    expect(laidOut.tables[1].x).toBe(400);
  });
});
