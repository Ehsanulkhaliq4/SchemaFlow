import type {
  DiagramDocumentDto,
  RelationshipDto,
  RelationshipKind,
} from '../../core/api/api.models';

export type RelationshipVisibility = 'DATABASE_ONLY' | 'APPLICATION_ONLY' | 'ALL';

/**
 * The only description of a rendered relationship edge. IDs come straight from
 * the canonical document and never change when nodes move, zoom or re-render.
 */
export interface RelationshipEdgeSpec {
  id: string;
  sourceTableId: string;
  sourceColumnId: string;
  targetTableId: string;
  targetColumnId: string;
  kind: RelationshipKind;
  label: string;
  color: string;
  vertices: Array<{ x: number; y: number }>;
}

export function relationshipIdsForMovedTables(
  specs: RelationshipEdgeSpec[],
  movedTableIds: ReadonlySet<string>,
): Set<string> {
  return new Set(
    specs
      .filter(
        (spec) =>
          movedTableIds.has(spec.sourceTableId) || movedTableIds.has(spec.targetTableId),
      )
      .map((spec) => spec.id),
  );
}

export interface SanitizedRelationships {
  relationships: RelationshipDto[];
  removedIds: string[];
  duplicateIds: number;
  orphaned: number;
  duplicateConnections: number;
}

type ConnectionFields = Pick<
  RelationshipDto,
  'kind' | 'sourceTableId' | 'sourceColumnId' | 'targetTableId' | 'targetColumnId'
>;

/** Logical identity of a relationship: nodes and columns, never node positions. */
export function relationshipKey(relationship: ConnectionFields): string {
  return [
    relationship.kind,
    relationship.sourceTableId,
    relationship.sourceColumnId,
    relationship.targetTableId,
    relationship.targetColumnId,
  ].join('|');
}

/**
 * Canonical identity used for deduplication. A physical FK drawn backwards is
 * still the same constraint, so DATABASE endpoint pairs are sorted; APPLICATION
 * joins keep the direction of the query.
 */
export function canonicalRelationshipKey(relationship: ConnectionFields): string {
  if (relationship.kind !== 'DATABASE') {
    return relationshipKey(relationship);
  }
  const forward = [
    relationship.sourceTableId,
    relationship.sourceColumnId,
    relationship.targetTableId,
    relationship.targetColumnId,
  ].join('|');
  const reverse = [
    relationship.targetTableId,
    relationship.targetColumnId,
    relationship.sourceTableId,
    relationship.sourceColumnId,
  ].join('|');
  return `${relationship.kind}|${forward <= reverse ? forward : reverse}`;
}

export function relationshipColor(relationship: RelationshipDto): string {
  // Database FKs are solid blue; application joins are amber and dashed.
  return relationship.kind === 'DATABASE' ? '#3f51b5' : '#f59e0b';
}

export function relationshipStrokeDasharray(kind: RelationshipKind): string {
  return kind === 'APPLICATION' ? '6 5' : 'none';
}

export function relationshipLabel(
  relationship: RelationshipDto,
  warning: string | null = null,
): string {
  if (relationship.kind === 'APPLICATION') {
    return `APPLICATION JOIN${warning ? ' ⚠' : ''}`;
  }
  return `${relationship.name ?? relationship.cardinality.replaceAll('_', ' ').toLowerCase()}${warning ? ' ⚠' : ''}`;
}

/**
 * Repairs persisted diagrams: drops edges with duplicate IDs, edges whose
 * tables/columns no longer exist and repeated logical connections. Valid
 * relationships — including multiple ones between the same tables on
 * different columns — are kept in their original order with their original ID.
 */
export function sanitizeRelationships(document: DiagramDocumentDto): SanitizedRelationships {
  const tables = new Map(document.tables.map((table) => [table.id, table]));
  const seenIds = new Set<string>();
  const seenConnections = new Set<string>();
  const relationships: RelationshipDto[] = [];
  const removedIds: string[] = [];
  let duplicateIds = 0;
  let orphaned = 0;
  let duplicateConnections = 0;

  for (const relationship of document.relationships) {
    const source = tables.get(relationship.sourceTableId);
    const target = tables.get(relationship.targetTableId);
    const valid =
      !!relationship.id &&
      !!source &&
      !!target &&
      source.columns.some((column) => column.id === relationship.sourceColumnId) &&
      target.columns.some((column) => column.id === relationship.targetColumnId);

    if (!valid) {
      orphaned += 1;
      removedIds.push(relationship.id);
      continue;
    }
    if (seenIds.has(relationship.id)) {
      duplicateIds += 1;
      removedIds.push(relationship.id);
      continue;
    }
    const key = canonicalRelationshipKey(relationship);
    if (seenConnections.has(key)) {
      duplicateConnections += 1;
      removedIds.push(relationship.id);
      continue;
    }
    seenIds.add(relationship.id);
    seenConnections.add(key);
    relationships.push(relationship);
  }

  return { relationships, removedIds, duplicateIds, orphaned, duplicateConnections };
}

