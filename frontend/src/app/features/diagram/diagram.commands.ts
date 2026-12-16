import type {
  CanvasAnnotation,
  CanvasStateDto,
  ColumnDto,
  ColumnVisualMeta,
  DatabaseTopology,
  DatabaseType,
  DiagramDocumentDto,
  DslDiagnostic,
  RelationshipDto,
  RelationshipKind,
  RelationshipRouteStyle,
  RelationshipVisualMeta,
  ReferentialAction,
  ServiceMeta,
  TableDto,
  TableVisualMeta,
  ViewportDto,
} from '../../core/api/api.models';
import { isDuplicateConnection, repairRelationships } from './relationship-edges';

/** Stable id generator used for client-side semantic objects. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replaceAll('x', () =>
    Math.floor(Math.random() * 16).toString(16),
  );
}

export function emptyCanvas(): CanvasStateDto {
  return { viewport: { x: 0, y: 0, zoom: 1 }, selection: [] };
}

export function emptyDocument(
  id: string,
  projectId: string,
  name: string,
  databaseType: DatabaseType = 'POSTGRESQL',
): DiagramDocumentDto {
  return {
    id,
    projectId,
    name,
    description: null,
    databaseType,
    revision: 1,
    canvas: emptyCanvas(),
    tables: [],
    relationships: [],
  };
}

function clearRelationshipRouteVertices(
  document: DiagramDocumentDto,
  relationshipIds: ReadonlySet<string>,
): DiagramDocumentDto {
  const currentMeta = document.canvas.relationshipMeta;
  if (!currentMeta || !relationshipIds.size) {
    return document;
  }

  const relationshipMeta = { ...currentMeta };
  let changed = false;
  for (const id of relationshipIds) {
    const meta = currentMeta[id];
    if (!meta?.routeVertices?.length) {
      continue;
    }
    const nextMeta = { ...meta };
    delete nextMeta.routeVertices;
    relationshipMeta[id] = nextMeta;
    changed = true;
  }

  return changed
    ? { ...document, canvas: { ...document.canvas, relationshipMeta } }
    : document;
}

function clearRoutesForMovedTables(
  document: DiagramDocumentDto,
  movedTableIds: ReadonlySet<string>,
): DiagramDocumentDto {
  const relationshipIds = new Set(
    document.relationships
      .filter(
        (relationship) =>
          movedTableIds.has(relationship.sourceTableId) ||
          movedTableIds.has(relationship.targetTableId),
      )
      .map((relationship) => relationship.id),
  );
  return clearRelationshipRouteVertices(document, relationshipIds);
}

function typeArgsFor(dataType: string): Record<string, unknown> {
  const match = /\((\d+)(?:\s*,\s*(\d+))?\)/.exec(dataType);
  if (!match) {
    return {};
  }
  return match[2]
    ? { precision: Number(match[1]), scale: Number(match[2]) }
    : { length: Number(match[1]) };
}

export function newColumn(ordinal: number, primaryKey = false): ColumnDto {
  const dataType = primaryKey ? 'BIGINT' : 'VARCHAR(255)';
  return {
    id: newId(),
    name: primaryKey ? 'id' : `column_${ordinal + 1}`,
    dataType,
    typeArgs: typeArgsFor(dataType),
    ordinal,
    primaryKey,
    nullable: !primaryKey,
    unique: primaryKey,
    identity: primaryKey,
    defaultValue: null,
    comment: null,
  };
}

/** Ordinals are canonical column order; never reuse one that is still present. */
export function nextColumnOrdinal(table: TableDto): number {
  return table.columns.reduce((max, column) => Math.max(max, column.ordinal), -1) + 1;
}

export function newTable(document: DiagramDocumentDto, x: number, y: number): TableDto {
  let index = document.tables.length + 1;
  const names = new Set(document.tables.map((table) => table.name.toLowerCase()));
  while (names.has(`table_${index}`)) {
    index += 1;
  }
  return {
    id: newId(),
    name: `table_${index}`,
    description: null,
    x,
    y,
    width: 260,
    height: null,
    fillColor: null,
    columns: [newColumn(0, true)],
  };
}

export function newRelationship(
  sourceTableId: string,
  sourceColumnId: string,
  targetTableId: string,
  targetColumnId: string,
  kind: RelationshipKind = 'DATABASE',
): RelationshipDto {
  return normalizeRelationship({
    id: newId(),
    kind,
    name: null,
    cardinality: 'MANY_TO_ONE',
    sourceTableId,
    sourceColumnId,
    targetTableId,
    targetColumnId,
    sourceAlias: null,
    targetAlias: null,
    joinType: null,
    constraintName: null,
    onDelete: null,
    onUpdate: null,
    deferrable: false,
    description: null,
  });
}

function normalizeRelationship(relationship: RelationshipDto): RelationshipDto {
  if (relationship.kind === 'DATABASE') {
    return { ...relationship, joinType: null };
  }
  return {
    ...relationship,
    joinType: relationship.joinType ?? 'INNER',
    constraintName: null,
    onDelete: null,
    onUpdate: null,
    deferrable: false,
  };
}

