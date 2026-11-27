import type {
  CanvasStateDto,
  ColumnDto,
  DatabaseType,
  DiagramDocumentDto,
  DslDiagnostic,
  RelationshipDto,
  RelationshipKind,
  ServiceMeta,
  TableDto,
  ViewportDto,
} from '../../core/api/api.models';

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

export function newColumn(ordinal: number, primaryKey = false): ColumnDto {
  return {
    id: newId(),
    name: primaryKey ? 'id' : `column_${ordinal + 1}`,
    dataType: primaryKey ? 'BIGINT' : 'VARCHAR(255)',
    typeArgs: {},
    ordinal,
    primaryKey,
    nullable: !primaryKey,
    unique: primaryKey,
    identity: primaryKey,
    defaultValue: null,
    comment: null,
  };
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
): RelationshipDto {
  return normalizeRelationship({
    id: newId(),
    kind: 'DATABASE',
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
  return setServices(
    document,
    servicesOf(document).map((service) => (service.id === id ? { ...service, ...patch } : service)),
  );
}

export function moveService(
  document: DiagramDocumentDto,
  id: string,
  x: number,
  y: number,
): DiagramDocumentDto {
  const service = servicesOf(document).find((item) => item.id === id);
  if (!service) {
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
  return { ...document, tables, canvas: { ...document.canvas, services } };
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
  const moved = updateTable(document, id, { x, y });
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
  return setServices(removed, services.map((service) => boundsForService(removed, service)));
}

export function addColumn(
  document: DiagramDocumentDto,
  tableId: string,
  column: ColumnDto,
): DiagramDocumentDto {
  return {
    ...document,
    tables: document.tables.map((table) =>
      table.id === tableId ? { ...table, columns: [...table.columns, column] } : table,
    ),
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
            columns: table.columns.map((column) =>
              column.id === columnId ? { ...column, ...patch } : column,
            ),
          }
        : table,
    ),
  };
}

export function removeColumn(
  document: DiagramDocumentDto,
  tableId: string,
  columnId: string,
): DiagramDocumentDto {
  return {
    ...document,
    tables: document.tables.map((table) =>
      table.id === tableId
        ? { ...table, columns: table.columns.filter((column) => column.id !== columnId) }
        : table,
    ),
    relationships: document.relationships.filter(
      (relationship) =>
        relationship.sourceColumnId !== columnId && relationship.targetColumnId !== columnId,
    ),
  };
}

export function addRelationship(
  document: DiagramDocumentDto,
  relationship: RelationshipDto,
): DiagramDocumentDto {
  const duplicate = document.relationships.some(
    (existing) =>
      existing.kind === relationship.kind &&
      existing.sourceTableId === relationship.sourceTableId &&
      existing.sourceColumnId === relationship.sourceColumnId &&
      existing.targetTableId === relationship.targetTableId &&
      existing.targetColumnId === relationship.targetColumnId,
  );
  if (duplicate) {
    return document;
  }
  return {
    ...document,
    relationships: [...document.relationships, normalizeRelationship(relationship)],
  };
}

export function updateRelationship(
  document: DiagramDocumentDto,
  id: string,
  patch: Partial<Omit<RelationshipDto, 'id'>>,
): DiagramDocumentDto {
  return {
    ...document,
    relationships: document.relationships.map((relationship) =>
      relationship.id === id
        ? normalizeRelationship({ ...relationship, ...patch })
        : relationship,
    ),
  };
}

export function removeRelationship(
  document: DiagramDocumentDto,
  id: string,
): DiagramDocumentDto {
  return {
    ...document,
    relationships: document.relationships.filter((relationship) => relationship.id !== id),
  };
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
