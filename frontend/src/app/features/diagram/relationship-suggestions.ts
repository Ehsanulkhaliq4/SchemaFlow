import type {
  Cardinality,
  ColumnDto,
  DiagramDocumentDto,
  JoinType,
  RelationshipDto,
  RelationshipKind,
  TableDto,
} from '../../core/api/api.models';
import {
  databaseIdForTable,
  newRelationship,
} from './diagram.commands';

export type SuggestionConfidence = 'high' | 'medium' | 'low';

export interface RelationshipSuggestion {
  id: string;
  sourceTableId: string;
  sourceColumnId: string;
  targetTableId: string;
  targetColumnId: string;
  sourceTableName: string;
  sourceColumnName: string;
  targetTableName: string;
  targetColumnName: string;
  kind: RelationshipKind;
  cardinality: Cardinality;
  confidence: number;
  confidenceLevel: SuggestionConfidence;
  optional: boolean;
  identifying: boolean;
  selfReference: boolean;
  manyToMany: boolean;
  junctionTableId: string | null;
  junctionTableName: string | null;
  title: string;
  summary: string;
  reasons: string[];
  suggestedName: string | null;
  joinType: JoinType | null;
}

const SELF_REFERENCE_HINTS = new Set([
  'parent',
  'manager',
  'supervisor',
  'leader',
  'owner',
  'mentor',
  'referrer',
  'sponsor',
  'approver',
  'reviewer',
  'delegate',
  'deputy',
]);

type TypeMatch = 'exact' | 'compatible' | 'loose' | 'incompatible';

interface ResolvedReference {
  targetTable: TableDto;
  targetColumn: ColumnDto;
  explicit: boolean;
  nameBased: boolean;
  selfHint: boolean;
  typeMatch: TypeMatch;
  reasons: string[];
  score: number;
}

function toSnake(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function singularize(word: string): string {
  if (word.endsWith('ies') && word.length > 3) {
    return `${word.slice(0, -3)}y`;
  }
  if (/(ses|xes|zes|ches|shes)$/.test(word)) {
    return word.slice(0, -2);
  }
  if (word.endsWith('s') && !word.endsWith('ss')) {
    return word.slice(0, -1);
  }
  return word;
}

function tableNameForms(name: string): string[] {
  const bare = toSnake(name.split('.').at(-1) ?? name);
  const singular = singularize(bare);
  const forms = new Set([bare, singular, bare.replace(/_/g, ''), singular.replace(/_/g, '')]);
  return [...forms].filter(Boolean);
}

function columnNameBase(columnName: string): { base: string; hasSuffix: boolean } | null {
  const snake = toSnake(columnName);
  const match = /^(.+?)_(id|uuid|fk|key)$/.exec(snake);
  if (!match) {
    return null;
  }
  const base = match[1].replace(/^(?:fk|ref)_/, '').replace(/_+$/g, '');
  if (!base) {
    return null;
  }
  return { base, hasSuffix: true };
}

function compact(value: string): string {
  return value.replace(/[^a-z0-9]/g, '');
}

function normalizeSqlFamily(dataType: string): string {
  const type = dataType.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^(bigserial|serial|smallserial|bigint|int|integer|smallint|tinyint|number|numeric|decimal|float|double|real)\b/.test(type)) {
    return 'numeric';
  }
  if (/^(bool|boolean)\b/.test(type)) {
    return 'boolean';
  }
  if (/^uuid\b/.test(type)) {
    return 'uuid';
  }
  if (/^(string|varchar|character varying|text|char|clob)\b/.test(type)) {
    return 'string';
  }
  if (/^(timestamp|timestamptz|date|time|datetime)/.test(type)) {
    return 'temporal';
  }
  if (/^json/.test(type)) {
    return 'json';
  }
  if (/^(bytea|blob|binary)/.test(type)) {
    return 'binary';
  }
  return type;
}

function sqlBaseType(dataType: string): string {
  return dataType.trim().toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ');
}