/** Drops canvas metadata whose canonical object no longer exists. */
function pruneCanvasMeta(document: DiagramDocumentDto): DiagramDocumentDto {
  const tableIds = new Set(document.tables.map((table) => table.id));
  const columnIds = new Set(document.tables.flatMap((table) => table.columns.map((column) => column.id)));
  const relationshipIds = new Set(document.relationships.map((relationship) => relationship.id));

  const filterMeta = <T>(
    source: Record<string, T> | undefined,
    valid: (id: string) => boolean,
  ): Record<string, T> | undefined => {
    if (!source) {
      return undefined;
    }
    const entries = Object.entries(source).filter(([id]) => valid(id));
    if (entries.length === Object.keys(source).length) {
      return undefined;
    }
    return Object.fromEntries(entries);
  };

  const tableMeta = filterMeta(document.canvas.tableMeta, (id) => tableIds.has(id));
  const columnMeta = filterMeta(document.canvas.columnMeta, (id) => columnIds.has(id));
  const relationshipMeta = filterMeta(document.canvas.relationshipMeta, (id) =>
    relationshipIds.has(id),
  );
  if (!tableMeta && !columnMeta && !relationshipMeta) {
    return document;
  }
  return {
    ...document,
    canvas: {
      ...document.canvas,
      ...(tableMeta ? { tableMeta } : {}),
      ...(columnMeta ? { columnMeta } : {}),
      ...(relationshipMeta ? { relationshipMeta } : {}),
    },
  };
}

/** Keeps the DSL `fk` flag aligned with canonical database relationships. */
function syncForeignKeyFlags(document: DiagramDocumentDto): DiagramDocumentDto {
  const referenced = new Set(
    document.relationships
      .filter((relationship) => relationship.kind === 'DATABASE')
      .flatMap((relationship) => [relationship.sourceColumnId, relationship.targetColumnId]),
  );
  const source = document.canvas.columnMeta;
  if (!source) {
    return document;
  }
  let changed = false;
  const columnMeta: Record<string, ColumnVisualMeta> = {};
  for (const [id, meta] of Object.entries(source)) {
    const foreignKey = meta.foreignKey || referenced.has(id);
    columnMeta[id] = foreignKey === meta.foreignKey ? meta : { ...meta, foreignKey };
    changed ||= foreignKey !== meta.foreignKey;
  }
  return changed ? { ...document, canvas: { ...document.canvas, columnMeta } } : document;
}

export function addTable(document: DiagramDocumentDto, table: TableDto): DiagramDocumentDto {
  return { ...document, tables: [...document.tables, table] };
}

export function updateTable(
  document: DiagramDocumentDto,
  id: string,
  patch: Partial<Omit<TableDto, 'id' | 'columns'>>,
): DiagramDocumentDto {
  return {
    ...document,
    tables: document.tables.map((table) => (table.id === id ? { ...table, ...patch } : table)),
  };
}

export function servicesOf(document: DiagramDocumentDto): ServiceMeta[] {
  return document.canvas.services ?? [];
}

export function setServices(
  document: DiagramDocumentDto,
  services: ServiceMeta[],
): DiagramDocumentDto {
  return { ...document, canvas: { ...document.canvas, services } };
}

function boundsForService(document: DiagramDocumentDto, service: ServiceMeta): ServiceMeta {
  if (service.autoSize === false) {
    return service;
  }
  const members = document.tables.filter((table) => service.tableIds.includes(table.id));
  if (!members.length) {
    return service;
  }
  const minX = Math.min(...members.map((table) => table.x));
  const minY = Math.min(...members.map((table) => table.y));
  const maxX = Math.max(...members.map((table) => table.x + table.width));
  const maxY = Math.max(
    ...members.map((table) => table.y + (table.height ?? 34 + table.columns.length * 26 + 2)),
  );
  return { ...service, x: minX - 40, y: minY - 90, width: maxX - minX + 80, height: maxY - minY + 120 };
}

export function syncServiceBounds(document: DiagramDocumentDto): DiagramDocumentDto {
  return setServices(
    document,
    servicesOf(document).map((service) => boundsForService(document, service)),
  );
}

export function newService(index: number, x: number, y: number): ServiceMeta {
  return {
    id: newId(),
    name: `SERVICE-${index}`,
    color: ['#60a5fa', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#22d3ee'][
      index % 6
    ],
    icon: null,
    x,
    y,
    width: 600,
    height: 320,
    collapsed: false,
    autoSize: true,
    metadata: {},
    tableIds: [],
  };
}

export function addService(document: DiagramDocumentDto, service: ServiceMeta): DiagramDocumentDto {
  return setServices(document, [...servicesOf(document), service]);
}

export function updateService(
  document: DiagramDocumentDto,
  id: string,
  patch: Partial<Omit<ServiceMeta, 'id'>>,
): DiagramDocumentDto {
  const updated = servicesOf(document).map((service) => {
    if (service.id !== id) {
      return service;
    }
    const next = { ...service, ...patch };
    return next.autoSize === false ? next : boundsForService(document, next);
  });
  return setServices(
    document,
    updated,
  );
}

