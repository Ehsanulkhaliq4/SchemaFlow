import { inject, Injectable } from '@angular/core';
import type { MatMenuTrigger } from '@angular/material/menu';
import type {
  Cardinality,
  ColumnDto,
  ColumnVisualMeta,
  JoinType,
  ReferentialAction,
  RelationshipDto,
  RelationshipKind,
  RelationshipRouteStyle,
} from '../../../core/api/api.models';
import { DiagramStore } from '../../../state/diagram.store';
import {
  databaseIdForService,
  newId,
  serviceDatabaseGroups,
} from '../diagram.commands';
import type { ColumnPropertyPatch, ServiceDatabaseGroup } from '../diagram.commands';
import {
  relationshipRouteStyle as normalizeRouteStyle,
} from '../relationship-edges';
import type { IconName } from '../../../shared/ui/icon';

export type ColumnProperty =
  | 'primaryKey'
  | 'foreignKey'
  | 'unique'
  | 'nullable'
  | 'notNull'
  | 'identity'
  | 'default'
  | 'comment';

export interface ColumnPropertyOption {
  value: ColumnProperty;
  label: string;
}

/**
 * Schemaless marker for a property whose value field is intentionally empty.
 * `true` would be dropped by the DSL metadata serializer, so use a literal.
 */
const PROPERTY_MARKER = 'yes';
const OWN_DATABASE_VALUE = '__own_service_database__';

/**
 * Editing logic for every inspector kind. The panel provides this facade to
 * its child editors so templates stay small and all mutations continue to go
 * through DiagramStore (and therefore patch the DSL).
 */
@Injectable()
export class InspectorFacade {
  readonly store = inject(DiagramStore);
  readonly ownDatabaseValue = OWN_DATABASE_VALUE;

  readonly colorPalette = [
    '#60a5fa', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899', '#ef4444', '#f97316',
    '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#64748b',
  ];

  readonly dataTypes: string[] = [
    'BIGINT', 'INTEGER', 'INT', 'SMALLINT', 'TINYINT',
    'SERIAL', 'BIGSERIAL', 'UUID',
    'VARCHAR(255)', 'VARCHAR(100)', 'CHAR(36)', 'TEXT', 'CLOB',
    'BOOLEAN', 'BOOL',
    'NUMERIC(10,2)', 'DECIMAL(10,2)', 'DOUBLE PRECISION', 'REAL', 'FLOAT',
    'DATE', 'TIME', 'TIMESTAMP', 'TIMESTAMPTZ', 'DATETIME',
    'JSON', 'JSONB', 'BYTEA', 'BLOB',
  ];

  readonly columnPropertyOptions: ColumnPropertyOption[] = [
    { value: 'primaryKey', label: 'Primary Key' },
    { value: 'foreignKey', label: 'Foreign Key' },
    { value: 'unique', label: 'Unique' },
    { value: 'nullable', label: 'Nullable' },
    { value: 'notNull', label: 'Not Null' },
    { value: 'identity', label: 'Auto Increment / Identity' },
    { value: 'default', label: 'Default Value' },
    { value: 'comment', label: 'Comment' },
  ];

  readonly routeStyles: Array<{
    value: RelationshipRouteStyle;
    label: string;
    icon: IconName;
    hint: string;
  }> = [
    {
      value: 'smart',
      label: 'Smart',
      icon: 'sparkles',
      hint: 'Route around entity cards automatically and avoid overlaps',
    },
    {
      value: 'orthogonal',
      label: 'Orthogonal',
      icon: 'git-branch',
      hint: 'Right-angle bends between entities',
    },
    {
      value: 'straight',
      label: 'Straight',
      icon: 'arrow-right',
      hint: 'Direct straight connector between entities',
    },
  ];
  readonly kinds: RelationshipKind[] = ['DATABASE', 'APPLICATION'];
  readonly cardinalities: Cardinality[] = [
    'ONE_TO_ONE',
    'ONE_TO_MANY',
    'MANY_TO_ONE',
    'MANY_TO_MANY',
  ];
  readonly joinTypes: JoinType[] = ['INNER', 'LEFT', 'RIGHT', 'FULL_OUTER'];
  readonly actions: ReferentialAction[] = [
    'NO_ACTION',
    'RESTRICT',
    'CASCADE',
    'SET_NULL',
    'SET_DEFAULT',
  ];

