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
  serviceId: string | null;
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

function sourceColumn(line: string, text: string): number {
  const index = line.indexOf(text);
  return index < 0 ? 1 : index + 1;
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
  if (/^uuid\b/.test(type)) {
    return 'uuid';
  }
  if (/^(string|varchar|character varying|text|char)\b/.test(type)) {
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
  return a === b;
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
  const explicitNotNull = hasModifier(modifiers, /\bnot\s+null\b/i);
  // `not null` contains the word `null`; checking nullable first used to flip
  // the flag back to true when both patterns were tested independently.
  const nullable = primaryKey ? false : !explicitNotNull;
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
  const quoted = '(?:"[^"]+"|\'[^\']+\')';
  const endpoint = `(?:${quoted}\\.[A-Za-z_][\\w]*|${quoted}|[A-Za-z_][\\w.-]*)`;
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
      if (service.autoSize !== false) {
        service.width = 960;
        service.height = 220;
      }
      return;
    }
    const minX = Math.min(...group.map((table) => table.x));
    const minY = Math.min(...group.map((table) => table.y));
    const maxX = Math.max(...group.map((table) => table.x + table.width));
    const maxY = Math.max(...group.map((table) => table.y + tableHeight(table)));
    service.x = minX - 40;
    service.y = minY - 90;
    if (service.autoSize !== false) {
      service.width = maxX - minX + 80;
      service.height = maxY - minY + 120;
    }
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
  const baseColumnIdsByTable = new Map(
    baseTables.map((table) => [
      table.id,
      new Map(table.columns.map((column) => [column.name, column.id])),
    ]),
  );
  const baseTableByKey = new Map<string, TableDto>(
    baseTables.map((table) => {
      const metaServiceId = base?.canvas.tableMeta?.[table.id]?.serviceId ?? null;
      const owningService = base?.canvas.services?.find((service) =>
        service.tableIds.includes(table.id),
      );
      return [
        `${table.serviceId ?? metaServiceId ?? owningService?.id ?? ''}|${slug(table.name)}`,
        table,
      ] as const;
    }),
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
          width: Number(serviceHeader.metadata['width']) || previousService?.width || 960,
          height: Number(serviceHeader.metadata['height']) || previousService?.height || 320,
        collapsed:
          serviceHeader.metadata['collapsed'] === 'true' || previousService?.collapsed === true,
          databaseId: serviceHeader.metadata['databaseid'] ?? previousService?.databaseId,
          autoSize: serviceHeader.metadata['autosize'] === undefined
            ? previousService?.autoSize ?? true
            : serviceHeader.metadata['autosize'] !== 'false',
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
      sourceMap.services[id] = {
        line: lineNumber,
        column: sourceColumn(code, serviceHeader.name),
      };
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
        serviceId: service?.id ?? null,
        serviceName: service?.name ?? null,
        description: tableHeader.metadata['description'] ?? comment ?? null,
        x: previousTable?.x ?? 0,
        y: previousTable?.y ?? 0,
        width: Number(tableHeader.metadata['width']) || previousTable?.width || 260,
        height: previousTable?.height ?? null,
        fillColor: tableHeader.metadata['color'] ?? previousTable?.fillColor ?? null,
        columns: [],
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
      sourceMap.tables[tableId] = {
        line: lineNumber,
        column: sourceColumn(code, tableHeader.name),
      };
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

    const relationship = parseRelationshipLine(
      trimmed,
      { line: lineNumber, column: sourceColumn(code, trimmed) },
      comment,
    );
    if (relationship) {
      pendingRelationships.push(relationship);
      return;
    }

    const activeTable = [...stack].reverse().find((entry) => entry.kind === 'table');
    const table = tables.find((item) => item.id === activeTable?.id);
    if (table) {
      const columnName = trimmed.split(/\s+/)[0];
      const existingColumnId =
        table.columns.find((item) => item.name === columnName)?.id ??
        baseColumnIdsByTable.get(table.id)?.get(columnName);
      const parsed = parseColumnLine(
        trimmed,
        table.id,
        table.columns.length,
        { line: lineNumber, column: 1 },
        comment,
        existingColumnId,
      );
      if (parsed) {
        table.columns.push(parsed.column);
        columnMeta[parsed.column.id] = {
          foreignKey: parsed.foreignKey,
          metadata: parsed.metadata,
          comment: parsed.comment,
        };
        sourceMap.columns[parsed.column.id] = {
          line: lineNumber,
          column: sourceColumn(code, parsed.column.name),
        };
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
  const resolveServiceId = (reference: string | null): string | null => {
    if (!reference) {
      return null;
    }
    const key = slug(reference);
    const exact = serviceIdByName.get(key);
    if (exact) {
      return exact;
    }
    const match = services.find((service) => {
      const name = slug(service.name);
      return name.startsWith(key) || key.startsWith(name);
    });
    return match?.id ?? null;
  };
  const tableByName = new Map<string, TableDraft[]>();
  for (const table of tables) {
    const key = slug(table.name);
    const entries = tableByName.get(key) ?? [];
    entries.push(table);
    tableByName.set(key, entries);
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
        const serviceId = resolveServiceId(endpoint.service);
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
        addDiagnostic({
          severity: 'warning',
          code: 'FK_DIRECTION_INFERRED',
          message: `FK direction for "${pending.source.table}.${pending.source.column} < ${pending.target.table}.${pending.target.column}" was inferred from the declared primary key; both endpoints were preserved.`,
          line: pending.position.line,
          column: pending.position.column,
        });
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
      const existingMeta = columnMeta[source.column.id] ?? { foreignKey: false, metadata: {}, comment: source.column.comment };
      columnMeta[source.column.id] = {
        ...existingMeta,
        foreignKey: true,
        metadata: {
          ...(existingMeta.metadata ?? {}),
          referencesTable: target.table.id,
          referencesColumn: target.column.id,
        },
      };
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
      routeVertices: base?.canvas.relationshipMeta?.[relationshipId]?.routeVertices,
      routeStyle: base?.canvas.relationshipMeta?.[relationshipId]?.routeStyle,
      metadata: {
        ...base?.canvas.relationshipMeta?.[relationshipId]?.metadata,
        ...pending.metadata,
      },
    };
    sourceMap.relationships[relationshipId] = pending.position;
  }

  services.forEach((service) => {
    service.tableIds = tables.filter((table) => table.serviceId === service.id).map((table) => table.id);
  });

  // Synthesize relationships from column FK metadata (properties-panel flow).
  // Explicit relationship lines win; this only fills missing edges.
  const tableById = new Map(tables.map((table) => [table.id, table] as const));
  for (const table of tables) {
    for (const column of table.columns) {
      const meta = columnMeta[column.id];
      if (!meta?.foreignKey) {
        continue;
      }
      const referencesTable = meta.metadata?.['referencestable'];
      const referencesColumn = meta.metadata?.['referencescolumn'];
      if (!referencesTable || !referencesColumn) {
        continue;
      }
      const baseTargetTable = base?.tables.find((item) => item.id === referencesTable);
      const nameMatches = baseTargetTable
        ? tables.filter((item) => slug(item.name) === slug(baseTargetTable.name))
        : [];
      const serviceMatches = baseTargetTable?.serviceId
        ? nameMatches.filter((item) => item.serviceId === baseTargetTable.serviceId)
        : [];
      const targetTable =
        tableById.get(referencesTable) ??
        (serviceMatches.length === 1
          ? serviceMatches[0]
          : nameMatches.length === 1
            ? nameMatches[0]
            : undefined);
      const baseTargetColumn = baseTargetTable?.columns.find(
        (item) => item.id === referencesColumn,
      );
      const targetColumn =
        targetTable?.columns.find((item) => item.id === referencesColumn) ??
        (baseTargetColumn
          ? targetTable?.columns.find((item) => item.name === baseTargetColumn.name)
          : undefined);
      if (!targetTable || !targetColumn) {
        addDiagnostic({
          severity: 'warning',
          code: 'UNKNOWN_FK_REFERENCE',
          message: `Foreign key "${table.name}.${column.name}" references an unknown target column.`,
          line: sourceMap.columns[column.id]?.line ?? 1,
          column: 1,
        });
        continue;
      }
      const key = `DATABASE|${table.id}|${column.id}|${targetTable.id}|${targetColumn.id}`;
      if (relationshipIds.has(key)) {
        continue;
      }
      // Also respect an existing opposite-direction duplicate in base relationships.
      const reverseKey = `DATABASE|${targetTable.id}|${targetColumn.id}|${table.id}|${column.id}`;
      if (relationshipIds.has(reverseKey)) {
        continue;
      }
      relationshipIds.add(key);
      const relationshipId = baseRelationships.get(key) ?? deterministicId('relationship', key);
      relationships.push({
        id: relationshipId,
        kind: 'DATABASE',
        name: null,
        cardinality: 'MANY_TO_ONE',
        sourceTableId: table.id,
        sourceColumnId: column.id,
        targetTableId: targetTable.id,
        targetColumnId: targetColumn.id,
        sourceAlias: null,
        targetAlias: null,
        joinType: null,
        constraintName: null,
        onDelete: null,
        onUpdate: null,
        deferrable: false,
        description: null,
      });
      relationshipMeta[relationshipId] = {
        ...(relationshipMeta[relationshipId] ?? { metadata: {} }),
        ...(base?.canvas.relationshipMeta?.[relationshipId]
          ? {
              routeVertices: base.canvas.relationshipMeta[relationshipId].routeVertices,
              routeStyle: base.canvas.relationshipMeta[relationshipId].routeStyle,
            }
          : {}),
        joinCondition: `${table.name}.${column.name} = ${targetTable.name}.${targetColumn.name}`,
        sourceServiceId: table.serviceId ?? null,
        targetServiceId: targetTable.serviceId ?? null,
        warning: relationshipMeta[relationshipId]?.warning ?? null,
        metadata: relationshipMeta[relationshipId]?.metadata ?? {},
      };
      sourceMap.relationships[relationshipId] = sourceMap.relationships[relationshipId] ?? sourceMap.columns[column.id] ?? { line: 1, column: 1 };
    }
  }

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
      canvas: withDslCanvas(current.canvas, {
        dslText: source,
        diagnostics: parsed.diagnostics,
        // The old map points at lines in a buffer the user is still editing;
        // keeping it would select phantom objects while typing.
        sourceMap: undefined,
      }),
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
        // Visual-only fields (x/y, size, colour) are not represented in DSL text.
        // Including them made every table drag regenerate the DSL and add an undo step.
        table.columns
          .map(
            (column) =>
              `${column.id}:${column.ordinal}:${column.name}:${column.dataType}:${column.primaryKey ? 1 : 0}:${column.nullable ? 1 : 0}:${column.unique ? 1 : 0}:${column.identity ? 1 : 0}:${column.defaultValue ?? ''}:${column.comment ?? ''}`,
          )
          .join('|'),
      ].join('~'),
    )
    // Table/relationship order is not semantic: the API returns tables sorted by
    // name, so an order-sensitive signature made every save look like an external
    // change and regenerate the DSL (adding a phantom undo step).
    .sort()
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
    .sort()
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

function endpointName(document: DiagramDocumentDto, table: TableDto): string {
  const services = document.canvas.services ?? [];
  const tableMeta = document.canvas.tableMeta ?? {};
  const serviceId =
    table.serviceId ??
    tableMeta[table.id]?.serviceId ??
    services.find((service) => service.tableIds.includes(table.id))?.id ??
    null;
  const serviceName = serviceId ? services.find((service) => service.id === serviceId)?.name ?? null : null;
  const qualified = serviceName ? `${serviceName}.${table.name}` : table.name;
  return /^[A-Za-z_][\w.-]*$/.test(qualified) ? qualified : `"${qualified.replaceAll('"', '\\"')}"`;
}

export function serializeTableHeaderLine(document: DiagramDocumentDto, tableId: string): string | null {
  const table = document.tables.find((item) => item.id === tableId);
  if (!table) {
    return null;
  }
  const metadata = { ...(document.canvas.tableMeta?.[table.id]?.metadata ?? {}) };
  delete metadata['comment'];
  delete metadata['description'];
  return `${table.name}${metadataText(metadata)} {`;
}

export function serializeColumnLine(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
): string | null {
  const column = document.tables
    .find((table) => table.id === tableId)
    ?.columns.find((item) => item.id === columnId);
  if (!column) {
    return null;
  }
  const columnMeta = document.canvas.columnMeta?.[column.id];
  const flags: string[] = [];
  if (column.primaryKey) {
    flags.push('pk');
  }
  if (columnMeta?.foreignKey) {
    flags.push('fk');
  }
  if (column.unique && !column.primaryKey) {
    flags.push('unique');
  }
  if (column.nullable && !column.primaryKey) {
    flags.push('nullable');
  } else if (!column.nullable) {
    flags.push('not null');
  }
  if (column.identity) {
    flags.push('identity');
  }
  if (column.defaultValue) {
    flags.push(`default ${column.defaultValue}`);
  }
  const extra = metadataText(columnMeta?.metadata ?? {});
  const comment = column.comment ? ` // ${column.comment}` : '';
  return `${column.name} ${column.dataType}${flags.length ? ` ${flags.join(' ')}` : ''}${extra}${comment}`;
}

export function serializeServiceHeaderLine(document: DiagramDocumentDto, serviceId: string): string | null {
  const service = (document.canvas.services ?? []).find((item) => item.id === serviceId);
  if (!service) {
    return null;
  }
  const metadata = { ...service.metadata };
  delete metadata['collapsed'];
  if (service.databaseId) {
    metadata['databaseid'] = service.databaseId;
  } else {
    delete metadata['databaseid'];
  }
  // Keep colour/icon/width even when the service also carries schemaless
  // metadata; dropping them here silently changed the diagram on reparse.
  if (metadata['color'] === undefined) {
    metadata['color'] = service.color;
  }
  if (metadata['icon'] === undefined && service.icon) {
    metadata['icon'] = service.icon;
  }
  if (service.width) {
    metadata['width'] = String(service.width);
  }
  if (service.height) {
    metadata['height'] = String(service.height);
  }
  if (service.autoSize === false) {
    metadata['autosize'] = 'false';
  } else {
    delete metadata['autosize'];
  }
  return `service ${service.name}${metadataText(metadata)} {`;
}

export function serializeRelationshipLine(
  document: DiagramDocumentDto,
  relationshipId: string,
): string | null {
  const relationship = document.relationships.find((item) => item.id === relationshipId);
  if (!relationship) {
    return null;
  }
  const source = document.tables.find((table) => table.id === relationship.sourceTableId);
  const target = document.tables.find((table) => table.id === relationship.targetTableId);
  const sourceColumn = source?.columns.find((column) => column.id === relationship.sourceColumnId);
  const targetColumn = target?.columns.find((column) => column.id === relationship.targetColumnId);
  if (!source || !target || !sourceColumn || !targetColumn) {
    return null;
  }
  const meta = document.canvas.relationshipMeta?.[relationship.id];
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
  return `${endpointName(document, source)}.${sourceColumn.name} ${relationship.kind === 'DATABASE' ? '<' : '-'} ${endpointName(document, target)}.${targetColumn.name}${suffix}`;
}

export type DslTextTarget =
  | { kind: 'table'; id: string }
  | { kind: 'column'; id: string; tableId: string }
  | { kind: 'relationship'; id: string }
  | { kind: 'service'; id: string };

export function regenerateDslFromDocument(document: DiagramDocumentDto): DiagramDocumentDto {
  const serialized = serializeDslWithSourceMap(document);
  return {
    ...document,
    canvas: {
      ...document.canvas,
      dslText: serialized.text,
      dslSignature: semanticSignature(document),
      diagnostics: [],
      sourceMap: serialized.sourceMap,
    },
  };
}

/**
 * Updates only the source-mapped declaration changed by the visual editors.
 * Falls back to a full regeneration when the document did not come from the
 * DSL editor or the target no longer has a source line.
 */
export function patchDslText(
  document: DiagramDocumentDto,
  target: DslTextTarget,
  remove = false,
): DiagramDocumentDto {
  const dslText = document.canvas.dslText;
  const map = document.canvas.sourceMap;
  if (!dslText || !map) {
    return regenerateDslFromDocument(document);
  }
  const line =
    target.kind === 'column'
      ? map.columns[target.id]?.line
      : target.kind === 'table'
        ? map.tables[target.id]?.line
        : target.kind === 'relationship'
          ? map.relationships[target.id]?.line
          : map.services[target.id]?.line;
  if (!line || line < 1) {
    return regenerateDslFromDocument(document);
  }

  const replacement =
    target.kind === 'column'
      ? serializeColumnLine(document, target.tableId, target.id)
      : target.kind === 'table'
        ? serializeTableHeaderLine(document, target.id)
        : target.kind === 'relationship'
          ? serializeRelationshipLine(document, target.id)
          : serializeServiceHeaderLine(document, target.id);

  const newline = dslText.includes('\r\n') ? '\r\n' : '\n';
  const lines = dslText.split(newline);
  const index = line - 1;
  if (index >= lines.length) {
    return regenerateDslFromDocument(document);
  }
  if (remove) {
    lines.splice(index, 1);
  } else {
    if (!replacement) {
      return regenerateDslFromDocument(document);
    }
    const indent = /^[ \t]*/.exec(lines[index])?.[0] ?? '';
    lines[index] = `${indent}${replacement}`;
  }

  const sourceMap = { ...map };
  if (remove) {
    if (target.kind === 'column') {
      sourceMap.columns = { ...sourceMap.columns };
      delete sourceMap.columns[target.id];
    } else if (target.kind === 'table') {
      sourceMap.tables = { ...sourceMap.tables };
      delete sourceMap.tables[target.id];
    } else if (target.kind === 'relationship') {
      sourceMap.relationships = { ...sourceMap.relationships };
      delete sourceMap.relationships[target.id];
    } else {
      sourceMap.services = { ...sourceMap.services };
      delete sourceMap.services[target.id];
    }
  }
  return {
    ...document,
    canvas: {
      ...document.canvas,
      dslText: lines.join(newline),
      dslSignature: semanticSignature(document),
      diagnostics: [],
      sourceMap,
    },
  };
}

/**
 * Swaps the two adjacent source lines involved in a column reorder. This keeps
 * hand-written comments and indentation while making DSL order match ordinals.
 */
export function patchDslColumnOrder(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
  direction: -1 | 1,
): DiagramDocumentDto {
  const dslText = document.canvas.dslText;
  const map = document.canvas.sourceMap;
  const table = document.tables.find((item) => item.id === tableId);
  if (!dslText || !map || !table) {
    return regenerateDslFromDocument(document);
  }
  const index = table.columns.findIndex((column) => column.id === columnId);
  const neighbour = table.columns[index + (direction === -1 ? 1 : -1)];
  const movedPosition = map.columns[columnId];
  const neighbourPosition = neighbour ? map.columns[neighbour.id] : undefined;
  if (index < 0 || !neighbour || !movedPosition || !neighbourPosition) {
    return regenerateDslFromDocument(document);
  }

  const newline = dslText.includes('\r\n') ? '\r\n' : '\n';
  const lines = dslText.split(newline);
  const movedIndex = movedPosition.line - 1;
  const neighbourIndex = neighbourPosition.line - 1;
  if (
    movedIndex < 0 ||
    neighbourIndex < 0 ||
    movedIndex >= lines.length ||
    neighbourIndex >= lines.length
  ) {
    return regenerateDslFromDocument(document);
  }
  [lines[movedIndex], lines[neighbourIndex]] = [lines[neighbourIndex], lines[movedIndex]];

  const columns = { ...map.columns };
  columns[columnId] = neighbourPosition;
  columns[neighbour.id] = movedPosition;
  return {
    ...document,
    canvas: {
      ...document.canvas,
      dslText: lines.join(newline),
      dslSignature: semanticSignature(document),
      diagnostics: [],
      sourceMap: { ...map, columns },
    },
  };
}

/** Regenerate DSL and source locations from the canonical model. */
export function serializeDslWithSourceMap(
  document: DiagramDocumentDto,
): { text: string; sourceMap: DslSourceMap } {
  const services = document.canvas.services ?? [];
  const tableMeta = document.canvas.tableMeta ?? {};
  const lines: string[] = ['# Generated from the diagram document'];
  const sourceMap: DslSourceMap = { services: {}, tables: {}, columns: {}, relationships: {} };

  const renderTable = (table: TableDto, indent: string): void => {
    const header = `${indent}${serializeTableHeaderLine(document, table.id) ?? ''}`;
    sourceMap.tables[table.id] = {
      line: lines.length + 1,
      column: sourceColumn(header, table.name),
    };
    lines.push(header);
    for (const column of table.columns) {
      const line = `${indent}  ${serializeColumnLine(document, table.id, column.id) ?? ''}`;
      sourceMap.columns[column.id] = {
        line: lines.length + 1,
        column: sourceColumn(line, column.name),
      };
      lines.push(line);
    }
    lines.push(`${indent}}`);
  };

  for (const service of services) {
    const line = serializeServiceHeaderLine(document, service.id) ?? '';
    sourceMap.services[service.id] = {
      line: lines.length + 1,
      column: sourceColumn(line, service.name),
    };
    lines.push(line);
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
    const line = serializeRelationshipLine(document, relationship.id);
    if (line) {
      sourceMap.relationships[relationship.id] = { line: lines.length + 1, column: 1 };
      lines.push(line);
    }
  }
  return { text: lines.join('\n'), sourceMap };
}

/** Regenerate DSL from the canonical model for documents that did not originate in the editor. */
export function serializeDsl(document: DiagramDocumentDto): string {
  return serializeDslWithSourceMap(document).text;
}