const TOPOLOGY_MANAGED = 'databasetopologymanaged';
const TOPOLOGY_ORIGINAL_NAME = 'databasetopologyoriginalname';
const TOPOLOGY_ORIGINAL_CONSTRAINT = 'databasetopologyoriginalconstraint';
const TOPOLOGY_ORIGINAL_ON_DELETE = 'databasetopologyoriginalondelete';
const TOPOLOGY_ORIGINAL_ON_UPDATE = 'databasetopologyoriginalonupdate';
const TOPOLOGY_ORIGINAL_DEFERRABLE = 'databasetopologyoriginaldeferrable';
const TOPOLOGY_ORIGINAL_WARNING = 'databasetopologyoriginalwarning';

function serviceForTable(document: DiagramDocumentDto, tableId: string): string | null {
  const table = document.tables.find((item) => item.id === tableId);
  return (
    document.canvas.tableMeta?.[tableId]?.serviceId ??
    table?.serviceId ??
    document.canvas.services?.find((service) => service.tableIds.includes(tableId))?.id ??
    null
  );
}

const LEGACY_SHARED_DATABASE_ID = 'legacy-shared-database';

export interface ServiceDatabaseGroup {
  id: string;
  serviceIds: string[];
  serviceNames: string[];
}

export function databaseIdForService(
  document: DiagramDocumentDto,
  serviceId: string,
): string | null {
  const service = servicesOf(document).find((item) => item.id === serviceId);
  if (!service) {
    return null;
  }
  if (service.databaseId) {
    return service.databaseId;
  }
  return document.canvas.databaseTopology === 'DATABASE_PER_SERVICE'
    ? `legacy-service-database:${service.id}`
    : LEGACY_SHARED_DATABASE_ID;
}

export function databaseIdForTable(document: DiagramDocumentDto, tableId: string): string {
  const serviceId = serviceForTable(document, tableId);
  return serviceId
    ? databaseIdForService(document, serviceId) ?? LEGACY_SHARED_DATABASE_ID
    : LEGACY_SHARED_DATABASE_ID;
}

export function serviceDatabaseGroups(document: DiagramDocumentDto): ServiceDatabaseGroup[] {
  const groups = new Map<string, ServiceDatabaseGroup>();
  for (const service of servicesOf(document)) {
    const id = databaseIdForService(document, service.id);
    if (!id) {
      continue;
    }
    const group = groups.get(id) ?? { id, serviceIds: [], serviceNames: [] };
    group.serviceIds.push(service.id);
    group.serviceNames.push(service.name);
    groups.set(id, group);
  }
  return [...groups.values()];
}

function relationshipMeta(
  document: DiagramDocumentDto,
  relationship: RelationshipDto,
): RelationshipVisualMeta {
  const source = document.tables.find((table) => table.id === relationship.sourceTableId);
  const target = document.tables.find((table) => table.id === relationship.targetTableId);
  const sourceColumn = source?.columns.find((column) => column.id === relationship.sourceColumnId);
  const targetColumn = target?.columns.find((column) => column.id === relationship.targetColumnId);
  const existing = document.canvas.relationshipMeta?.[relationship.id];
  return existing ?? {
    joinCondition: `${source?.name ?? ''}.${sourceColumn?.name ?? ''} = ${target?.name ?? ''}.${targetColumn?.name ?? ''}`,
    sourceServiceId: serviceForTable(document, relationship.sourceTableId),
    targetServiceId: serviceForTable(document, relationship.targetTableId),
    warning: null,
    metadata: {},
  };
}

function encodeNullable(value: string | null): string {
  return value === null ? '' : `value:${encodeURIComponent(value)}`;
}

function decodeNullable(value: string | undefined): string | null {
  return value?.startsWith('value:') ? decodeURIComponent(value.slice(6)) : null;
}

function markTopologyManaged(
  document: DiagramDocumentDto,
  relationship: RelationshipDto,
  original: RelationshipDto,
): DiagramDocumentDto {
  const meta = relationshipMeta(document, relationship);
  return {
    ...document,
    canvas: {
      ...document.canvas,
      relationshipMeta: {
        ...document.canvas.relationshipMeta,
        [relationship.id]: {
          ...meta,
          metadata: {
            ...meta.metadata,
            [TOPOLOGY_MANAGED]: 'true',
            [TOPOLOGY_ORIGINAL_NAME]: encodeNullable(original.name),
            [TOPOLOGY_ORIGINAL_CONSTRAINT]: encodeNullable(original.constraintName),
            [TOPOLOGY_ORIGINAL_ON_DELETE]: encodeNullable(original.onDelete),
            [TOPOLOGY_ORIGINAL_ON_UPDATE]: encodeNullable(original.onUpdate),
            [TOPOLOGY_ORIGINAL_DEFERRABLE]: String(original.deferrable),
            [TOPOLOGY_ORIGINAL_WARNING]: encodeNullable(meta.warning),
          },
        },
      },
    },
  };
}

