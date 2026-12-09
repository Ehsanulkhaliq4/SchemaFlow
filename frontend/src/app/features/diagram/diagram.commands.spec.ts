import type { DiagramDocumentDto, RelationshipDto, TableDto } from '../../core/api/api.models';
import {
  addColumn,
  addRelationship,
  addTable,
  emptyDocument,
  moveTable,
  newService,
  newColumn,
  newId,
  newRelationship,
  nextColumnOrdinal,
  removeColumn,
  removeTable,
  reorderColumn,
  setLayout,
  setDatabaseTopology,
  setServiceDatabase,
  databaseIdForService,
  setServices,
  syncServiceBounds,
  updateColumn,
  updateColumnProperties,
  updateRelationship,
  updateRelationshipRoute,
  updateService,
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

function documentWithServices(): DiagramDocumentDto {
  const document = documentWithTables();
  const first = {
    ...newService(1, -40, -90),
    id: 'service-a',
    name: 'users-service',
    tableIds: ['table-a'],
    width: 420,
    height: 260,
  };
  const second = {
    ...newService(2, 360, -90),
    id: 'service-b',
    name: 'orders-service',
    tableIds: ['table-b'],
    width: 420,
    height: 260,
  };
  return {
    ...document,
    canvas: { ...document.canvas, services: [first, second] },
  };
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

  it('creates a database relationship when FK properties reference a target column', () => {
    let document = documentWithTables();
    document = updateColumnProperties(document, 'table-b', 'col-b-id', {
      columnMeta: { foreignKey: true, metadata: { referencesTable: 'table-a', referencesColumn: 'col-a-id' } },
    });
    expect(document.relationships).toHaveLength(1);
    expect(document.relationships[0].kind).toBe('DATABASE');
    expect(document.relationships[0].sourceTableId).toBe('table-b');
    expect(document.relationships[0].sourceColumnId).toBe('col-b-id');
    expect(document.relationships[0].targetTableId).toBe('table-a');
    expect(document.relationships[0].targetColumnId).toBe('col-a-id');
  });

  it('removes the FK relationship when FK property is cleared', () => {
    let document = documentWithTables();
    document = updateColumnProperties(document, 'table-b', 'col-b-id', {
      columnMeta: { foreignKey: true, metadata: { referencesTable: 'table-a', referencesColumn: 'col-a-id' } },
    });
    expect(document.relationships).toHaveLength(1);
    document = updateColumnProperties(document, 'table-b', 'col-b-id', {
      columnMeta: { foreignKey: false, metadata: { referencesTable: null, referencesColumn: null } },
    });
    expect(document.relationships).toHaveLength(0);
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

  it('switches cross-service database relationships to dotted joins and restores them in shared mode', () => {
    const relationship = {
      ...newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id'),
      constraintName: 'fk_users_orders',
      onDelete: 'CASCADE' as const,
      deferrable: true,
    };
    const base = addRelationship(documentWithServices(), relationship);
    const isolated = setDatabaseTopology(base, 'DATABASE_PER_SERVICE');

    expect(isolated.canvas.databaseTopology).toBe('DATABASE_PER_SERVICE');
    expect(isolated.relationships[0]).toMatchObject({
      id: relationship.id,
      kind: 'APPLICATION',
      joinType: 'INNER',
      constraintName: null,
      onDelete: null,
    });

    const shared = setDatabaseTopology(isolated, 'SHARED');
    expect(shared.relationships[0]).toMatchObject({
      id: relationship.id,
      kind: 'DATABASE',
      joinType: null,
      constraintName: 'fk_users_orders',
      onDelete: 'CASCADE',
      deferrable: true,
    });
  });

  it('preserves manually created application joins when toggling database topology', () => {
    const application = newRelationship(
      'table-a',
      'col-a-email',
      'table-b',
      'col-b-id',
      'APPLICATION',
    );
    const base = addRelationship(documentWithServices(), application);
    const isolated = setDatabaseTopology(base, 'DATABASE_PER_SERVICE');
    const shared = setDatabaseTopology(isolated, 'SHARED');

    expect(isolated.relationships[0].kind).toBe('APPLICATION');
    expect(shared.relationships[0].kind).toBe('APPLICATION');
  });

  it('converts relationships when a service separates from or joins another database', () => {
    const relationship = {
      ...newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id'),
      constraintName: 'fk_users_orders',
    };
    const base = addRelationship(documentWithServices(), relationship);
    const separated = setServiceDatabase(base, 'service-a', 'database-a');

    expect(separated.relationships[0]).toMatchObject({
      kind: 'APPLICATION',
      constraintName: null,
    });

    const shared = setServiceDatabase(
      separated,
      'service-a',
      databaseIdForService(separated, 'service-b')!,
    );
    expect(shared.relationships[0]).toMatchObject({
      kind: 'DATABASE',
      constraintName: 'fk_users_orders',
    });
  });

  it('stores manually rerouted relationship vertices in canvas metadata', () => {
    const relationship = newRelationship('table-a', 'col-a-id', 'table-b', 'col-b-id');
    const base = addRelationship(documentWithTables(), relationship);
    const rerouted = updateRelationshipRoute(base, relationship.id, [{ x: 180.4, y: 120.7 }]);

    expect(rerouted.canvas.relationshipMeta?.[relationship.id]?.routeVertices).toEqual([
      { x: 180, y: 121 },
    ]);
  });

  it('keeps manually sized service groups fixed until auto-fit is re-enabled', () => {
    const base = documentWithTables();
    const service = {
      ...newService(1, -40, -90),
      id: 'service-a',
      tableIds: ['table-a'],
      width: 720,
      height: 460,
      autoSize: false,
    };
    const document = setServices(base, [service]);
    const movedTable = moveTable(document, 'table-a', 120, 80);

    expect(syncServiceBounds(document).canvas.services?.[0]).toMatchObject({
      width: 720,
      height: 460,
      autoSize: false,
    });
    expect(movedTable.canvas.services?.[0]).toMatchObject({ width: 720, height: 460 });
    expect(updateService(document, service.id, { autoSize: true }).canvas.services?.[0])
      .toMatchObject({ width: 340, height: 208, autoSize: true });
  });

  it('renumbers ordinals after a column delete before allocating the next one', () => {
    const withThird = addColumn(documentWithTables(), 'table-a', {
      ...newColumn(2),
      id: 'col-a-age',
      name: 'age',
    });
    const removed = removeColumn(withThird, 'table-a', 'col-a-email');

    expect(removed.tables[0].columns.map((column) => column.ordinal)).toEqual([0, 1]);
    expect(nextColumnOrdinal(removed.tables[0])).toBe(2);
  });

  it('applies multiple column properties in one immutable command', () => {
    const base = documentWithTables();
    const next = updateColumnProperties(base, 'table-a', 'col-a-email', {
      unique: true,
      columnMeta: { foreignKey: true, metadata: { comment: 'login' } },
    });
    const column = next.tables[0].columns[1];

    expect(column.unique).toBe(true);
    expect(next.canvas.columnMeta?.['col-a-email']).toEqual({
      foreignKey: true,
      metadata: { comment: 'login' },
      comment: null,
    });
    expect(base.tables[0].columns[1].unique).toBe(false);
  });

  it('reorders columns without leaving a duplicate or missing ordinal', () => {
    const base = documentWithTables();
    const moved = reorderColumn(base, 'table-a', 'col-a-email', -1);

    expect(moved.tables[0].columns.map((column) => column.name)).toEqual(['email', 'id']);
    expect(moved.tables[0].columns.map((column) => column.ordinal)).toEqual([0, 1]);
    expect(reorderColumn(base, 'table-a', 'col-a-email', 1)).toBe(base);
  });

  it('derives SQL type arguments when a data type changes', () => {
    const next = updateColumn(documentWithTables(), 'table-a', 'col-a-email', {
      dataType: 'NUMERIC(5,2)',
    });
    expect(next.tables[0].columns[1].typeArgs).toEqual({ precision: 5, scale: 2 });
  });
});