function typeMatch(sourceType: string, targetType: string): TypeMatch {
  if (sqlBaseType(sourceType) === sqlBaseType(targetType)) {
    return 'exact';
  }
  const sourceFamily = normalizeSqlFamily(sourceType);
  const targetFamily = normalizeSqlFamily(targetType);
  if (sourceFamily === targetFamily) {
    return 'compatible';
  }
  const sourceLower = sourceType.toLowerCase();
  const targetLower = targetType.toLowerCase();
  if (
    (sourceFamily === 'uuid' && targetFamily === 'string' && /\(36\)/.test(targetLower)) ||
    (targetFamily === 'uuid' && sourceFamily === 'string' && /\(36\)/.test(sourceLower))
  ) {
    return 'loose';
  }
  return 'incompatible';
}

function confidenceLevel(confidence: number): SuggestionConfidence {
  if (confidence >= 75) {
    return 'high';
  }
  if (confidence >= 55) {
    return 'medium';
  }
  return 'low';
}

function defaultTargetColumn(table: TableDto): ColumnDto | null {
  const primary = table.columns.filter((column) => column.primaryKey);
  if (primary.length === 1) {
    return primary[0];
  }
  const namedId = table.columns.find((column) => toSnake(column.name) === 'id');
  if (namedId) {
    return namedId;
  }
  const unique = table.columns.filter((column) => column.unique);
  return unique.length === 1 ? unique[0] : null;
}

function metadataValue(
  document: DiagramDocumentDto,
  columnId: string,
  keys: string[],
): string | null {
  const metadata = document.canvas.columnMeta?.[columnId]?.metadata ?? {};
  for (const key of keys) {
    const value = metadata[key];
    if (value) {
      return value;
    }
  }
  return null;
}

function explicitReference(
  document: DiagramDocumentDto,
  sourceTable: TableDto,
  column: ColumnDto,
): { table: TableDto; column: ColumnDto } | null {
  const rawTable = metadataValue(document, column.id, ['referencesTable', 'referencestable']);
  if (!rawTable) {
    return null;
  }
  const table =
    document.tables.find((item) => item.id === rawTable) ??
    document.tables.find((item) => item.name.toLowerCase() === rawTable.toLowerCase());
  if (!table) {
    return null;
  }
  const rawColumn = metadataValue(document, column.id, ['referencesColumn', 'referencescolumn']);
  const targetColumn = rawColumn
    ? table.columns.find(
        (item) => item.id === rawColumn || item.name.toLowerCase() === rawColumn.toLowerCase(),
      )
    : defaultTargetColumn(table);
  if (!targetColumn) {
    return null;
  }
  if (table.id === sourceTable.id && targetColumn.id === column.id) {
    return null;
  }
  return { table, column: targetColumn };
}