function clearTopologyManagedMetadata(
  document: DiagramDocumentDto,
  relationshipId: string,
): DiagramDocumentDto {
  const meta = document.canvas.relationshipMeta?.[relationshipId];
  if (!meta || meta.metadata[TOPOLOGY_MANAGED] !== 'true') {
    return document;
  }
  const metadata = { ...meta.metadata };
  for (const key of [
    TOPOLOGY_MANAGED,
    TOPOLOGY_ORIGINAL_NAME,
    TOPOLOGY_ORIGINAL_CONSTRAINT,
    TOPOLOGY_ORIGINAL_ON_DELETE,
    TOPOLOGY_ORIGINAL_ON_UPDATE,
    TOPOLOGY_ORIGINAL_DEFERRABLE,
    TOPOLOGY_ORIGINAL_WARNING,
  ]) {
    delete metadata[key];
  }
  return {
    ...document,
    canvas: {
      ...document.canvas,
      relationshipMeta: {
        ...document.canvas.relationshipMeta,
        [relationshipId]: { ...meta, metadata },
      },
    },
  };
}

export function markRelationshipTopologyManaged(
  document: DiagramDocumentDto,
  relationshipId: string,
): DiagramDocumentDto {
  const relationship = document.relationships.find((item) => item.id === relationshipId);
  if (!relationship || relationship.kind !== 'APPLICATION') {
    return document;
  }
  const original = {
    ...relationship,
    kind: 'DATABASE' as const,
    joinType: null,
    constraintName: null,
    onDelete: null,
    onUpdate: null,
    deferrable: false,
  };
  return markTopologyManaged(document, relationship, original);
}

function referentialAction(value: string | null): ReferentialAction | null {
  const actions: ReferentialAction[] = [
    'NO_ACTION',
    'RESTRICT',
    'CASCADE',
    'SET_NULL',
    'SET_DEFAULT',
  ];
  return value && actions.includes(value as ReferentialAction) ? value as ReferentialAction : null;
}

function restoreTopologyManagedRelationship(
  document: DiagramDocumentDto,
  relationship: RelationshipDto,
  meta: RelationshipVisualMeta,
): DiagramDocumentDto {
  const updated = normalizeRelationship({
    ...relationship,
    kind: 'DATABASE',
    name: decodeNullable(meta.metadata[TOPOLOGY_ORIGINAL_NAME]),
    constraintName: decodeNullable(meta.metadata[TOPOLOGY_ORIGINAL_CONSTRAINT]),
    onDelete: referentialAction(decodeNullable(meta.metadata[TOPOLOGY_ORIGINAL_ON_DELETE])),
    onUpdate: referentialAction(decodeNullable(meta.metadata[TOPOLOGY_ORIGINAL_ON_UPDATE])),
    deferrable: meta.metadata[TOPOLOGY_ORIGINAL_DEFERRABLE] === 'true',
  });
  const metadata = { ...meta.metadata };
  for (const key of [
    TOPOLOGY_MANAGED,
    TOPOLOGY_ORIGINAL_NAME,
    TOPOLOGY_ORIGINAL_CONSTRAINT,
    TOPOLOGY_ORIGINAL_ON_DELETE,
    TOPOLOGY_ORIGINAL_ON_UPDATE,
    TOPOLOGY_ORIGINAL_DEFERRABLE,
    TOPOLOGY_ORIGINAL_WARNING,
  ]) {
    delete metadata[key];
  }
  return {
    ...document,
    relationships: document.relationships.map((item) =>
      item.id === relationship.id ? updated : item,
    ),
    canvas: {
      ...document.canvas,
      relationshipMeta: {
        ...document.canvas.relationshipMeta,
        [relationship.id]: {
          ...meta,
          warning: decodeNullable(meta.metadata[TOPOLOGY_ORIGINAL_WARNING]),
          metadata,
        },
      },
    },
  };
}

function clearConvertedForeignKeyFlags(
  document: DiagramDocumentDto,
  convertedColumnIds: ReadonlySet<string>,
): DiagramDocumentDto {
  const source = document.canvas.columnMeta;
  if (!source || convertedColumnIds.size === 0) {
    return document;
  }
  const databaseColumns = new Set(
    document.relationships
      .filter((relationship) => relationship.kind === 'DATABASE')
      .flatMap((relationship) => [
        relationship.sourceColumnId,
        relationship.targetColumnId,
      ]),
  );
  const columnMeta = { ...source };
  for (const columnId of convertedColumnIds) {
    const meta = columnMeta[columnId];
    if (!meta || databaseColumns.has(columnId)) {
      continue;
    }
    const metadata = { ...meta.metadata };
    delete metadata['referencesTable'];
    delete metadata['referencesColumn'];
    delete metadata['referencestable'];
    delete metadata['referencescolumn'];
    columnMeta[columnId] = { ...meta, foreignKey: false, metadata };
  }
  return { ...document, canvas: { ...document.canvas, columnMeta } };
}

function syncDatabaseRelationships(document: DiagramDocumentDto): DiagramDocumentDto {
  let next = document;
  const convertedColumnIds = new Set<string>();
  for (const relationship of document.relationships) {
    const sharesDatabase =
      databaseIdForTable(document, relationship.sourceTableId) ===
      databaseIdForTable(document, relationship.targetTableId);
    const meta = next.canvas.relationshipMeta?.[relationship.id];
    if (relationship.kind === 'DATABASE' && !sharesDatabase) {
      const updated = normalizeRelationship({ ...relationship, kind: 'APPLICATION' });
      convertedColumnIds.add(relationship.sourceColumnId);
      convertedColumnIds.add(relationship.targetColumnId);
      next = {
        ...next,
        relationships: next.relationships.map((item) =>
          item.id === relationship.id ? updated : item,
        ),
      };
      next = markTopologyManaged(next, updated, relationship);
    } else if (
      relationship.kind === 'APPLICATION' &&
      sharesDatabase &&
      meta?.metadata[TOPOLOGY_MANAGED] === 'true'
    ) {
      next = restoreTopologyManagedRelationship(next, relationship, meta);
    }
  }
  next = clearConvertedForeignKeyFlags(next, convertedColumnIds);
  return syncForeignKeyFlags(next);
}