/** Returns a document with invalid/ghost relationships removed. No valid edge is changed. */
export function repairRelationships(document: DiagramDocumentDto): DiagramDocumentDto {
  const { relationships, removedIds } = sanitizeRelationships(document);
  return removedIds.length === 0 ? document : { ...document, relationships };
}

/**
 * True when a relationship already exists for the exact column pair. Physical
 * foreign keys are compared in both directions (a FK drawn backwards is still
 * the same constraint); application joins keep their direction.
 */
export function isDuplicateConnection(
  document: DiagramDocumentDto,
  sourceTableId: string,
  sourceColumnId: string,
  targetTableId: string,
  targetColumnId: string,
  kind: RelationshipKind = 'DATABASE',
  excludeId?: string,
): boolean {
  return document.relationships.some((relationship) => {
    if (relationship.kind !== kind || relationship.id === excludeId) {
      return false;
    }
    const forward =
      relationship.sourceTableId === sourceTableId &&
      relationship.sourceColumnId === sourceColumnId &&
      relationship.targetTableId === targetTableId &&
      relationship.targetColumnId === targetColumnId;
    if (forward) {
      return true;
    }
    return (
      kind === 'DATABASE' &&
      relationship.sourceTableId === targetTableId &&
      relationship.sourceColumnId === targetColumnId &&
      relationship.targetTableId === sourceTableId &&
      relationship.targetColumnId === sourceColumnId
    );
  });
}

/** Projects canonical relationships into the exact edges that may be rendered. */
export function relationshipEdgeSpecs(
  document: DiagramDocumentDto,
  visibility: RelationshipVisibility,
  hiddenServiceIds: readonly string[] = [],
): RelationshipEdgeSpec[] {
  const hidden = new Set(hiddenServiceIds);
  const tableMeta = document.canvas.tableMeta ?? {};
  const tableService = new Map(
    document.tables.map((table) => [
      table.id,
      tableMeta[table.id]?.serviceId ?? table.serviceId ?? null,
    ]),
  );
  const { relationships } = sanitizeRelationships(document);

  return relationships
    .filter((relationship) => {
      if (
        visibility !== 'ALL' &&
        relationship.kind !== (visibility === 'DATABASE_ONLY' ? 'DATABASE' : 'APPLICATION')
      ) {
        return false;
      }
      const sourceService = tableService.get(relationship.sourceTableId) ?? null;
      const targetService = tableService.get(relationship.targetTableId) ?? null;
      if (sourceService && hidden.has(sourceService)) {
        return false;
      }
      if (targetService && hidden.has(targetService)) {
        return false;
      }
      return true;
    })
    .map((relationship) => ({
      id: relationship.id,
      sourceTableId: relationship.sourceTableId,
      sourceColumnId: relationship.sourceColumnId,
      targetTableId: relationship.targetTableId,
      targetColumnId: relationship.targetColumnId,
      kind: relationship.kind,
      label: relationshipLabel(
        relationship,
        document.canvas.relationshipMeta?.[relationship.id]?.warning ?? null,
      ),
      color: relationshipColor(relationship),
      vertices: document.canvas.relationshipMeta?.[relationship.id]?.routeVertices ?? [],
    }));
}

/** Stable signature that deliberately excludes node coordinates and viewport. */
export function edgeSignature(specs: readonly RelationshipEdgeSpec[]): string {
  return JSON.stringify(specs);
}

/** Port layout depends only on columns and width — never on node movement. */
export function portSignature(
  table: Pick<DiagramDocumentDto['tables'][number], 'id' | 'width' | 'columns'>,
): string {
  return `${table.width}:${table.columns.map((column) => column.id).join(',')}`;
}