function resolveReference(
  document: DiagramDocumentDto,
  sourceTable: TableDto,
  column: ColumnDto,
): ResolvedReference | null {
  const explicit = explicitReference(document, sourceTable, column);
  if (explicit) {
    const type = typeMatch(column.dataType, explicit.column.dataType);
    const reasons = [
      `Column metadata points to ${explicit.table.name}.${explicit.column.name}.`,
    ];
    if (type === 'incompatible') {
      reasons.push(
        `Types differ (${column.dataType} vs ${explicit.column.dataType}) — verify before accepting.`,
      );
    } else {
      reasons.push(`Data type ${column.dataType} is compatible with ${explicit.table.name}.${explicit.column.name}.`);
    }
    if (explicit.table.id === sourceTable.id) {
      reasons.push(`Self-reference within ${sourceTable.name}.`);
    }
    return {
      targetTable: explicit.table,
      targetColumn: explicit.column,
      explicit: true,
      nameBased: false,
      selfHint: false,
      typeMatch: type,
      reasons,
      score: type === 'incompatible' ? 80 : 96,
    };
  }

  const parsed = columnNameBase(column.name);
  if (!parsed) {
    return null;
  }

  const matchedTables = document.tables.filter((table) =>
    tableNameForms(table.name).includes(parsed.base) ||
    tableNameForms(table.name).includes(compact(parsed.base)),
  );
  let candidates = matchedTables;
  let selfHint = false;
  let nameBased = false;
  if (candidates.length === 0 && SELF_REFERENCE_HINTS.has(parsed.base)) {
    candidates = [sourceTable];
    selfHint = true;
  }
  if (candidates.length === 0) {
    return null;
  }
  if (candidates.length > 1) {
    // Only disambiguate when exactly one candidate is type compatible.
    const compatible = candidates.filter(
      (table) => {
        const target = defaultTargetColumn(table);
        return !!target && typeMatch(column.dataType, target.dataType) !== 'incompatible';
      },
    );
    if (compatible.length !== 1) {
      return null;
    }
    candidates = compatible;
  }
  const targetTable = candidates[0];
  const targetColumn = defaultTargetColumn(targetTable);
  if (!targetColumn) {
    return null;
  }
  if (targetTable.id === sourceTable.id && targetColumn.id === column.id) {
    return null;
  }
  const nameMatch = !selfHint;
  nameBased = true;
  const type = typeMatch(column.dataType, targetColumn.dataType);
  if (type === 'incompatible' && !selfHint) {
    return null;
  }

  let score = 44;
  const reasons: string[] = [];
  if (parsed.hasSuffix) {
    score += 12;
    reasons.push(`Column name “${column.name}” uses the conventional foreign-key suffix.`);
  }
  if (selfHint) {
    score += 14;
    reasons.push(`“${column.name}” suggests a self-referencing hierarchy inside ${sourceTable.name}.`);
  } else if (nameMatch) {
    score += 18;
    reasons.push(`Name matches table ${targetTable.name}.`);
  }
  if (targetTable.id === sourceTable.id) {
    score += 3;
    reasons.push(`Self-referencing relationship within ${targetTable.name}.`);
  }
  const primaryKeys = targetTable.columns.filter((item) => item.primaryKey);
  if (primaryKeys.length === 1 && primaryKeys[0].id === targetColumn.id) {
    score += 10;
    reasons.push(`Targets the primary key ${targetTable.name}.${targetColumn.name}.`);
  } else if (targetColumn.primaryKey) {
    score += 6;
    reasons.push(`Targets key column ${targetTable.name}.${targetColumn.name}.`);
  } else if (targetColumn.unique) {
    score += 4;
    reasons.push(`Targets unique column ${targetTable.name}.${targetColumn.name}.`);
  }
  if (type === 'exact') {
    score += 10;
    reasons.push(`Data type ${column.dataType} exactly matches ${targetTable.name}.${targetColumn.name}.`);
  } else if (type === 'compatible' || type === 'loose') {
    score += type === 'compatible' ? 6 : 1;
    reasons.push(`Data type ${column.dataType} is compatible with ${targetTable.name}.${targetColumn.name} (${targetColumn.dataType}).`);
  } else if (selfHint) {
    score -= 12;
    reasons.push(`Data types differ (${column.dataType} vs ${targetColumn.dataType}); review the target column.`);
  }
  if (document.canvas.columnMeta?.[column.id]?.foreignKey) {
    score += 4;
    reasons.push('Column is already marked as a foreign key.');
  }
  if (column.primaryKey) {
    score += 2;
    reasons.push('Column is part of the primary key — relationship may be identifying.');
  }
  if (column.unique && !column.primaryKey) {
    score += 2;
    reasons.push('Unique column — suggests a one-to-one relationship.');
  }
  score = Math.min(92, score);
  if (score < 55) {
    return null;
  }
  return {
    targetTable,
    targetColumn,
    explicit: false,
    nameBased,
    selfHint,
    typeMatch: type,
    reasons,
    score,
  };
}

function endpointPairKey(
  sourceTableId: string,
  sourceColumnId: string,
  targetTableId: string,
  targetColumnId: string,
): string {
  const forward = `${sourceTableId}|${sourceColumnId}|${targetTableId}|${targetColumnId}`;
  const reverse = `${targetTableId}|${targetColumnId}|${sourceTableId}|${sourceColumnId}`;
  return forward <= reverse ? forward : reverse;
}