export function setServiceDatabase(
  document: DiagramDocumentDto,
  serviceId: string,
  databaseId: string,
): DiagramDocumentDto {
  const service = servicesOf(document).find((item) => item.id === serviceId);
  if (!service || !databaseId.trim() || databaseIdForService(document, serviceId) === databaseId) {
    return document;
  }
  const services = servicesOf(document).map((item) =>
    item.id === serviceId ? { ...item, databaseId } : item,
  );
  return syncDatabaseRelationships({
    ...document,
    canvas: { ...document.canvas, services },
  });
}

export function setDatabaseTopology(
  document: DiagramDocumentDto,
  topology: DatabaseTopology,
): DiagramDocumentDto {
  if ((document.canvas.databaseTopology ?? 'SHARED') === topology) {
    return document;
  }
  return syncDatabaseRelationships({
    ...document,
    canvas: { ...document.canvas, databaseTopology: topology },
  });
}

export function moveService(
  document: DiagramDocumentDto,
  id: string,
  x: number,
  y: number,
): DiagramDocumentDto {
  const service = servicesOf(document).find((item) => item.id === id);
  if (!service || (service.x === x && service.y === y)) {
    return document;
  }
  const dx = x - service.x;
  const dy = y - service.y;
  const tables = document.tables.map((table) =>
    service.tableIds.includes(table.id) ? { ...table, x: table.x + dx, y: table.y + dy } : table,
  );
  const services = servicesOf(document).map((item) =>
    item.id === id ? { ...item, x, y } : item,
  );
  return clearRoutesForMovedTables(
    { ...document, tables, canvas: { ...document.canvas, services } },
    new Set(service.tableIds),
  );
}

export function toggleService(document: DiagramDocumentDto, id: string): DiagramDocumentDto {
  return setServices(
    document,
    servicesOf(document).map((service) =>
      service.id === id ? { ...service, collapsed: !service.collapsed } : service,
    ),
  );
}

export function removeService(document: DiagramDocumentDto, id: string): DiagramDocumentDto {
  const service = servicesOf(document).find((item) => item.id === id);
  if (!service) {
    return document;
  }
  const tableIds = new Set(service.tableIds);
  const tableMeta = { ...(document.canvas.tableMeta ?? {}) };
  for (const tableId of tableIds) {
    delete tableMeta[tableId];
  }
  return {
    ...document,
    tables: document.tables.filter((table) => !tableIds.has(table.id)),
    relationships: document.relationships.filter(
      (relationship) =>
        !tableIds.has(relationship.sourceTableId) && !tableIds.has(relationship.targetTableId),
    ),
    canvas: {
      ...document.canvas,
      services: servicesOf(document).filter((item) => item.id !== id),
      tableMeta,
    },
  };
}

export function assignTableToService(
  document: DiagramDocumentDto,
  tableId: string,
  serviceId: string | null,
): DiagramDocumentDto {
  const services = servicesOf(document).map((service) => {
    const members = service.tableIds.filter((id) => id !== tableId);
    return service.id === serviceId ? { ...service, tableIds: [...members, tableId] } : { ...service, tableIds: members };
  });
  const tables = document.tables.map((table) =>
    table.id === tableId ? { ...table, serviceId } : table,
  );
  const currentMeta = document.canvas.tableMeta ?? {};
  return syncServiceBounds({
    ...document,
    tables,
    canvas: {
      ...document.canvas,
      services,
      tableMeta: {
        ...currentMeta,
        [tableId]: {
          ...(currentMeta[tableId] ?? {
            serviceId: null,
            icon: null,
            color: null,
            collapsed: false,
            metadata: {},
            comment: null,
          }),
          serviceId,
        },
      },
    },
  });
}

export function updateTableMeta(
  document: DiagramDocumentDto,
  tableId: string,
  patch: Partial<TableVisualMeta>,
): DiagramDocumentDto {
  const current = document.canvas.tableMeta ?? {};
  return {
    ...document,
    canvas: {
      ...document.canvas,
      tableMeta: { ...current, [tableId]: { ...(current[tableId] ?? {
        serviceId: null,
        icon: null,
        color: null,
        collapsed: false,
        metadata: {},
        comment: null,
      }), ...patch } },
    },
  };
}

