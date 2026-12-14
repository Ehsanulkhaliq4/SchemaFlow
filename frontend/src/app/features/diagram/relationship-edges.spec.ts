import type { DiagramDocumentDto, RelationshipDto, TableDto } from '../../core/api/api.models';
import { emptyDocument, newColumn, newRelationship } from './diagram.commands';
import {
  edgeSignature,
  isDuplicateConnection,
  relationshipIdsForMovedTables,
  relationshipEdgeSpecs,
  relationshipStrokeDasharray,
  repairRelationships,
  sanitizeRelationships,
} from './relationship-edges';

const users: TableDto = {
  id: 'users',
  name: 'users',
  description: null,
  x: 0,
  y: 0,
  width: 260,
  height: null,
  fillColor: null,
  columns: [
    { ...newColumn(0, true), id: 'users-id', name: 'id' },
    { ...newColumn(1), id: 'users-email', name: 'email' },
  ],
};

const roles: TableDto = {
  ...users,
  id: 'user_roles',
  name: 'user_roles',
  x: 500,
  y: 0,
  columns: [
    { ...newColumn(0, true), id: 'roles-id', name: 'id' },
    { ...newColumn(1), id: 'roles-user-id', name: 'user_id' },
  ],
};

function document(relationships: RelationshipDto[] = []): DiagramDocumentDto {
  return {
    ...emptyDocument('doc', 'project', 'Demo'),
    tables: [users, roles],
    relationships,
  };
}