function existingEndpointPairs(document: DiagramDocumentDto): Set<string> {
  return new Set(
    document.relationships.map((relationship) =>
      endpointPairKey(
        relationship.sourceTableId,
        relationship.sourceColumnId,
        relationship.targetTableId,
        relationship.targetColumnId,
      ),
    ),
  );
}

function tablesAlreadyLinked(document: DiagramDocumentDto, firstId: string, secondId: string): boolean {
  return document.relationships.some(
    (relationship) =>
      (relationship.sourceTableId === firstId && relationship.targetTableId === secondId) ||
      (relationship.sourceTableId === secondId && relationship.targetTableId === firstId),
  );
}

function isAuditColumn(name: string): boolean {
  return /^(created_at|updated_at|deleted_at|created_on|updated_on|created_by|updated_by)$/i.test(
    toSnake(name),
  );
}

function suggestionId(
  kind: RelationshipKind,
  sourceTableId: string,
  sourceColumnId: string,
  targetTableId: string,
  targetColumnId: string,
  extra = '',
): string {
  return `suggestion:${kind}:${sourceTableId}:${sourceColumnId}:${targetTableId}:${targetColumnId}${extra}`;
}

function buildReasonSummary(
  sourceTable: TableDto,
  sourceColumn: ColumnDto,
  targetTable: TableDto,
  targetColumn: ColumnDto,
  kind: RelationshipKind,
  reasons: string[],
): string {
  const direction = `${sourceTable.name}.${sourceColumn.name} → ${targetTable.name}.${targetColumn.name}`;
  const suffix = kind === 'APPLICATION' ? ' (logical application join)' : '';
  return `${direction}${suffix}: ${reasons[0] ?? 'Schema metadata match.'}`;
}