export function duplicateTable(
  document: DiagramDocumentDto,
  id: string,
): { document: DiagramDocumentDto; id: string | null } {
  const table = document.tables.find((item) => item.id === id);
  if (!table) {
    return { document, id: null };
  }
  const copyId = newId();
  const name = `${table.name}_copy`;
  const columnIds = new Map(table.columns.map((column) => [column.id, newId()]));
  const copy: TableDto = {
    ...table,
    id: copyId,
    name,
    x: table.x + 40,
    y: table.y + 40,
    columns: table.columns.map((column, index) => ({
      ...column,
      id: columnIds.get(column.id)!,
      ordinal: index,
    })),
  };
  const service = servicesOf(document).find((item) => item.tableIds.includes(id));
  const services = service
    ? servicesOf(document).map((item) =>
        item.id === service.id ? { ...item, tableIds: [...item.tableIds, copyId] } : item,
      )
    : servicesOf(document);

  const tableMeta = document.canvas.tableMeta?.[id]
    ? { ...document.canvas.tableMeta, [copyId]: { ...document.canvas.tableMeta[id] } }
    : document.canvas.tableMeta;
  const oldColumnMeta = document.canvas.columnMeta ?? {};
  let columnMeta = document.canvas.columnMeta;
  for (const [oldId, newColumnId] of columnIds) {
    if (oldColumnMeta[oldId]) {
      columnMeta = {
        ...(columnMeta ?? {}),
        [newColumnId]: { ...oldColumnMeta[oldId], metadata: { ...oldColumnMeta[oldId].metadata } },
      };
    }
  }
  return {
    document: {
      ...addTable(document, copy),
      canvas: { ...document.canvas, services, ...(tableMeta ? { tableMeta } : {}), ...(columnMeta ? { columnMeta } : {}) },
    },
    id: copyId,
  };
}

export function addAnnotation(
  document: DiagramDocumentDto,
  annotation: CanvasAnnotation,
): DiagramDocumentDto {
  return {
    ...document,
    canvas: {
      ...document.canvas,
      annotations: [...(document.canvas.annotations ?? []), annotation],
    },
  };
}

export function removeAnnotation(
  document: DiagramDocumentDto,
  id: string,
): DiagramDocumentDto {
  return {
    ...document,
    canvas: {
      ...document.canvas,
      annotations: (document.canvas.annotations ?? []).filter((item) => item.id !== id),
    },
  };
}

export function setDslState(
  document: DiagramDocumentDto,
  patch: { dslText?: string; diagnostics?: DslDiagnostic[]; dslSignature?: string },
): DiagramDocumentDto {
  return { ...document, canvas: { ...document.canvas, ...patch } };
}

export function moveTable(
  document: DiagramDocumentDto,
  id: string,
  x: number,
  y: number,
): DiagramDocumentDto {
  const current = document.tables.find((table) => table.id === id);
  if (!current || (current.x === x && current.y === y)) {
    return document;
  }
  const moved = clearRoutesForMovedTables(
    updateTable(document, id, { x, y }),
    new Set([id]),
  );
  const service = servicesOf(moved).find((item) => item.tableIds.includes(id));
  return service ? setServices(moved, servicesOf(moved).map((item) => (item.id === service.id ? boundsForService(moved, item) : item))) : moved;
}

export function removeTable(document: DiagramDocumentDto, id: string): DiagramDocumentDto {
  const removed: DiagramDocumentDto = {
    ...document,
    tables: document.tables.filter((table) => table.id !== id),
    relationships: document.relationships.filter(
      (relationship) =>
        relationship.sourceTableId !== id && relationship.targetTableId !== id,
    ),
  };
  const services = servicesOf(removed).map((service) =>
    service.tableIds.includes(id)
      ? { ...service, tableIds: service.tableIds.filter((tableId) => tableId !== id) }
      : service,
  );
  return pruneCanvasMeta(
    setServices(removed, services.map((service) => boundsForService(removed, service))),
  );
}

export function addColumn(
  document: DiagramDocumentDto,
  tableId: string,
  column: ColumnDto,
): DiagramDocumentDto {
  const columnMeta = { ...(document.canvas.columnMeta ?? {}) };
  columnMeta[column.id] ??= { foreignKey: false, metadata: {}, comment: column.comment };
  return {
    ...document,
    tables: document.tables.map((table) =>
      table.id === tableId ? { ...table, columns: [...table.columns, column] } : table,
    ),
    canvas: { ...document.canvas, columnMeta },
  };
}

export function updateColumn(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
  patch: Partial<Omit<ColumnDto, 'id' | 'ordinal'>>,
): DiagramDocumentDto {
  return {
    ...document,
    tables: document.tables.map((table) =>
      table.id === tableId
        ? {
            ...table,
            columns: table.columns.map((column) => {
              if (column.id !== columnId) {
                return column;
              }
              const merged = { ...column, ...patch };
              if (patch.dataType !== undefined && patch.dataType !== column.dataType) {
                merged.typeArgs = patch.typeArgs ?? typeArgsFor(patch.dataType);
              }
              return merged;
            }),
          }
        : table,
    ),
  };
}

export interface ColumnMetaPatch {
  foreignKey?: boolean;
  /** `null` values remove metadata keys instead of storing a literal null. */
  metadata?: Record<string, string | null>;
}

export type ColumnPropertyPatch = Partial<Omit<ColumnDto, 'id' | 'ordinal'>> & {
  columnMeta?: ColumnMetaPatch;
};

