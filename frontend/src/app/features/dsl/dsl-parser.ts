import type {
  CanvasStateDto,
  Cardinality,
  ColumnDto,
  ColumnVisualMeta,
  DiagramDocumentDto,
  DslDiagnostic,
  DslPosition,
  DslSourceMap,
  JoinType,
  ReferentialAction,
  RelationshipDto,
  RelationshipVisualMeta,
  ServiceMeta,
  TableDto,
  TableVisualMeta,
} from '../../core/api/api.models';
import { emptyDocument } from '../diagram/diagram.commands';
import type { DslParseResult } from './dsl.models';

const SERVICE_COLORS = [
  '#60a5fa',
  '#a78bfa',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#22d3ee',
  '#fb923c',
];

interface ServiceDraft extends ServiceMeta {}

interface TableDraft extends TableDto {
  serviceName: string | null;
  line: number;
}

interface PendingRelationship {
  source: DslEndpoint;
  target: DslEndpoint;
  kind: 'DATABASE' | 'APPLICATION';
  metadata: Record<string, string>;
  comment: string | null;
  position: DslPosition;
}

interface DslEndpoint {
  service: string | null;
  table: string;
  column: string;
}

interface ParsedColumn {
  column: ColumnDto;
  foreignKey: boolean;
  metadata: Record<string, string>;
  comment: string | null;
  position: DslPosition;
}