describe('relationship edge projection', () => {
  it('clears the application dash pattern when a relationship becomes a database FK', () => {
    expect(relationshipStrokeDasharray('APPLICATION')).toBe('6 5');
    expect(relationshipStrokeDasharray('DATABASE')).toBe('none');
  });

  it('creates exactly one stable edge spec per relationship', () => {
    const relationship = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const specs = relationshipEdgeSpecs(document([relationship]), 'ALL');

    expect(specs).toHaveLength(1);
    expect(specs[0].id).toBe(relationship.id);
    expect(specs[0].sourceTableId).toBe('users');
    expect(specs[0].sourceColumnId).toBe('users-id');
    expect(specs[0].targetTableId).toBe('user_roles');
    expect(specs[0].targetColumnId).toBe('roles-user-id');
    expect(specs[0].label).toContain('many to one');
  });

  it('projects persisted route vertices onto the rendered edge', () => {
    const relationship = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const documentWithRoute: DiagramDocumentDto = {
      ...document([relationship]),
      canvas: {
        ...emptyDocument('doc', 'project', 'Demo').canvas,
        relationshipMeta: {
          [relationship.id]: {
            joinCondition: 'users.id = user_roles.user_id',
            sourceServiceId: null,
            targetServiceId: null,
            warning: null,
            metadata: {},
            routeVertices: [{ x: 220, y: 90 }],
          },
        },
      },
    };

    expect(relationshipEdgeSpecs(documentWithRoute, 'ALL')[0].vertices).toEqual([
      { x: 220, y: 90 },
    ]);
  });

  it('does not change edge specs when either or both tables move repeatedly', () => {
    const relationship = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const original = document([relationship]);
    const signature = edgeSignature(relationshipEdgeSpecs(original, 'ALL'));

    for (const [x, y] of [
      [80, 40],
      [900, 300],
      [0, 0],
    ]) {
      const moved: DiagramDocumentDto = {
        ...original,
        tables: original.tables.map((table) => ({ ...table, x: x + table.x, y: y + table.y })),
      };
      const specs = relationshipEdgeSpecs(moved, 'ALL');
      expect(specs).toHaveLength(1);
      expect(specs[0].id).toBe(relationship.id);
      expect(edgeSignature(specs)).toBe(signature);
    }
  });

  it('identifies only relationships connected to moved tables for route refresh', () => {
    const userRelation = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const roleRelation = newRelationship('user_roles', 'roles-id', 'users', 'users-email');
    const unrelatedTable: TableDto = {
      ...users,
      id: 'organizations',
      name: 'organizations',
      columns: [{ ...newColumn(0, true), id: 'organizations-id', name: 'id' }],
    };
    const unrelatedRelation = newRelationship(
      'users',
      'users-email',
      'organizations',
      'organizations-id',
    );
    const base = document([userRelation, roleRelation, unrelatedRelation]);
    const specs = relationshipEdgeSpecs(
      { ...base, tables: [...base.tables, unrelatedTable] },
      'ALL',
    );

    expect(relationshipIdsForMovedTables(specs, new Set(['user_roles']))).toEqual(
      new Set([userRelation.id, roleRelation.id]),
    );
  });

  it('blocks a duplicate physical connection but allows other columns between the same tables', () => {
    const first = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const current = document([first]);

    expect(
      isDuplicateConnection(
        current,
        'users',
        'users-id',
        'user_roles',
        'roles-user-id',
        'DATABASE',
      ),
    ).toBe(true);
    expect(
      isDuplicateConnection(
        current,
        'user_roles',
        'roles-user-id',
        'users',
        'users-id',
        'DATABASE',
      ),
    ).toBe(true);
    expect(
      isDuplicateConnection(
        current,
        'users',
        'users-email',
        'user_roles',
        'roles-user-id',
        'DATABASE',
      ),
    ).toBe(false);
  });

  it('repairs duplicate IDs, orphaned endpoints and duplicate logical edges', () => {
    const valid = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const duplicateId = { ...valid, id: valid.id };
    const duplicateConnection = {
      ...newRelationship('user_roles', 'roles-user-id', 'users', 'users-id'),
      id: 'second-id',
    };
    const orphan = newRelationship('users', 'users-id', 'missing-table', 'roles-user-id');
    const brokenColumn = newRelationship('users', 'missing-column', 'user_roles', 'roles-user-id');
    const doc = document([valid, duplicateId, duplicateConnection, orphan, brokenColumn]);

    const result = sanitizeRelationships(doc);
    expect(result.relationships.map((relationship) => relationship.id)).toEqual([valid.id]);
    expect(result.duplicateIds).toBe(1);
    expect(result.duplicateConnections).toBe(1);
    expect(result.orphaned).toBe(2);

    const repaired = repairRelationships(doc);
    expect(repaired.relationships).toHaveLength(1);
    expect(repaired.relationships[0]).toBe(valid);
    expect(repairRelationships(document([valid])).relationships).toEqual([valid]);
  });

  it('keeps physical and application relationships between the same columns distinct', () => {
    const database = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const application: RelationshipDto = { ...database, id: 'app-1', kind: 'APPLICATION' };
    const specs = relationshipEdgeSpecs(document([database, application]), 'ALL');

    expect(specs.map((spec) => spec.id)).toEqual([database.id, 'app-1']);
    expect(relationshipEdgeSpecs(document([database, application]), 'DATABASE_ONLY')).toHaveLength(1);
    expect(relationshipEdgeSpecs(document([database, application]), 'APPLICATION_ONLY')).toHaveLength(1);
  });

  it('filters edges when a service is hidden and keeps them when it is visible', () => {
    const relationship = newRelationship('users', 'users-id', 'user_roles', 'roles-user-id');
    const doc: DiagramDocumentDto = {
      ...document([relationship]),
      canvas: {
        ...emptyDocument('doc', 'project', 'Demo').canvas,
        tableMeta: {
          users: {
            serviceId: 'svc-users',
            icon: null,
            color: null,
            collapsed: false,
            metadata: {},
            comment: null,
          },
        },
      },
    };

    expect(relationshipEdgeSpecs(doc, 'ALL')).toHaveLength(1);
    expect(relationshipEdgeSpecs(doc, 'ALL', ['svc-users'])).toHaveLength(0);
  });
});