/** Applies column flags, values and canvas metadata as one undoable command. */
function syncForeignKeyRelationship(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
  mode: 'sync' | 'clear' | 'none',
): DiagramDocumentDto {
  if (mode === 'none') {
    return syncForeignKeyFlags(document);
  }

  const meta = document.canvas.columnMeta?.[columnId];
  const foreignKey = meta?.foreignKey === true;
  const referencesTable = meta?.metadata?.['referencesTable'] ?? null;
  const referencesColumn = meta?.metadata?.['referencesColumn'] ?? null;
  const targetTable = referencesTable
    ? document.tables.find((table) => table.id === referencesTable) ?? null
    : null;
  const targetColumn = targetTable && referencesColumn
    ? targetTable.columns.find((column) => column.id === referencesColumn) ?? null
    : null;

  const existing = document.relationships.filter(
    (relationship) =>
      relationship.kind === 'DATABASE' &&
      relationship.sourceTableId === tableId &&
      relationship.sourceColumnId === columnId,
  );

  // Explicit clear, or FK turned off.
  if (mode === 'clear' || !foreignKey) {
    if (existing.length === 0) {
      return syncForeignKeyFlags(document);
    }
    return syncForeignKeyFlags({
      ...document,
      relationships: document.relationships.filter((relationship) => !existing.includes(relationship)),
    });
  }

  // FK is on but reference is incomplete: don't destroy existing edges yet.
  if (!targetTable || !targetColumn) {
    return syncForeignKeyFlags(document);
  }

  const match = existing.find(
    (relationship) =>
      relationship.targetTableId === targetTable.id && relationship.targetColumnId === targetColumn.id,
  );
  let relationships = document.relationships.filter(
    (relationship) => !existing.includes(relationship) || relationship === match,
  );

  if (!match) {
    const replacement = newRelationship(tableId, columnId, targetTable.id, targetColumn.id);
    if (
      !isDuplicateConnection(
        { ...document, relationships },
        replacement.sourceTableId,
        replacement.sourceColumnId,
        replacement.targetTableId,
        replacement.targetColumnId,
        replacement.kind,
      )
    ) {
      relationships = [...relationships, replacement];
    }
  }

  return syncForeignKeyFlags({ ...document, relationships });
}

export function updateColumnProperties(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
  patch: ColumnPropertyPatch,
): DiagramDocumentDto {
  const { columnMeta: metaPatch, ...columnPatch } = patch;
  const exists = document.tables
    .find((table) => table.id === tableId)
    ?.columns.some((column) => column.id === columnId);
  if (!exists) {
    return document;
  }

  let next = Object.keys(columnPatch).length > 0 ? updateColumn(document, tableId, columnId, columnPatch) : document;
  const touchedFk =
    metaPatch?.foreignKey !== undefined ||
    metaPatch?.metadata?.['referencesTable'] !== undefined ||
    metaPatch?.metadata?.['referencesColumn'] !== undefined;
  const clearedFk =
    metaPatch?.foreignKey === false ||
    metaPatch?.metadata?.['referencesTable'] === null ||
    metaPatch?.metadata?.['referencesColumn'] === null;
  if (metaPatch && (metaPatch.foreignKey !== undefined || metaPatch.metadata)) {
    const existing = next.canvas.columnMeta?.[columnId] ?? {
      foreignKey: false,
      metadata: {},
      comment: null,
    };
    const metadata = { ...(existing.metadata ?? {}) };
    for (const [key, value] of Object.entries(metaPatch.metadata ?? {})) {
      if (value === null) {
        delete metadata[key];
      } else {
        metadata[key] = value;
      }
    }
    next = {
      ...next,
      canvas: {
        ...next.canvas,
        columnMeta: {
          ...(next.canvas.columnMeta ?? {}),
          [columnId]: {
            ...existing,
            ...(metaPatch.foreignKey === undefined ? {} : { foreignKey: metaPatch.foreignKey }),
            metadata,
          },
        },
      },
    };
  }
  return syncForeignKeyRelationship(next, tableId, columnId, !touchedFk ? 'none' : clearedFk ? 'clear' : 'sync');
}

/** Moves a column one position and keeps ordinals contiguous. */
export function reorderColumn(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
  direction: -1 | 1,
): DiagramDocumentDto {
  const table = document.tables.find((item) => item.id === tableId);
  if (!table) {
    return document;
  }
  const index = table.columns.findIndex((column) => column.id === columnId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= table.columns.length) {
    return document;
  }
  const columns = [...table.columns];
  const [moved] = columns.splice(index, 1);
  columns.splice(target, 0, moved);
  return {
    ...document,
    tables: document.tables.map((item) =>
      item.id === tableId
        ? { ...item, columns: columns.map((column, ordinal) => ({ ...column, ordinal })) }
        : item,
    ),
  };
}

export function removeColumn(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
): DiagramDocumentDto {
  const removed: DiagramDocumentDto = {
    ...document,
    tables: document.tables.map((table) =>
      table.id === tableId
        ? {
            ...table,
            columns: table.columns
              .filter((column) => column.id !== columnId)
              .map((column, ordinal) => ({ ...column, ordinal })),
          }
        : table,
    ),
    relationships: document.relationships.filter(
      (relationship) =>
        relationship.sourceColumnId !== columnId && relationship.targetColumnId !== columnId,
    ),
  };
  return pruneCanvasMeta(removed);
}