/** Deterministic UUID-shaped ids keep canvas selections stable across reparses. */
export function deterministicId(kind: string, key: string): string {
  const source = `${kind}|${key.toLowerCase()}`;
  const hash = (seed: number): number => {
    let value = (2166136261 ^ seed) >>> 0;
    for (let index = 0; index < source.length; index += 1) {
      value = Math.imul(value ^ source.charCodeAt(index), 16777619) >>> 0;
    }
    return value;
  };
  const bytes = new Uint8Array(16);
  for (let word = 0; word < 4; word += 1) {
    const value = hash((word + 1) * 0x9e3779b1);
    bytes[word * 4] = (value >>> 24) & 0xff;
    bytes[word * 4 + 1] = (value >>> 16) & 0xff;
    bytes[word * 4 + 2] = (value >>> 8) & 0xff;
    bytes[word * 4 + 3] = value & 0xff;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Split on a delimiter only outside quotes, brackets and parentheses. */
export function splitTopLevel(input: string, delimiter = ','): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quote) {
      if (char === quote && input[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '(' || char === '[' || char === '{') {
      depth += 1;
      continue;
    }
    if (char === ')' || char === ']' || char === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (char === delimiter && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts.filter((part) => part.length > 0);
}

/** Remove a trailing DSL comment while preserving quoted text and bracket metadata. */
export function stripDslComment(
  line: string,
): { code: string; comment: string | null } {
  let quote: string | null = null;
  let bracketDepth = 0;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === quote && line[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '[') {
      bracketDepth += 1;
      continue;
    }
    if (char === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (bracketDepth > 0) {
      continue;
    }
    const startsLineComment =
      char === '#' ||
      (char === '/' && line[i + 1] === '/') ||
      (char === '-' && line[i + 1] === '-');
    if (startsLineComment) {
      const markerLength = char === '#' ? 1 : 2;
      return {
        code: line.slice(0, i).trimEnd(),
        comment: line.slice(i + markerLength).trim(),
      };
    }
  }
  return { code: line, comment: null };
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if (
      (first === '"' && last === '"') ||
      (first === "'" && last === "'") ||
      (first === '`' && last === '`')
    ) {
      return trimmed.slice(1, -1).replace(/\\(["'`])/g, '$1');
    }
  }
  return trimmed;
}

export function parseDslMetadata(raw: string | null | undefined): Record<string, string> {
  if (!raw) {
    return {};
  }
  const body = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  const metadata: Record<string, string> = {};
  for (const part of splitTopLevel(body)) {
    const separator = part.search(/[:=]/);
    if (separator < 0) {
      const key = part.trim().toLowerCase();
      if (key) {
        metadata[key] = 'true';
      }
      continue;
    }
    const key = part.slice(0, separator).trim().toLowerCase();
    const value = unquote(part.slice(separator + 1));
    if (key) {
      metadata[key] = value;
    }
  }
  return metadata;
}

function extractOption(modifiers: string, name: string): string | null {
  const pattern = new RegExp(
    `\\b${name}\\s*(?:\\(\\s*([^)]*)\\s*\\)|[:=]\\s*("[^"]*"|'[^']*'|[\\w.]+(?:\\([^)]*\\))?)|\\s+("[^"]*"|'[^']*'|[\\w.]+(?:\\([^)]*\\))?))`,
    'i',
  );
  const match = pattern.exec(modifiers);
  if (!match) {
    return null;
  }
  return unquote(match[1] ?? match[2] ?? match[3] ?? '');
}

function hasModifier(modifiers: string, pattern: RegExp): boolean {
  const copy = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  return copy.test(modifiers);
}

export function normalizeDslType(dataType: string): string {
  const type = dataType.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^(bigserial|serial|bigint|int|integer|smallint|number|numeric|decimal)\b/.test(type)) {
    return 'numeric';
  }
  if (/^(bool|boolean)\b/.test(type)) {
    return 'boolean';
  }
  if (/^(string|varchar|character varying|text|char|uuid)\b/.test(type)) {
    return 'string';
  }
  if (/^(timestamp|timestamptz|date|datetime)/.test(type)) {
    return 'temporal';
  }
  if (/^json/.test(type)) {
    return 'json';
  }
  return type;
}

function typesCompatible(left: string, right: string): boolean {
  const a = normalizeDslType(left);
  const b = normalizeDslType(right);
  return a === b || (a === 'numeric' && b === 'string') || (a === 'string' && b === 'numeric');
}

function parseTypeArgs(type: string): Record<string, unknown> {
  const match = /\((\d+)(?:\s*,\s*(\d+))?\)/.exec(type);
  if (!match) {
    return {};
  }
  return match[2] ? { precision: Number(match[1]), scale: Number(match[2]) } : { length: Number(match[1]) };
}

function parseEndpoint(token: string): DslEndpoint | null {
  const cleaned = unquote(token.trim());
  const parts = cleaned.split('.').filter(Boolean);
  if (parts.length < 2) {
    return null;
  }
  const column = parts.at(-1)!;
  const table = parts.at(-2)!;
  const service = parts.length > 2 ? parts.slice(0, -2).join('.') : null;
  return { service, table, column };
}

function parseColumnLine(
  code: string,
  tableId: string,
  ordinal: number,
  position: DslPosition,
  lineComment: string | null,
  baseColumnId?: string,
): ParsedColumn | null {
  const trimmed = code.trim();
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const name = match[1];
  const remainder = match[2];
  const modifierPattern =
    /\b(?:pk|primary\s+key|primary_key|fk|foreign\s+key|foreign_key|unique|nullable|null|not\s+null|identity|default|comment|references)\b|\[/gi;
  modifierPattern.lastIndex = 0;
  const modifierMatch = modifierPattern.exec(remainder);
  const dataType = (modifierMatch ? remainder.slice(0, modifierMatch.index) : remainder).trim();
  if (!dataType) {
    return null;
  }
  const modifiers = modifierMatch ? remainder.slice(modifierMatch.index) : '';
  const bracket = /(\[[^\]]*\])\s*$/.exec(modifiers)?.[1] ?? null;
  const metadata = parseDslMetadata(bracket);
  const primaryKey =
    hasModifier(modifiers, /\b(?:pk|primary\s+key|primary_key)\b/i) || metadata['pk'] === 'true';
  const foreignKey =
    hasModifier(modifiers, /\b(?:fk|foreign\s+key|foreign_key)\b/i) || metadata['fk'] === 'true';
  const unique =
    primaryKey || hasModifier(modifiers, /\bunique\b/i) || metadata['unique'] === 'true';
  const identity =
    hasModifier(modifiers, /\bidentity\b/i) || metadata['identity'] === 'true';
  const explicitNullable = hasModifier(modifiers, /\b(?:nullable|null)\b/i);
  const explicitNotNull = hasModifier(modifiers, /\bnot\s+null\b/i);
  const nullable = primaryKey ? false : explicitNullable || !explicitNotNull;
  const defaultValue = extractOption(modifiers, 'default') ?? metadata['default'] ?? null;
  const comment =
    extractOption(modifiers, 'comment') ?? metadata['comment'] ?? lineComment ?? null;

  return {
    column: {
      id: baseColumnId ?? deterministicId('column', `${tableId}.${name}`),
      name,
      dataType,
      typeArgs: parseTypeArgs(dataType),
      ordinal,
      primaryKey,
      nullable,
      unique,
      identity,
      defaultValue,
      comment,
    },
    foreignKey,
    metadata,
    comment,
    position,
  };
}

function parseRelationshipLine(
  code: string,
  position: DslPosition,
  lineComment: string | null,
): PendingRelationship | null {
  const trimmed = code.trim();
  const endpoint = '(?:"[^"]+"|\'[^\']+\'|[A-Za-z_][\\w.-]*)';
  const match = new RegExp(
    `^(${endpoint})\\s*(<|-)\\s*(${endpoint})\\s*(\\[[^\\]]*\\])?\\s*$`,
  ).exec(trimmed);
  if (!match) {
    return null;
  }
  const source = parseEndpoint(match[1]);
  const target = parseEndpoint(match[3]);
  if (!source || !target) {
    return null;
  }
  const metadata = parseDslMetadata(match[4]);
  return {
    source,
    target,
    kind: match[2] === '<' ? 'DATABASE' : 'APPLICATION',
    metadata,
    comment: metadata['comment'] ?? lineComment ?? null,
    position,
  };
}

function parseServiceHeader(code: string): { name: string; metadata: Record<string, string> } | null {
  const trimmed = code.trim();
  const explicit = /^service\s+/i.test(trimmed);
  const body = explicit ? trimmed.replace(/^service\s+/i, '') : trimmed;
  const match = /^("[^"]+"|'[^']+'|[A-Za-z_][A-Za-z0-9_ .-]*?)\s*(\[[^\]]*\])?\s*\{\s*$/.exec(body);
  if (!match) {
    return null;
  }
  const name = unquote(match[1].trim());
  const metadata = parseDslMetadata(match[2]);
  const looksLikeService =
    explicit ||
    metadata['type'] === 'service' ||
    /\b(DB|DATABASE|SERVICE)\b/i.test(name) ||
    name.includes('-');
  return looksLikeService ? { name, metadata } : null;
}

function parseTableHeader(code: string): { name: string; metadata: Record<string, string> } | null {
  const trimmed = code.trim().replace(/^table\s+/i, '');
  const match = /^("[^"]+"|'[^']+'|[A-Za-z_][A-Za-z0-9_.]*)\s*(\[[^\]]*\])?\s*\{\s*$/.exec(trimmed);
  if (!match) {
    return null;
  }
  return { name: unquote(match[1]), metadata: parseDslMetadata(match[2]) };
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function tableHeight(table: TableDto): number {
  return 34 + Math.max(table.columns.length, 1) * 26 + 2;
}

function defaultPositions(tables: TableDraft[], services: ServiceDraft[]): void {
  services.forEach((service, serviceIndex) => {
    const group = tables.filter((table) => table.serviceId === service.id);
    group.forEach((table, tableIndex) => {
      table.x = 100 + serviceIndex * 980 + (tableIndex % 3) * 320;
      table.y = 180 + Math.floor(tableIndex / 3) * 330;
    });
    const first = group[0];
    if (!first) {
      service.x = 60 + serviceIndex * 980;
      service.y = 90;
      service.width = 960;
      service.height = 220;
      return;
    }
    const minX = Math.min(...group.map((table) => table.x));
    const minY = Math.min(...group.map((table) => table.y));
    const maxX = Math.max(...group.map((table) => table.x + table.width));
    const maxY = Math.max(...group.map((table) => table.y + tableHeight(table)));
    service.x = minX - 40;
    service.y = minY - 90;
    service.width = maxX - minX + 80;
    service.height = maxY - minY + 120;
  });
  tables
    .filter((table) => !table.serviceId)
    .forEach((table, index) => {
      table.x = 100 + (index % 4) * 320;
      table.y = 180 + Math.floor(index / 4) * 330;
    });
}

function cardinalityFrom(metadata: Record<string, string>): Cardinality {
  const raw = (metadata['cardinality'] ?? metadata['card'] ?? 'many-to-one')
    .toUpperCase()
    .replace(/[-\s]/g, '_');
  const aliases: Record<string, Cardinality> = {
    '1:1': 'ONE_TO_ONE',
    '1:MANY': 'ONE_TO_MANY',
    '1:N': 'ONE_TO_MANY',
    'MANY:1': 'MANY_TO_ONE',
    'N:1': 'MANY_TO_ONE',
    'MANY:MANY': 'MANY_TO_MANY',
    'N:M': 'MANY_TO_MANY',
  };
  const value = aliases[raw] ?? raw;
  const allowed: Cardinality[] = ['ONE_TO_ONE', 'ONE_TO_MANY', 'MANY_TO_ONE', 'MANY_TO_MANY'];
  return allowed.includes(value as Cardinality) ? (value as Cardinality) : 'MANY_TO_ONE';
}

function joinTypeFrom(metadata: Record<string, string>): JoinType {
  const value = (metadata['join'] ?? metadata['jointype'] ?? 'INNER')
    .toUpperCase()
    .replace(/[-\s]/g, '_');
  const allowed: JoinType[] = ['INNER', 'LEFT', 'RIGHT', 'FULL_OUTER'];
  return allowed.includes(value as JoinType) ? (value as JoinType) : 'INNER';
}

function referentialFrom(metadata: Record<string, string>, key: string): ReferentialAction | null {
  const value = metadata[key]?.toUpperCase().replace(/[-\s]/g, '_');
  const aliases: Record<string, ReferentialAction> = {
    CASCADE: 'CASCADE',
    RESTRICT: 'RESTRICT',
    SETNULL: 'SET_NULL',
    SET_DEFAULT: 'SET_DEFAULT',
    NOACTION: 'NO_ACTION',
  };
  const resolved = aliases[value ?? ''] ?? value;
  const allowed: ReferentialAction[] = [
    'NO_ACTION',
    'RESTRICT',
    'CASCADE',
    'SET_NULL',
    'SET_DEFAULT',
  ];
  return resolved && allowed.includes(resolved as ReferentialAction)
    ? (resolved as ReferentialAction)
    : null;
}

export interface ParseDslOptions {
  base?: DiagramDocumentDto | null;
}

/** Parse the DSL into the canonical document plus preservation metadata. */
export function parseDsl(source: string, options: ParseDslOptions = {}): DslParseResult {
  const lines = source.split(/\r?\n/);
  const diagnostics: DslDiagnostic[] = [];
  const services: ServiceDraft[] = [];
  const tables: TableDraft[] = [];
  const pendingRelationships: PendingRelationship[] = [];
  const sourceMap: DslSourceMap = { services: {}, tables: {}, columns: {}, relationships: {} };
  const tableMeta: Record<string, TableVisualMeta> = {};
  const columnMeta: Record<string, ColumnVisualMeta> = {};
  const relationshipMeta: Record<string, RelationshipVisualMeta> = {};
  const stack: Array<{ kind: 'service' | 'table'; id: string }> = [];
  const base = options.base ?? null;

  const baseServices = base?.canvas.services ?? [];
  const baseTables = base?.tables ?? [];
  const baseServiceByName = new Map(baseServices.map((service) => [slug(service.name), service]));
  const baseTableByKey = new Map(
    baseTables.map((table) => [`${table.serviceId ?? ''}|${slug(table.name)}`, table]),
  );

  const addDiagnostic = (diagnostic: DslDiagnostic): void => {
    diagnostics.push(diagnostic);
  };

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const { code, comment } = stripDslComment(rawLine);
    const trimmed = code.trim();
    if (!trimmed) {
      return;
    }
    if (trimmed === '}') {
      stack.pop();
      return;
    }

    const serviceHeader = parseServiceHeader(trimmed);
    if (serviceHeader) {
      const serviceKey = slug(serviceHeader.name);
      const previousService = baseServiceByName.get(serviceKey);
      const id = previousService?.id ?? deterministicId('service', serviceKey);
      const serviceIndex = services.length;
      const service: ServiceDraft = {
        id,
        name: serviceHeader.name,
        color:
          serviceHeader.metadata['color'] ??
          previousService?.color ??
          SERVICE_COLORS[serviceIndex % SERVICE_COLORS.length],
        icon: serviceHeader.metadata['icon'] ?? previousService?.icon ?? null,
        x: previousService?.x ?? 0,
        y: previousService?.y ?? 0,
        width: previousService?.width ?? 960,
        height: previousService?.height ?? 320,
        collapsed:
          serviceHeader.metadata['collapsed'] === 'true' || previousService?.collapsed === true,
        metadata: { ...previousService?.metadata, ...serviceHeader.metadata },
        tableIds: [],
      };
      if (services.some((existing) => existing.id === id)) {
        addDiagnostic({
          severity: 'warning',
          code: 'DUPLICATE_SERVICE',
          message: `Service "${serviceHeader.name}" is declared more than once; definitions were merged.`,
          line: lineNumber,
          column: 1,
        });
      } else {
        services.push(service);
      }
      sourceMap.services[id] = { line: lineNumber, column: 1 };
      stack.push({ kind: 'service', id });
      return;
    }

    const tableHeader = parseTableHeader(trimmed);
    if (tableHeader) {
      const activeService = [...stack].reverse().find((entry) => entry.kind === 'service');
      const service = services.find((item) => item.id === activeService?.id) ?? null;
      const tableKey = `${service?.id ?? ''}|${slug(tableHeader.name)}`;
      const previousTable = baseTableByKey.get(tableKey);
      const tableId = previousTable?.id ?? deterministicId('table', tableKey);
      const existingIndex = tables.findIndex((table) => table.id === tableId);
      const table: TableDraft = {
        id: tableId,
        name: tableHeader.name,
        description: tableHeader.metadata['description'] ?? comment ?? null,
        x: previousTable?.x ?? 0,
        y: previousTable?.y ?? 0,
        width: Number(tableHeader.metadata['width']) || previousTable?.width || 260,
        height: previousTable?.height ?? null,
        fillColor: tableHeader.metadata['color'] ?? previousTable?.fillColor ?? null,
        columns: [],
        serviceName: service?.name ?? null,
        line: lineNumber,
      };
      if (existingIndex >= 0) {
        addDiagnostic({
          severity: 'warning',
          code: 'DUPLICATE_TABLE',
          message: `Table "${tableHeader.name}" is declared more than once; the later definition replaces the first.`,
          line: lineNumber,
          column: 1,
        });
        tables[existingIndex] = table;
      } else {
        tables.push(table);
        service?.tableIds.push(tableId);
      }
      sourceMap.tables[tableId] = { line: lineNumber, column: 1 };
      tableMeta[tableId] = {
        serviceId: service?.id ?? null,
        icon: tableHeader.metadata['icon'] ?? null,
        color: tableHeader.metadata['color'] ?? null,
        collapsed: tableHeader.metadata['collapsed'] === 'true',
        metadata: { ...tableHeader.metadata, ...(comment ? { comment } : {}) },
        comment: comment ?? null,
      };
      stack.push({ kind: 'table', id: tableId });
      return;
    }

    const relationship = parseRelationshipLine(trimmed, { line: lineNumber, column: 1 }, comment);
    if (relationship) {
      pendingRelationships.push(relationship);
      return;
    }

    const activeTable = [...stack].reverse().find((entry) => entry.kind === 'table');
    const table = tables.find((item) => item.id === activeTable?.id);
    if (table) {
      const existingColumn = table.columns.find(
        (item) => item.name === trimmed.split(/\s+/)[0],
      );
      const parsed = parseColumnLine(
        trimmed,
        table.id,
        table.columns.length,
        { line: lineNumber, column: 1 },
        comment,
        existingColumn?.id,
      );
      if (parsed) {
        table.columns.push(parsed.column);
        columnMeta[parsed.column.id] = {
          foreignKey: parsed.foreignKey,
          metadata: parsed.metadata,
          comment: parsed.comment,
        };
        sourceMap.columns[parsed.column.id] = { line: lineNumber, column: 1 };
        return;
      }
    }

    addDiagnostic({
      severity: 'error',
      code: 'UNKNOWN_STATEMENT',
      message: `Unrecognized DSL statement: ${trimmed.slice(0, 80)}`,
      line: lineNumber,
      column: 1,
    });
  });

  if (!base || base.tables.length === 0) {
    defaultPositions(tables, services);
  } else {
    tables
      .filter((table) => !baseTableByKey.has(`${table.serviceId ?? ''}|${slug(table.name)}`))
      .forEach((table, index) => {
        table.x = 100 + (index % 4) * 320;
        table.y = 180 + Math.floor(index / 4) * 330;
      });
  }

  const serviceIdByName = new Map(services.map((service) => [slug(service.name), service.id]));
  const serviceNameById = new Map(services.map((service) => [service.id, service.name]));
  const tableByName = new Map<string, TableDraft[]>();
  for (const table of tables) {
    const entries = tableByName.get(table.name.toLowerCase()) ?? [];
    entries.push(table);
    tableByName.set(table.name.toLowerCase(), entries);
  }

  const relationships: RelationshipDto[] = [];
  const relationshipIds = new Set<string>();
  const baseRelationships = new Map(
    (base?.relationships ?? []).map((relationship) => [
      `${relationship.kind}|${relationship.sourceTableId}|${relationship.sourceColumnId}|${relationship.targetTableId}|${relationship.targetColumnId}`,
      relationship.id,
    ]),
  );

  for (const pending of pendingRelationships) {
    const resolve = (endpoint: DslEndpoint): { table: TableDraft; column: ColumnDto } | null => {
      let candidates = tableByName.get(slug(endpoint.table)) ?? [];
      if (endpoint.service) {
        const serviceId = serviceIdByName.get(slug(endpoint.service));
        candidates = candidates.filter((table) => table.serviceId === serviceId);
      }
      if (candidates.length > 1) {
        addDiagnostic({
          severity: 'warning',
          code: 'AMBIGUOUS_TABLE',
          message: `Table "${endpoint.table}" exists in multiple services; resolved the reference in the first matching service.`,
          line: pending.position.line,
          column: pending.position.column,
        });
      }
      const table = candidates[0];
      if (!table) {
        addDiagnostic({
          severity: 'error',
          code: 'UNKNOWN_TABLE',
          message: `Unknown table "${endpoint.table}" in relationship on line ${pending.position.line}.`,
          line: pending.position.line,
          column: pending.position.column,
        });
        return null;
      }
      let column = table.columns.find((item) => item.name === endpoint.column);
      if (!column) {
        column = {
          id: deterministicId('column', `${table.id}.${endpoint.column}`),
          name: endpoint.column,
          dataType: 'unknown',
          typeArgs: {},
          ordinal: table.columns.length,
          primaryKey: false,
          nullable: true,
          unique: false,
          identity: false,
          defaultValue: null,
          comment: 'Created from a relationship reference to an undeclared column.',
        };
        table.columns.push(column);
        columnMeta[column.id] = { foreignKey: false, metadata: {}, comment: column.comment };
        addDiagnostic({
          severity: 'warning',
          code: 'UNKNOWN_COLUMN',
          message: `Column "${endpoint.table}.${endpoint.column}" was not declared; kept as an unresolved column.`,
          line: pending.position.line,
          column: pending.position.column,
        });
      }
      return { table, column };
    };

    const first = resolve(pending.source);
    const second = resolve(pending.target);
    if (!first || !second) {
      continue;
    }

    let source = first;
    let target = second;
    if (pending.kind === 'DATABASE') {
      if (!first.column.primaryKey && second.column.primaryKey) {
        source = first;
        target = second;
      } else if (first.column.primaryKey && !second.column.primaryKey) {
        source = second;
        target = first;
      } else {
        source = first;
        target = second;
        addDiagnostic({
          severity: 'warning',
          code: 'AMBIGUOUS_FK_DIRECTION',
          message: `FK direction for "${pending.source.table}.${pending.source.column} < ${pending.target.table}.${pending.target.column}" is ambiguous; kept exactly as written.`,
          line: pending.position.line,
          column: pending.position.column,
        });
      }
      columnMeta[source.column.id] = { ...columnMeta[source.column.id], foreignKey: true };
    }

    const relationshipKey = `${pending.kind}|${source.table.id}|${source.column.id}|${target.table.id}|${target.column.id}`;
    if (relationshipIds.has(relationshipKey)) {
      addDiagnostic({
        severity: 'warning',
        code: 'DUPLICATE_RELATIONSHIP',
        message: `Duplicate relationship on line ${pending.position.line} was ignored.`,
        line: pending.position.line,
        column: pending.position.column,
      });
      continue;
    }
    relationshipIds.add(relationshipKey);

    const sourceServiceId = source.table.serviceId;
    const targetServiceId = target.table.serviceId;
    let warning: string | null = null;
    if (!typesCompatible(source.column.dataType, target.column.dataType)) {
      warning = `Type mismatch preserved: ${source.table.name}.${source.column.name} is ${source.column.dataType}, ${target.table.name}.${target.column.name} is ${target.column.dataType}.`;
      addDiagnostic({
        severity: 'warning',
        code: 'TYPE_MISMATCH',
        message: warning,
        line: pending.position.line,
        column: pending.position.column,
      });
    }
    if (pending.kind === 'APPLICATION' && sourceServiceId !== targetServiceId) {
      const left = sourceServiceId ? serviceNameById.get(sourceServiceId) : 'application';
      const right = targetServiceId ? serviceNameById.get(targetServiceId) : 'application';
      warning = warning ?? `Cross-service application join: ${left} → ${right} (no FK constraint).`;
    }

    const relationshipId =
      baseRelationships.get(relationshipKey) ?? deterministicId('relationship', relationshipKey);
    const relationship: RelationshipDto = {
      id: relationshipId,
      kind: pending.kind,
      name: pending.metadata['name'] ?? null,
      cardinality: cardinalityFrom(pending.metadata),
      sourceTableId: source.table.id,
      sourceColumnId: source.column.id,
      targetTableId: target.table.id,
      targetColumnId: target.column.id,
      sourceAlias: pending.metadata['sourceAlias'] ?? pending.metadata['from'] ?? null,
      targetAlias: pending.metadata['targetAlias'] ?? pending.metadata['to'] ?? null,
      joinType: pending.kind === 'APPLICATION' ? joinTypeFrom(pending.metadata) : null,
      constraintName:
        pending.kind === 'DATABASE' ? pending.metadata['constraint'] ?? null : null,
      onDelete:
        pending.kind === 'DATABASE' ? referentialFrom(pending.metadata, 'onDelete') : null,
      onUpdate:
        pending.kind === 'DATABASE' ? referentialFrom(pending.metadata, 'onUpdate') : null,
      deferrable:
        pending.kind === 'DATABASE' && pending.metadata['deferrable'] === 'true',
      description: pending.comment ?? null,
    };
    relationships.push(relationship);
    relationshipMeta[relationshipId] = {
      joinCondition: `${source.table.name}.${source.column.name} = ${target.table.name}.${target.column.name}`,
      sourceServiceId,
      targetServiceId,
      warning,
      metadata: pending.metadata,
    };
    sourceMap.relationships[relationshipId] = { line: pending.position.line, column: 1 };
  }

  services.forEach((service) => {
    service.tableIds = tables.filter((table) => table.serviceId === service.id).map((table) => table.id);
  });

  const document: DiagramDocumentDto = base
    ? { ...base, tables, relationships }
    : {
        ...emptyDocument('dsl-document', 'local', 'Architecture'),
        tables,
        relationships,
      };
  document.canvas = withDslCanvas(document.canvas, {
    dslText: source,
    services,
    sourceMap,
    diagnostics,
    tableMeta,
    columnMeta,
    relationshipMeta,
  });

  return {
    document,
    services,
    sourceMap,
    diagnostics,
    tableMeta,
    columnMeta,
    relationshipMeta,
  };
}

function withDslCanvas(
  canvas: CanvasStateDto | undefined,
  patch: Partial<CanvasStateDto>,
): CanvasStateDto {
  return {
    ...(canvas ?? { viewport: { x: 0, y: 0, zoom: 1 }, selection: [] }),
    ...patch,
  };
}

/** Apply DSL text through the semantic document. Syntax errors keep the last valid diagram. */
export function applyDsl(current: DiagramDocumentDto, source: string): DiagramDocumentDto {
  const parsed = parseDsl(source, { base: current });
  if (parsed.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    return {
      ...current,
      canvas: withDslCanvas(current.canvas, { dslText: source, diagnostics: parsed.diagnostics }),
    };
  }
  return {
    ...parsed.document,
    canvas: {
      ...parsed.document.canvas,
      diagnostics: parsed.diagnostics,
      dslSignature: semanticSignature(parsed.document),
    },
  };
}

/** Compact signature used to detect semantic edits made from the canvas/properties panel. */
export function semanticSignature(document: DiagramDocumentDto): string {
  const tables = document.tables
    .map((table) =>
      [
        table.id,
        table.name,
        table.description ?? '',
        table.x,
        table.y,
        table.width,
        table.height ?? '',
        table.fillColor ?? '',
        table.columns
          .map(
            (column) =>
              `${column.id}:${column.name}:${column.dataType}:${column.primaryKey ? 1 : 0}:${column.nullable ? 1 : 0}:${column.unique ? 1 : 0}:${column.identity ? 1 : 0}:${column.defaultValue ?? ''}:${column.comment ?? ''}`,
          )
          .join('|'),
      ].join('~'),
    )
    .join(';');
  const relationships = document.relationships
    .map((relationship) =>
      [
        relationship.id,
        relationship.kind,
        relationship.cardinality,
        relationship.sourceTableId,
        relationship.sourceColumnId,
        relationship.targetTableId,
        relationship.targetColumnId,
        relationship.joinType ?? '',
        relationship.constraintName ?? '',
        relationship.onDelete ?? '',
        relationship.onUpdate ?? '',
        relationship.deferrable ? 1 : 0,
        relationship.description ?? '',
      ].join(':'),
    )
    .join(';');
  return deterministicId('signature', `${tables}||${relationships}`);
}

function metadataText(metadata: Record<string, string>, skip: string[] = []): string {
  const entries = Object.entries(metadata).filter(
    ([key, value]) => !skip.includes(key) && value !== 'true',
  );
  return entries.length
    ? ` [${entries.map(([key, value]) => `${key}: ${value}`).join(', ')}]`
    : '';
}

/** Regenerate DSL from the canonical model for documents that did not originate in the editor. */
export function serializeDsl(document: DiagramDocumentDto): string {
  const services = document.canvas.services ?? [];
  const tableMeta = document.canvas.tableMeta ?? {};
  const columnMeta = document.canvas.columnMeta ?? {};
  const relationshipMeta = document.canvas.relationshipMeta ?? {};
  const lines: string[] = ['# Generated from the diagram document'];

  const renderTable = (table: TableDto, indent: string): void => {
    const meta = tableMeta[table.id];
    const metadata = { ...(meta?.metadata ?? {}) };
    delete metadata['comment'];
    delete metadata['description'];
    lines.push(`${indent}${table.name}${metadataText(metadata)} {`);
    for (const column of table.columns) {
      const columnDetails = columnMeta[column.id];
      const flags: string[] = [];
      if (column.primaryKey) {
        flags.push('pk');
      }
      if (columnDetails?.foreignKey) {
        flags.push('fk');
      }
      if (column.unique && !column.primaryKey) {
        flags.push('unique');
      }
      if (!column.nullable) {
        flags.push('not null');
      }
      if (column.identity) {
        flags.push('identity');
      }
      if (column.defaultValue) {
        flags.push(`default ${column.defaultValue}`);
      }
      const extra = metadataText(columnDetails?.metadata ?? {});
      const comment = column.comment ? ` // ${column.comment}` : '';
      lines.push(
        `${indent}  ${column.name} ${column.dataType}${flags.length ? ` ${flags.join(' ')}` : ''}${extra}${comment}`,
      );
    }
    lines.push(`${indent}}`);
  };

  for (const service of services) {
    const metadata = { ...service.metadata };
    delete metadata['collapsed'];
    lines.push(
      `service ${service.name}${metadataText(metadata, ['color', 'icon', 'width']) || metadataText({ color: service.color, ...(service.icon ? { icon: service.icon } : {}) })} {`,
    );
    for (const tableId of service.tableIds) {
      const table = document.tables.find((item) => item.id === tableId);
      if (table) {
        renderTable(table, '  ');
      }
    }
    lines.push('}');
    lines.push('');
  }
  for (const table of document.tables.filter((item) => !tableMeta[item.id]?.serviceId)) {
    renderTable(table, '');
    lines.push('');
  }

  for (const relationship of document.relationships) {
    const source = document.tables.find((table) => table.id === relationship.sourceTableId);
    const target = document.tables.find((table) => table.id === relationship.targetTableId);
    if (!source || !target) {
      continue;
    }
    const sourceColumn = source.columns.find((column) => column.id === relationship.sourceColumnId);
    const targetColumn = target.columns.find((column) => column.id === relationship.targetColumnId);
    if (!sourceColumn || !targetColumn) {
      continue;
    }
    const meta = relationshipMeta[relationship.id];
    const parts: string[] = [];
    if (meta?.metadata['cardinality']) {
      parts.push(`cardinality: ${meta.metadata['cardinality']}`);
    }
    if (relationship.joinType) {
      parts.push(`join: ${relationship.joinType}`);
    }
    if (relationship.constraintName) {
      parts.push(`constraint: ${relationship.constraintName}`);
    }
    if (relationship.onDelete) {
      parts.push(`onDelete: ${relationship.onDelete}`);
    }
    if (relationship.onUpdate) {
      parts.push(`onUpdate: ${relationship.onUpdate}`);
    }
    if (relationship.description) {
      parts.push(`comment: ${relationship.description}`);
    }
    const suffix = parts.length ? ` [${parts.join(', ')}]` : '';
    lines.push(
      `${source.name}.${sourceColumn.name} ${relationship.kind === 'DATABASE' ? '<' : '-'} ${target.name}.${targetColumn.name}${suffix}`,
    );
  }
  return lines.join('\n');
}
