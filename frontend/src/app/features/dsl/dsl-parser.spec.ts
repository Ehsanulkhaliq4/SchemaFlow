import type { DiagramDocumentDto } from '../../core/api/api.models';
import { emptyDocument } from '../diagram/diagram.commands';
import { MICROSERVICE_DSL } from './fixtures/microservice-architecture';
import {
  applyDsl,
  deterministicId,
  parseDsl,
  semanticSignature,
  serializeDsl,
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
});