export function addRelationship(
  document: DiagramDocumentDto,
  relationship: RelationshipDto,
): DiagramDocumentDto {
  const duplicate = isDuplicateConnection(
    document,
    relationship.sourceTableId,
    relationship.sourceColumnId,
    relationship.targetTableId,
    relationship.targetColumnId,
    relationship.kind,
  );
  if (duplicate) {
    return document;
  }
  return syncForeignKeyFlags({
    ...document,
    relationships: [...document.relationships, normalizeRelationship(relationship)],
  });
}

export function updateRelationship(
  document: DiagramDocumentDto,
  id: string,
  patch: Partial<Omit<RelationshipDto, 'id'>>,
): DiagramDocumentDto {
  const current = document.relationships.find((relationship) => relationship.id === id);
  if (!current) {
    return document;
  }
  const updated = normalizeRelationship({ ...current, ...patch });
  // Changing kind/cardinality in the inspector must not create a second
  // relationship that duplicates an existing physical or logical connection.
  if (
    isDuplicateConnection(
      document,
      updated.sourceTableId,
      updated.sourceColumnId,
      updated.targetTableId,
      updated.targetColumnId,
      updated.kind,
      id,
    )
  ) {
    return document;
  }
  const endpointsChanged =
    updated.sourceTableId !== current.sourceTableId ||
    updated.sourceColumnId !== current.sourceColumnId ||
    updated.targetTableId !== current.targetTableId ||
    updated.targetColumnId !== current.targetColumnId;
  const markerCleared = updated.kind === current.kind
    ? document
    : clearTopologyManagedMetadata(document, id);
  const next = syncForeignKeyFlags({
    ...markerCleared,
    relationships: document.relationships.map((relationship) =>
      relationship.id === id ? updated : relationship,
    ),
  });
  return endpointsChanged
    ? clearRelationshipRouteVertices(next, new Set([id]))
    : next;
}

export function updateRelationshipRoute(
  document: DiagramDocumentDto,
  id: string,
  routeVertices: Array<{ x: number; y: number }>,
): DiagramDocumentDto {
  const relationship = document.relationships.find((item) => item.id === id);
  if (!relationship || !routeVertices.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) {
    return document;
  }
  const current = document.canvas.relationshipMeta?.[id];
  const vertices = routeVertices.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
  if (JSON.stringify(current?.routeVertices ?? []) === JSON.stringify(vertices)) {
    return document;
  }
  return {
    ...document,
    canvas: {
      ...document.canvas,
      relationshipMeta: {
        ...document.canvas.relationshipMeta,
        [id]: {
          ...relationshipMeta(document, relationship),
          ...current,
          routeVertices: vertices,
        },
      },
    },
  };
}

export function updateRelationshipRouteStyle(
  document: DiagramDocumentDto,
  id: string,
  routeStyle: RelationshipRouteStyle,
): DiagramDocumentDto {
  const relationship = document.relationships.find((item) => item.id === id);
  if (
    !relationship ||
    (routeStyle !== 'smart' && routeStyle !== 'orthogonal' && routeStyle !== 'straight')
  ) {
    return document;
  }
  const current = document.canvas.relationshipMeta?.[id];
  if ((current?.routeStyle ?? 'smart') === routeStyle) {
    return document;
  }
  return {
    ...document,
    canvas: {
      ...document.canvas,
      relationshipMeta: {
        ...document.canvas.relationshipMeta,
        [id]: {
          ...relationshipMeta(document, relationship),
          ...current,
          routeStyle,
        },
      },
    },
  };
}

export function removeRelationship(
  document: DiagramDocumentDto,
  id: string,
): DiagramDocumentDto {
  return pruneCanvasMeta({
    ...document,
    relationships: document.relationships.filter((relationship) => relationship.id !== id),
  });
}

export function setViewport(
  document: DiagramDocumentDto,
  viewport: ViewportDto,
): DiagramDocumentDto {
  return { ...document, canvas: { ...document.canvas, viewport } };
}

export function updateDocumentMeta(
  document: DiagramDocumentDto,
  patch: Partial<Pick<DiagramDocumentDto, 'name' | 'description' | 'databaseType'>>,
): DiagramDocumentDto {
  return { ...document, ...patch };
}

export function setLayout(
  document: DiagramDocumentDto,
  positions: Record<string, { x: number; y: number }>,
): DiagramDocumentDto {
  const laidOut: DiagramDocumentDto = {
    ...document,
    tables: document.tables.map((table) =>
      positions[table.id] ? { ...table, ...positions[table.id] } : table,
    ),
  };
  return syncServiceBounds(laidOut);
}

export function visibleRelationships(
  document: DiagramDocumentDto,
  visibility: 'DATABASE_ONLY' | 'APPLICATION_ONLY' | 'ALL',
): RelationshipDto[] {
  if (visibility === 'ALL') {
    return document.relationships;
  }
  const kind: RelationshipKind = visibility === 'DATABASE_ONLY' ? 'DATABASE' : 'APPLICATION';
  return document.relationships.filter((relationship) => relationship.kind === kind);
}
