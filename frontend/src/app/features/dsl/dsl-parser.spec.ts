import type { DiagramDocumentDto } from '../../core/api/api.models';
import { emptyDocument } from '../diagram/diagram.commands';
import { relationshipEdgeSpecs } from '../diagram/relationship-edges';
import { MICROSERVICE_DSL } from './fixtures/microservice-architecture';
import {
  applyDsl,
  deterministicId,
  parseDsl,
  patchDslColumnOrder,
  patchDslText,
  semanticSignature,
  serializeDsl,
  serializeServiceHeaderLine,
  splitTopLevel,
  stripDslComment,
} from './dsl-parser';

describe('DSL parser', () => {
  it('splits values without breaking quoted commas or nested metadata', () => {
    expect(splitTopLevel('a, "b, c", d')).toEqual(['a', '"b, c"', 'd']);
    expect(stripDslComment('id BIGINT pk // primary').code).toBe('id BIGINT pk');
    expect(stripDslComment('service X [color: #60a5fa] {').comment).toBeNull();
  });

  it('produces stable UUID-shaped ids', () => {
    const first = deterministicId('table', 'user-service|users');
    expect(first).toBe(deterministicId('table', 'user-service|users'));
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('parses every table, column and relationship in the multi-service fixture', () => {
    const result = parseDsl(MICROSERVICE_DSL);
    expect(result.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(result.services).toHaveLength(6);
    expect(result.document.tables).toHaveLength(12);
    expect(result.document.relationships).toHaveLength(15);
    expect(result.document.relationships.filter((item) => item.kind === 'DATABASE')).toHaveLength(12);
    expect(result.document.relationships.filter((item) => item.kind === 'APPLICATION')).toHaveLength(3);

    const expectedServices = [
      'USER-SERVICE DB',
      'AI-SERVICE DB',
      'BLOG-SERVICE DB',
      'BOOK-SERVICE DB',
      'EXAM-SERVICE DB',
      'MEDIA-STREAMING-SERVICE DB',
    ];
    expect(result.services.map((service) => service.name)).toEqual(expectedServices);
    expect(new Set(result.document.tables.map((table) => table.id)).size).toBe(12);
    expect(new Set(result.document.relationships.map((item) => item.id)).size).toBe(15);

    const users = result.document.tables.find((table) => table.name === 'users')!;
    const posts = result.document.tables.find((table) => table.name === 'posts')!;
    expect(users.columns.map((column) => column.name)).toEqual([
      'id',
      'email',
      'password_hash',
      'created_at',
    ]);
    expect(users.columns[0].primaryKey).toBe(true);
    expect(users.columns[1].unique).toBe(true);
    expect(users.columns[3].defaultValue).toBe('now()');
    expect(result.tableMeta[users.id].icon).toBe('people');
    expect(result.tableMeta[users.id].color).toBe('#60a5fa');
    expect(result.columnMeta[users.columns[1].id].comment).toBe('login email');
    expect(users.serviceId).toBe(result.services[0].id);
    expect(posts.serviceId).toBe(result.services[2].id);
    expect(users.serviceId).not.toBe(posts.serviceId);
    expect(result.services[0].tableIds).toEqual([users.id]);
    expect(result.services[2].tableIds).toContain(posts.id);

    const applicationRelationships = result.document.relationships.filter(
      (item) => item.kind === 'APPLICATION',
    );
    for (const relationship of applicationRelationships) {
      expect(relationship.constraintName).toBeNull();
      expect(relationship.onDelete).toBeNull();
      expect(relationship.onUpdate).toBeNull();
      expect(relationship.deferrable).toBe(false);
      expect(relationship.joinType).not.toBeNull();
      expect(result.relationshipMeta[relationship.id].sourceServiceId).not.toBe(
        result.relationshipMeta[relationship.id].targetServiceId,
      );
    }
  });

  it('keeps questionable definitions visible as warnings', () => {
    const result = parseDsl(MICROSERVICE_DSL);
    const codes = result.diagnostics.map((item) => item.code);
    expect(codes).toContain('FK_DIRECTION_INFERRED');
    expect(codes).toContain('TYPE_MISMATCH');
    expect(codes).toContain('AMBIGUOUS_FK_DIRECTION');
    const questionable = result.diagnostics.find(
      (item) => item.message.includes('posts.posted_by') && item.message.includes('users.id'),
    );
    expect(questionable?.severity).toBe('warning');
    expect(questionable?.line).toBeGreaterThan(1);
  });

  it('keeps ids and source lines stable across repeated parses', () => {
    const first = parseDsl(MICROSERVICE_DSL);
    const second = parseDsl(MICROSERVICE_DSL, { base: first.document });
    expect(second.document.tables.map((table) => table.id)).toEqual(
      first.document.tables.map((table) => table.id),
    );
    expect(second.document.relationships.map((item) => item.id)).toEqual(
      first.document.relationships.map((item) => item.id),
    );
    expect(second.sourceMap.tables[first.document.tables[0].id].line).toBe(3);
  });

  it('resolves FK metadata ids when top-level DSL tables belong to services in the base document', () => {
    const tableId = '4c54f0a9-e913-4158-95e5-08b758aa228c';
    const columnId = '67d0e8bb-e9ca-4a50-b9a6-e171f2cfe9ea';
    const baseSource = [
      'user {',
      '  id BIGINT pk not null identity',
      '  username VARCHAR(255) unique not null',
      '  role_id VARCHAR(255) fk not null',
      '}',
      'user_roles {',
      '  id BIGINT pk not null identity',
      '  rolename VARCHAR(255) nullable',
      '}',
    ].join('\n');
    const parsedBase = parseDsl(baseSource).document;
    const [user, userRoles] = parsedBase.tables;
    const roleColumn = userRoles.columns[0];
    const base: DiagramDocumentDto = {
      ...parsedBase,
      tables: parsedBase.tables.map((table) =>
        table.id === userRoles.id
          ? {
              ...table,
              id: tableId,
              columns: table.columns.map((column) =>
                column.id === roleColumn.id ? { ...column, id: columnId } : column,
              ),
            }
          : table,
      ),
      canvas: {
        ...parsedBase.canvas,
        tableMeta: {
          ...parsedBase.canvas.tableMeta,
          [user.id]: {
            serviceId: 'service-users',
            icon: null,
            color: null,
            collapsed: false,
            metadata: {},
            comment: null,
          },
          [tableId]: {
            serviceId: 'service-roles',
            icon: null,
            color: null,
            collapsed: false,
            metadata: {},
            comment: null,
          },
        },
      },
    };
    const source = baseSource.replace(
      'role_id VARCHAR(255) fk not null',
      `role_id VARCHAR(255) fk not null [referencesTable: ${tableId}, referencesColumn: ${columnId}]`,
    );

    const result = parseDsl(source, { base });
    const fk = result.document.tables
      .find((table) => table.name === 'user')!
      .columns.find((column) => column.name === 'role_id')!;
    const target = result.document.tables.find((table) => table.name === 'user_roles')!;

    expect(result.document.relationships).toHaveLength(1);
    expect(result.document.relationships[0]).toMatchObject({
      kind: 'DATABASE',
      sourceTableId: result.document.tables.find((table) => table.name === 'user')!.id,
      sourceColumnId: fk.id,
      targetTableId: target.id,
      targetColumnId: target.columns[0].id,
    });
    expect(relationshipEdgeSpecs(result.document, 'ALL')).toHaveLength(1);
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'UNKNOWN_FK_REFERENCE',
    );
  });

  it('round-trips through the serializer without dropping or duplicating semantics', () => {
    const original = parseDsl(MICROSERVICE_DSL).document;
    const serialized = serializeDsl(original);
    const reparsed = parseDsl(serialized, { base: original });
    expect(reparsed.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    expect(reparsed.document.tables).toHaveLength(original.tables.length);
    expect(reparsed.document.relationships).toHaveLength(original.relationships.length);
    expect(reparsed.document.tables.map((table) => table.name).sort()).toEqual(
      original.tables.map((table) => table.name).sort(),
    );
    expect(reparsed.tableMeta[original.tables[0].id]?.color).toBe('#60a5fa');
  });

  it('retains the last valid diagram when the DSL has syntax errors', () => {
    const base: DiagramDocumentDto = parseDsl(MICROSERVICE_DSL).document;
    const broken = `${MICROSERVICE_DSL}\nthis is not valid dsl`;
    const result = applyDsl(base, broken);
    expect(result.tables).toEqual(base.tables);
    expect(result.relationships).toEqual(base.relationships);
    expect(result.canvas.dslText).toBe(broken);
    expect(result.canvas.diagnostics?.some((item) => item.severity === 'error')).toBe(true);
    expect(result.canvas.diagnostics?.find((item) => item.severity === 'error')?.line).toBe(
      broken.split('\n').length,
    );
    expect(result.canvas.sourceMap).toBeUndefined();
  });

  it('does not change the DSL signature when tables are only moved', () => {
    const base = parseDsl(MICROSERVICE_DSL).document;
    const moved: DiagramDocumentDto = {
      ...base,
      tables: base.tables.map((table, index) =>
        index === 0 ? { ...table, x: table.x + 120, y: table.y - 40 } : table,
      ),
    };
    expect(semanticSignature(moved)).toBe(semanticSignature(base));
  });

  it('applies canvas-originated semantic changes to the DSL signature', () => {
    const parsed = parseDsl(MICROSERVICE_DSL);
    const changed: DiagramDocumentDto = {
      ...parsed.document,
      tables: parsed.document.tables.map((table, index) =>
        index === 0 ? { ...table, name: 'app_users' } : table,
      ),
    };
    expect(serializeDsl(changed)).toContain('app_users');
    expect(serializeDsl(changed)).not.toBe(serializeDsl(parsed.document));
    expect(emptyDocument('doc', 'project', 'Empty').tables).toEqual([]);
  });

  it('patches only the edited column declaration and keeps unrelated comments', () => {
    const source = [
      '# keep this handwritten comment',
      'users {',
      '  id BIGINT pk // stable',
      '  email VARCHAR(255) nullable // login',
      '}',
      '// trailing note',
    ].join('\n');
    const parsed = parseDsl(source);
    const table = parsed.document.tables[0];
    const email = table.columns[1];
    const changed: DiagramDocumentDto = {
      ...parsed.document,
      tables: parsed.document.tables.map((item) =>
        item.id === table.id
          ? {
              ...item,
              columns: item.columns.map((column) =>
                column.id === email.id ? { ...column, dataType: 'VARCHAR(100)' } : column,
              ),
            }
          : item,
      ),
    };
    const patched = patchDslText(changed, {
      kind: 'column',
      tableId: table.id,
      id: email.id,
    });

    expect(patched.canvas.dslText).toContain('# keep this handwritten comment');
    expect(patched.canvas.dslText).toContain('// trailing note');
    expect(patched.canvas.dslText).toContain('id BIGINT pk // stable');
    expect(patched.canvas.dslText).toContain('email VARCHAR(100) nullable // login');
  });

  it('swaps source lines when a column is reordered', () => {
    const source = 'users {\n  id BIGINT pk // stable\n  email VARCHAR(255) nullable // login\n}';
    const parsed = parseDsl(source);
    const table = parsed.document.tables[0];
    const idColumn = table.columns[0];
    const emailColumn = table.columns[1];
    const reordered: DiagramDocumentDto = {
      ...parsed.document,
      tables: parsed.document.tables.map((item) =>
        item.id === table.id
          ? {
              ...item,
              columns: [
                { ...emailColumn, ordinal: 0 },
                { ...idColumn, ordinal: 1 },
              ],
            }
          : item,
      ),
    };
    const patched = patchDslColumnOrder(reordered, table.id, emailColumn.id, -1);
    const lines = patched.canvas.dslText!.split('\n');

    expect(lines[1]).toContain('email VARCHAR(255)');
    expect(lines[2]).toContain('id BIGINT pk');
    expect(patched.canvas.sourceMap?.columns[emailColumn.id].line).toBe(2);
    expect(patched.canvas.sourceMap?.columns[idColumn.id].line).toBe(3);
  });

  it('keeps service colour and icon when extra metadata is serialized', () => {
    const parsed = parseDsl(MICROSERVICE_DSL);
    const service = parsed.document.canvas.services![0];
    const document: DiagramDocumentDto = {
      ...parsed.document,
      canvas: {
        ...parsed.document.canvas,
        services: [{ ...service, metadata: { owner: 'platform' } }],
      },
    };
    const line = serializeServiceHeaderLine(document, service.id)!;

    expect(line).toContain(`color: ${service.color}`);
    if (service.icon) {
      expect(line).toContain(`icon: ${service.icon}`);
    }
    expect(line).toContain('owner: platform');
  });

  it('persists service database assignments in DSL metadata', () => {
    const parsed = parseDsl('service users [databaseid: shared-db] {\n}\n');
    const service = parsed.document.canvas.services![0];

    expect(service.databaseId).toBe('shared-db');
    expect(serializeServiceHeaderLine(parsed.document, service.id))
      .toContain('databaseid: shared-db');
  });

  it('preserves relationship route vertices when DSL is regenerated', () => {
    const parsed = parseDsl(MICROSERVICE_DSL);
    const relationship = parsed.document.relationships[0];
    const meta = parsed.document.canvas.relationshipMeta?.[relationship.id];
    const routed: DiagramDocumentDto = {
      ...parsed.document,
      canvas: {
        ...parsed.document.canvas,
        relationshipMeta: {
          ...parsed.document.canvas.relationshipMeta,
          [relationship.id]: {
            joinCondition: meta?.joinCondition ?? '',
            sourceServiceId: meta?.sourceServiceId ?? null,
            targetServiceId: meta?.targetServiceId ?? null,
            warning: meta?.warning ?? null,
            metadata: meta?.metadata ?? {},
            routeVertices: [{ x: 340, y: 180 }],
          },
        },
      },
    };

    const reparsed = parseDsl(serializeDsl(routed), { base: routed }).document;
    expect(reparsed.canvas.relationshipMeta?.[relationship.id]?.routeVertices).toEqual([
      { x: 340, y: 180 },
    ]);
  });
});