export function suggestRelationships(document: DiagramDocumentDto): RelationshipSuggestion[] {
  if (document.tables.length === 0) {
    return [];
  }
  const existingPairs = existingEndpointPairs(document);
  const suggestions = new Map<string, RelationshipSuggestion>();

  const addSuggestion = (suggestion: RelationshipSuggestion): void => {
    if (suggestion.confidence < 55) {
      return;
    }
    const pair = endpointPairKey(
      suggestion.sourceTableId,
      suggestion.sourceColumnId,
      suggestion.targetTableId,
      suggestion.targetColumnId,
    );
    if (existingPairs.has(pair)) {
      return;
    }
    const key = `${pair}|${suggestion.kind}|${suggestion.cardinality}`;
    const current = suggestions.get(key);
    if (!current || suggestion.confidence > current.confidence) {
      suggestions.set(key, suggestion);
    }
  };

  for (const sourceTable of document.tables) {
    for (const column of sourceTable.columns) {
      if (sourceTable.columns.length === 1 && column.primaryKey) {
        continue;
      }
      const resolved = resolveReference(document, sourceTable, column);
      if (!resolved) {
        continue;
      }
      const { targetTable, targetColumn } = resolved;
      const sameTable = targetTable.id === sourceTable.id;
      const kind: RelationshipKind =
        databaseIdForTable(document, sourceTable.id) === databaseIdForTable(document, targetTable.id)
          ? 'DATABASE'
          : 'APPLICATION';
      const reasons = [...resolved.reasons];
      if (kind === 'APPLICATION') {
        reasons.push('Tables belong to different databases — suggested as a logical application join.');
      }
      const cardinality: Cardinality =
        column.unique || (column.primaryKey && !sameTable && targetColumn.primaryKey)
          ? 'ONE_TO_ONE'
          : 'MANY_TO_ONE';
      const optional = column.nullable;
      reasons.push(
        optional
          ? 'Nullable column — relationship is optional.'
          : 'NOT NULL column — relationship is mandatory.',
      );
      if (column.primaryKey) {
        reasons.push('Column is part of the primary key — identifying relationship.');
      }
      if (
        !sameTable &&
        tablesAlreadyLinked(document, sourceTable.id, targetTable.id)
      ) {
        reasons.push(
          `Adds a distinct link between ${sourceTable.name} and ${targetTable.name} on different columns.`,
        );
      }
      const confidence = Math.min(resolved.explicit ? 96 : 90, resolved.score);
      const suggestedName =
        kind === 'APPLICATION' ? `${sourceTable.name}_${targetTable.name}` : null;
      addSuggestion({
        id: suggestionId(
          kind,
          sourceTable.id,
          column.id,
          targetTable.id,
          targetColumn.id,
        ),
        sourceTableId: sourceTable.id,
        sourceColumnId: column.id,
        targetTableId: targetTable.id,
        targetColumnId: targetColumn.id,
        sourceTableName: sourceTable.name,
        sourceColumnName: column.name,
        targetTableName: targetTable.name,
        targetColumnName: targetColumn.name,
        kind,
        cardinality,
        confidence,
        confidenceLevel: confidenceLevel(confidence),
        optional,
        identifying: column.primaryKey,
        selfReference: sameTable,
        manyToMany: false,
        junctionTableId: null,
        junctionTableName: null,
        title: `${sourceTable.name}.${column.name} → ${targetTable.name}.${targetColumn.name}`,
        summary: buildReasonSummary(
          sourceTable,
          column,
          targetTable,
          targetColumn,
          kind,
          reasons,
        ),
        reasons,
        suggestedName,
        joinType: kind === 'APPLICATION' ? 'INNER' : null,
      });
    }
  }

  // Many-to-many: recognize junction tables with two distinct foreign-key
  // columns targeting two different tables.
  for (const junction of document.tables) {
    const resolvedByTarget = new Map<string, { column: ColumnDto; reference: ResolvedReference }>();
    let ambiguous = false;
    for (const column of junction.columns) {
      const reference = resolveReference(document, junction, column);
      if (!reference || reference.targetTable.id === junction.id) {
        continue;
      }
      if (resolvedByTarget.has(reference.targetTable.id)) {
        ambiguous = true;
        continue;
      }
      resolvedByTarget.set(reference.targetTable.id, { column, reference });
    }
    if (ambiguous || resolvedByTarget.size !== 2) {
      continue;
    }
    const entries = [...resolvedByTarget.values()];
    const [first, second] = entries;
    const fkColumns = new Set(entries.map((entry) => entry.column.id));
    const compositePk = entries.every((entry) => entry.column.primaryKey);
    const meaningfulExtras = junction.columns.filter(
      (column) => !fkColumns.has(column.id) && !column.primaryKey && !isAuditColumn(column.name),
    );
    const minimal = meaningfulExtras.length === 0;
    const junctionCompact = compact(junction.name);
    const tableOneCompact = compact(singularize(toSnake(first.reference.targetTable.name.split('.').at(-1) ?? '')));
    const tableTwoCompact = compact(singularize(toSnake(second.reference.targetTable.name.split('.').at(-1) ?? '')));
    const nameMatchesBoth =
      !!tableOneCompact &&
      !!tableTwoCompact &&
      junctionCompact.includes(tableOneCompact) &&
      junctionCompact.includes(tableTwoCompact);
    const signals = [compositePk, minimal, nameMatchesBoth].filter(Boolean).length;
    if (signals === 0) {
      continue;
    }
    const tableA = first.reference.targetTable;
    const tableB = second.reference.targetTable;
    const columnA = first.reference.targetColumn;
    const columnB = second.reference.targetColumn;
    const ordered = tableA.name.localeCompare(tableB.name) <= 0
      ? { source: { table: tableA, column: columnA, fk: first.column }, target: { table: tableB, column: columnB, fk: second.column } }
      : { source: { table: tableB, column: columnB, fk: second.column }, target: { table: tableA, column: columnA, fk: first.column } };
    const sourceTable = ordered.source.table;
    const sourceColumn = ordered.source.column;
    const targetTable = ordered.target.table;
    const targetColumn = ordered.target.column;
    if (
      sourceTable.id === targetTable.id ||
      tablesAlreadyLinked(document, sourceTable.id, targetTable.id)
    ) {
      continue;
    }
    const pair = endpointPairKey(
      sourceTable.id,
      sourceColumn.id,
      targetTable.id,
      targetColumn.id,
    );
    if (existingPairs.has(pair)) {
      continue;
    }
    const existingJunctionLinks = document.relationships.filter(
      (relationship) =>
        relationship.sourceTableId === junction.id ||
        relationship.targetTableId === junction.id,
    ).length;
    if (existingJunctionLinks >= 2) {
      continue;
    }

    let confidence = 58;
    const reasons: string[] = [];
    reasons.push(
      `Junction table ${junction.name} links ${sourceTable.name} and ${targetTable.name} through ${ordered.source.fk.name} and ${ordered.target.fk.name}.`,
    );
    if (compositePk) {
      confidence += 12;
      reasons.push('Both foreign-key columns form the junction primary key.');
    }
    if (nameMatchesBoth) {
      confidence += 16;
      reasons.push(`Junction table name “${junction.name}” combines both entity names.`);
    }
    if (minimal) {
      confidence += 8;
      reasons.push('Junction table contains no extra business columns.');
    }
    if (first.reference.score >= 70 && second.reference.score >= 70) {
      confidence += 8;
      reasons.push('Both referencing columns resolve strongly by name and type.');
    } else {
      confidence += 2;
    }
    confidence = Math.min(90, confidence);
    if (confidence < 60) {
      continue;
    }
    const fkReasons = [
      ...first.reference.reasons,
      ...second.reference.reasons,
    ].slice(0, 2);
    reasons.push(...fkReasons);
    const suggestedName = `${sourceTable.name}_${targetTable.name}`;
    addSuggestion({
      id: suggestionId(
        'APPLICATION',
        sourceTable.id,
        sourceColumn.id,
        targetTable.id,
        targetColumn.id,
        `:via:${junction.id}`,
      ),
      sourceTableId: sourceTable.id,
      sourceColumnId: sourceColumn.id,
      targetTableId: targetTable.id,
      targetColumnId: targetColumn.id,
      sourceTableName: sourceTable.name,
      sourceColumnName: sourceColumn.name,
      targetTableName: targetTable.name,
      targetColumnName: targetColumn.name,
      kind: 'APPLICATION',
      cardinality: 'MANY_TO_MANY',
      confidence,
      confidenceLevel: confidenceLevel(confidence),
      optional: false,
      identifying: false,
      selfReference: false,
      manyToMany: true,
      junctionTableId: junction.id,
      junctionTableName: junction.name,
      title: `${sourceTable.name} ↔ ${targetTable.name} (via ${junction.name})`,
      summary: `${sourceTable.name} and ${targetTable.name} are many-to-many through ${junction.name}.`,
      reasons,
      suggestedName,
      joinType: 'INNER',
    });
  }

  return [...suggestions.values()].sort(
    (left, right) =>
      right.confidence - left.confidence ||
      left.title.localeCompare(right.title) ||
      left.id.localeCompare(right.id),
  );
}

export function suggestionPreviewColor(suggestion: RelationshipSuggestion): string {
  if (suggestion.manyToMany) {
    return '#7c3aed';
  }
  return suggestion.confidenceLevel === 'high' ? '#2563eb' : '#d97706';
}

export function suggestionConfidenceLabel(level: SuggestionConfidence): string {
  switch (level) {
    case 'high':
      return 'High confidence';
    case 'medium':
      return 'Medium confidence';
    default:
      return 'Low confidence';
  }
}

export function suggestionToRelationship(
  suggestion: RelationshipSuggestion,
): RelationshipDto {
  const relationship = newRelationship(
    suggestion.sourceTableId,
    suggestion.sourceColumnId,
    suggestion.targetTableId,
    suggestion.targetColumnId,
    suggestion.kind,
  );
  return {
    ...relationship,
    cardinality: suggestion.cardinality,
    name: suggestion.suggestedName,
    description: suggestion.summary,
    joinType: suggestion.kind === 'APPLICATION' ? (suggestion.joinType ?? 'INNER') : null,
  };
}