  private value(event: Event): string | null {
    const raw = (event.target as HTMLInputElement | null)?.value?.trim();
    return raw ? raw : null;
  }

  /* ── Shared labels ── */

  selectedTableName(): string {
    return this.store.selectedTable()?.name ?? 'Table';
  }

  selectedColumnTable(): string {
    return this.store.selectedTable()?.name ?? '';
  }

  tableName(tableId: string): string {
    return this.store.document()?.tables.find((table) => table.id === tableId)?.name ?? tableId;
  }

  columnName(tableId: string, columnId: string): string {
    return (
      this.store.document()?.tables
        .find((table) => table.id === tableId)
        ?.columns.find((column) => column.id === columnId)?.name ?? columnId
    );
  }

  selectTable(tableId: string): void {
    this.store.select({ kind: 'table', id: tableId });
  }

  editTableFromColumn(): void {
    const table = this.store.selectedTable();
    if (table) {
      this.store.select({ kind: 'table', id: table.id });
    }
  }

  /* ── Table ── */

  onTableName(event: Event): void {
    const id = this.store.selectedTable()?.id;
    const name = this.value(event);
    if (id && name) {
      this.store.updateTable(id, { name });
    }
  }

  onTableDescription(event: Event): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.updateTable(id, { description: this.value(event) });
    }
  }

  onTableWidth(event: Event): void {
    const id = this.store.selectedTable()?.id;
    const width = Number(this.value(event));
    if (id && Number.isFinite(width) && width >= 180) {
      this.store.updateTable(id, { width: Math.min(Math.round(width), 600) });
    }
  }

  addColumn(): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.addColumn(id);
    }
  }

  deleteTable(): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.deleteTable(id);
    }
  }

  duplicateTable(): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.duplicateTable(id);
    }
  }

  tableMeta() {
    const id = this.store.selectedTable()?.id;
    return id ? this.store.document()?.canvas.tableMeta?.[id] ?? null : null;
  }

  tableMetadataText(): string {
    return JSON.stringify(this.tableMeta()?.metadata ?? {});
  }

  onTableService(serviceId: string): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.assignTableToService(id, serviceId || null);
    }
  }

  onTableIcon(event: Event): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.updateTableMeta(id, { icon: this.value(event) });
    }
  }

  onTableColor(event: Event, trigger?: MatMenuTrigger): void {
    const id = this.store.selectedTable()?.id;
    const color = this.validatedColor(event);
    if (id && color) {
      this.store.updateTableMeta(id, { color });
      trigger?.closeMenu();
    }
  }

  onTableColorValue(color: string, trigger?: MatMenuTrigger): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.updateTableMeta(id, { color });
      trigger?.closeMenu();
    }
  }

  onTableCollapsed(collapsed: boolean): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.updateTableMeta(id, { collapsed });
    }
  }

  onTableMetadata(event: Event): void {
    const id = this.store.selectedTable()?.id;
    const metadata = this.parseMetadata(event);
    if (id && metadata) {
      this.store.updateTableMeta(id, { metadata });
    }
  }

  tableColumns(): ColumnDto[] {
    return this.store.selectedTable()?.columns ?? [];
  }

  isSelectedColumn(columnId: string): boolean {
    const selection = this.store.selection();
    return selection?.kind === 'column' && selection.id === columnId;
  }

  editColumn(columnId: string): void {
    const tableId = this.store.selectedTable()?.id;
    if (tableId) {
      this.store.select({ kind: 'column', id: columnId, tableId });
    }
  }

  moveColumn(columnId: string, direction: -1 | 1): void {
    const tableId = this.store.selectedTable()?.id;
    if (tableId) {
      this.store.reorderColumn(tableId, columnId, direction);
    }
  }

  deleteColumnById(columnId: string): void {
    const tableId = this.store.selectedTable()?.id;
    if (tableId) {
      this.store.deleteColumn(tableId, columnId);
    }
  }

  columnBadge(tableId: string, columnId: string): string {
    const column = this.store.document()?.tables
      .find((table) => table.id === tableId)
      ?.columns.find((item) => item.id === columnId);
    if (!column) {
      return '·';
    }
    if (column.primaryKey) {
      return 'PK';
    }
    if (this.store.document()?.canvas.columnMeta?.[columnId]?.foreignKey) {
      return 'FK';
    }
    if (column.unique) {
      return 'U';
    }
    return '·';
  }

  tableRelationships(): RelationshipDto[] {
    const tableId = this.store.selectedTable()?.id;
    if (!tableId) {
      return [];
    }
    return (
      this.store.document()?.relationships.filter(
        (relationship) =>
          relationship.sourceTableId === tableId || relationship.targetTableId === tableId,
      ) ?? []
    );
  }

  relationshipSummary(relationshipId: string): string {
    const relationship = this.store.document()?.relationships.find(
      (item) => item.id === relationshipId,
    );
    if (!relationship) {
      return relationshipId;
    }
    const endpoint = (tableId: string, columnId: string): string =>
      `${this.tableName(tableId)}.${this.columnName(tableId, columnId)}`;
    const operator = relationship.kind === 'DATABASE' ? '<' : '-';
    return `${endpoint(relationship.sourceTableId, relationship.sourceColumnId)} ${operator} ${endpoint(relationship.targetTableId, relationship.targetColumnId)}`;
  }

  editRelationship(relationshipId: string): void {
    this.store.select({ kind: 'relationship', id: relationshipId });
  }

  /* ── Service ── */

  onServiceName(event: Event): void {
    const id = this.store.selectedService()?.id;
    const name = this.value(event);
    if (id && name) {
      this.store.updateServiceGroup(id, { name });
    }
  }

  onServiceIcon(event: Event): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.updateServiceGroup(id, { icon: this.value(event) });
    }
  }

  onServiceColor(event: Event, trigger?: MatMenuTrigger): void {
    const id = this.store.selectedService()?.id;
    const color = this.validatedColor(event);
    if (id && color) {
      this.store.updateServiceGroup(id, { color });
      trigger?.closeMenu();
    }
  }

  onServiceColorValue(color: string, trigger?: MatMenuTrigger): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.updateServiceGroup(id, { color });
      trigger?.closeMenu();
    }
  }

  private validatedColor(event: Event): string | null {
    const color = this.value(event);
    const input = event.target;
    if (!color || !/^#[\da-f]{6}$/i.test(color)) {
      if (typeof HTMLInputElement !== 'undefined' && input instanceof HTMLInputElement) {
        input.setCustomValidity('Enter a 6-digit hex color, for example #3f51b5.');
        input.reportValidity();
      }
      return null;
    }

    if (typeof HTMLInputElement !== 'undefined' && input instanceof HTMLInputElement) {
      input.setCustomValidity('');
    }
    return color.toLowerCase();
  }

  onServiceCollapsed(collapsed: boolean): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.updateServiceGroup(id, { collapsed });
    }
  }

  serviceDatabaseSelection(): string {
    const document = this.store.document();
    const service = this.store.selectedService();
    if (!document || !service) {
      return OWN_DATABASE_VALUE;
    }
    const databaseId = databaseIdForService(document, service.id);
    const group = serviceDatabaseGroups(document).find((item) => item.id === databaseId);
    return group?.serviceIds.some((id) => id !== service.id)
      ? databaseId ?? OWN_DATABASE_VALUE
      : OWN_DATABASE_VALUE;
  }

  shareableDatabaseGroups(): ServiceDatabaseGroup[] {
    const document = this.store.document();
    const service = this.store.selectedService();
    if (!document || !service) {
      return [];
    }
    return serviceDatabaseGroups(document).filter((group) =>
      group.serviceIds.some((id) => id !== service.id),
    );
  }

  databaseGroupLabel(group: ServiceDatabaseGroup): string {
    const currentServiceId = this.store.selectedService()?.id;
    const names = group.serviceNames.filter(
      (_, index) => group.serviceIds[index] !== currentServiceId,
    );
    return `Share with ${names.join(', ')}`;
  }

  onServiceDatabaseChange(databaseId: string): void {
    const service = this.store.selectedService();
    if (service) {
      this.store.updateServiceDatabase(
        service.id,
        databaseId === OWN_DATABASE_VALUE ? newId() : databaseId,
      );
    }
  }

  onServiceAutoSize(autoSize: boolean): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.updateServiceGroup(id, { autoSize });
    }
  }

  onServiceWidth(event: Event): void {
    const id = this.store.selectedService()?.id;
    const width = this.serviceDimension(event, 320, 2400);
    if (id && width !== null) {
      this.store.updateServiceGroup(id, { width, autoSize: false });
    }
  }

  onServiceHeight(event: Event): void {
    const id = this.store.selectedService()?.id;
    const height = this.serviceDimension(event, 140, 1800);
    if (id && height !== null) {
      this.store.updateServiceGroup(id, { height, autoSize: false });
    }
  }

  private serviceDimension(event: Event, min: number, max: number): number | null {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return null;
    }
    const value = Number(input.value);
    if (!input.value || !Number.isFinite(value) || value < min || value > max) {
      input.setCustomValidity(`Enter a value between ${min} and ${max}.`);
      input.reportValidity();
      return null;
    }
    input.setCustomValidity('');
    return Math.round(value);
  }

  deleteService(): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.deleteServiceGroup(id);
    }
  }

  /* ── Annotation ── */

  onAnnotationText(event: Event): void {
    const id = this.store.selectedAnnotation()?.id;
    const text = this.value(event);
    if (id && text) {
      this.store.updateAnnotation(id, text);
    }
  }

  deleteAnnotation(): void {
    const id = this.store.selectedAnnotation()?.id;
    if (id) {
      this.store.deleteAnnotation(id);
    }
  }

  /* ── Column ── */

  onColumnName(event: Event): void {
    const selected = this.selectionIds();
    const name = this.value(event);
    if (selected && name) {
      this.store.updateColumn(selected.tableId, selected.columnId, { name });
    }
  }

  onColumnDataType(event: Event): void {
    const dataType = this.value(event);
    if (dataType) {
      this.setDataType(dataType);
    }
  }

  onDataTypeSelected(dataType: string): void {
    if (dataType) {
      this.setDataType(dataType);
    }
  }

  private setDataType(dataType: string): void {
    const selected = this.selectionIds();
    if (selected) {
      this.store.updateColumn(selected.tableId, selected.columnId, { dataType });
    }
  }

  onColumnDefault(event: Event): void {
    const selected = this.selectionIds();
    if (selected) {
      this.store.updateColumn(selected.tableId, selected.columnId, {
        defaultValue: this.value(event),
      });
    }
  }

  onColumnComment(event: Event): void {
    const selected = this.selectionIds();
    if (selected) {
      this.store.updateColumn(selected.tableId, selected.columnId, {
        comment: this.value(event),
      });
    }
  }

  onColumnFlag(
    flag: 'primaryKey' | 'nullable' | 'unique' | 'identity',
    checked: boolean,
  ): void {
    const selected = this.selectionIds();
    if (selected) {
      this.store.updateColumn(selected.tableId, selected.columnId, { [flag]: checked });
    }
  }

  deleteColumn(): void {
    const selected = this.selectionIds();
    if (selected) {
      this.store.deleteColumn(selected.tableId, selected.columnId);
    }
  }

  columnPropertyLabel(property: ColumnProperty): string {
    return this.columnPropertyOptions.find((option) => option.value === property)?.label ?? property;
  }

  selectedColumnProperties(): ColumnProperty[] {
    const column = this.store.selectedColumn();
    if (!column) {
      return [];
    }
    const meta = this.columnMeta();
    const properties: ColumnProperty[] = [];
    if (column.primaryKey) {
      properties.push('primaryKey');
    }
    if (meta?.foreignKey) {
      properties.push('foreignKey');
    }
    if (column.unique && !column.primaryKey) {
      properties.push('unique');
    }
    properties.push(column.nullable ? 'nullable' : 'notNull');
    if (column.identity) {
      properties.push('identity');
    }
    const defaultMarker = meta?.metadata['propertyDefault'];
    const commentMarker = meta?.metadata['propertyComment'];
    if (
      column.defaultValue !== null ||
      defaultMarker === PROPERTY_MARKER ||
      defaultMarker === 'true'
    ) {
      properties.push('default');
    }
    if (
      column.comment !== null ||
      commentMarker === PROPERTY_MARKER ||
      commentMarker === 'true'
    ) {
      properties.push('comment');
    }
    return properties;
  }

  hasColumnProperty(property: ColumnProperty): boolean {
    return this.selectedColumnProperties().includes(property);
  }

  removeColumnProperty(property: ColumnProperty): void {
    this.onColumnProperties(this.selectedColumnProperties().filter((item) => item !== property));
  }

  onColumnProperties(properties: ColumnProperty[]): void {
    const selected = this.selectionIds();
    if (!selected) {
      return;
    }
    const previous = this.selectedColumnProperties();
    const next = [...new Set(properties)];
    const added = next.filter((property) => !previous.includes(property));
    const removed = previous.filter((property) => !next.includes(property));
    const patch: ColumnPropertyPatch = {};
    const metadata: Record<string, string | null> = {};

    if (added.includes('nullable') || removed.includes('notNull')) {
      patch.nullable = true;
    }
    if (added.includes('notNull') || removed.includes('nullable')) {
      patch.nullable = false;
    }
    if (added.includes('primaryKey')) {
      patch.primaryKey = true;
    }
    if (removed.includes('primaryKey')) {
      patch.primaryKey = false;
    }
    if (added.includes('unique')) {
      patch.unique = true;
    }
    if (removed.includes('unique')) {
      patch.unique = false;
    }
    if (added.includes('identity')) {
      patch.identity = true;
    }
    if (removed.includes('identity')) {
      patch.identity = false;
    }
    if (added.includes('foreignKey')) {
      patch.columnMeta = { ...(patch.columnMeta ?? {}), foreignKey: true };
    }
    if (removed.includes('foreignKey')) {
      patch.columnMeta = { ...(patch.columnMeta ?? {}), foreignKey: false };
      metadata['referencesTable'] = null;
      metadata['referencesColumn'] = null;
    }
    if (added.includes('default')) {
      metadata['propertyDefault'] = PROPERTY_MARKER;
    }
    if (removed.includes('default')) {
      patch.defaultValue = null;
      metadata['propertyDefault'] = null;
    }
    if (added.includes('comment')) {
      metadata['propertyComment'] = PROPERTY_MARKER;
    }
    if (removed.includes('comment')) {
      patch.comment = null;
      metadata['propertyComment'] = null;
    }
    if (Object.keys(metadata).length > 0) {
      patch.columnMeta = { ...(patch.columnMeta ?? {}), metadata };
    }
    if (Object.keys(patch).length > 0) {
      this.store.updateColumnProperties(selected.tableId, selected.columnId, patch);
    }
  }

  columnMeta(): ColumnVisualMeta | null {
    const selected = this.selectionIds();
    return selected
      ? this.store.document()?.canvas.columnMeta?.[selected.columnId] ?? null
      : null;
  }

  columnMetadataText(): string {
    return JSON.stringify(this.columnMeta()?.metadata ?? {});
  }

  onColumnMetadata(event: Event): void {
    const selected = this.selectionIds();
    const metadata = this.parseMetadata(event);
    if (selected && metadata) {
      this.store.updateColumnProperties(selected.tableId, selected.columnId, {
        columnMeta: { metadata },
      });
    }
  }

  foreignKeyTableId(): string | null {
    return this.columnMeta()?.metadata['referencesTable'] ?? null;
  }

  foreignKeyColumnId(): string | null {
    return this.columnMeta()?.metadata['referencesColumn'] ?? null;
  }

  referencedColumns(): ColumnDto[] {
    const tableId = this.foreignKeyTableId();
    return this.store.document()?.tables.find((table) => table.id === tableId)?.columns ?? [];
  }

  onForeignKeyTable(tableId: string): void {
    const selected = this.selectionIds();
    if (!selected) {
      return;
    }
    const currentColumn = this.foreignKeyColumnId();
    const stillValid = tableId
      ? this.store.document()?.tables
          .find((table) => table.id === tableId)
          ?.columns.some((column) => column.id === currentColumn)
      : false;
    this.store.updateColumnProperties(selected.tableId, selected.columnId, {
      columnMeta: {
        metadata: {
          referencesTable: tableId || null,
          referencesColumn: stillValid ? currentColumn : null,
        },
      },
    });
  }

  onForeignKeyColumn(columnId: string): void {
    const selected = this.selectionIds();
    if (selected) {
      this.store.updateColumnProperties(selected.tableId, selected.columnId, {
        columnMeta: { metadata: { referencesColumn: columnId || null } },
      });
    }
  }

  /* ── Relationship ── */

  relationshipMeta() {
    const id = this.relationshipId();
    return id ? this.store.document()?.canvas.relationshipMeta?.[id] ?? null : null;
  }

  relationshipTableName(tableId: string): string {
    return this.tableName(tableId);
  }

  serviceName(serviceId: string | null): string {
    if (!serviceId) {
      return 'application';
    }
    return (
      this.store.document()?.canvas.services?.find((service) => service.id === serviceId)?.name ??
      serviceId
    );
  }

  relationshipRouteStyle(): RelationshipRouteStyle {
    return normalizeRouteStyle(this.relationshipMeta()?.routeStyle);
  }

  relationshipRouteStyleHint(): string {
    const current = this.relationshipRouteStyle();
    return (
      this.routeStyles.find((option) => option.value === current)?.hint ??
      'Choose how this relationship is routed on the canvas.'
    );
  }

  onRouteStyle(style: RelationshipRouteStyle): void {
    const id = this.relationshipId();
    if (id && style !== this.relationshipRouteStyle()) {
      this.store.updateRelationshipRouteStyle(id, style);
    }
  }

  onKind(kind: RelationshipKind): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { kind });
    }
  }

  onCardinality(cardinality: Cardinality): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { cardinality });
    }
  }

  onJoinType(joinType: JoinType): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { joinType });
    }
  }

  onReferential(field: 'onDelete' | 'onUpdate', action: ReferentialAction): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { [field]: action });
    }
  }

  onConstraintName(event: Event): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { constraintName: this.value(event) });
    }
  }

  onRelationshipName(event: Event): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { name: this.value(event) });
    }
  }

  onSourceAlias(event: Event): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { sourceAlias: this.value(event) });
    }
  }

  onTargetAlias(event: Event): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { targetAlias: this.value(event) });
    }
  }

  onDeferrable(checked: boolean): void {
    const id = this.relationshipId();
    if (id) {
      this.store.updateRelationship(id, { deferrable: checked });
    }
  }

  deleteRelationship(): void {
    const id = this.relationshipId();
    if (id) {
      this.store.deleteRelationship(id);
    }
  }

  /* ── Helpers ── */

  private parseMetadata(event: Event): Record<string, string> | null {
    const raw = (event.target as HTMLInputElement | null)?.value?.trim();
    if (!raw) {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
        );
      }
    } catch {
      return null;
    }
    return null;
  }

  private selectionIds(): { tableId: string; columnId: string } | null {
    const selection = this.store.selection();
    return selection?.kind === 'column'
      ? { tableId: selection.tableId, columnId: selection.id }
      : null;
  }

  private relationshipId(): string | null {
    const selection = this.store.selection();
    return selection?.kind === 'relationship' ? selection.id : null;
  }
}
