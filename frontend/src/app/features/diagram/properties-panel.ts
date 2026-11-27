import { Component, inject } from '@angular/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import type {
  Cardinality,
  ColumnDto,
  ColumnVisualMeta,
  JoinType,
  ReferentialAction,
  RelationshipDto,
  RelationshipKind,
} from '../../core/api/api.models';
import type { ColumnPropertyPatch } from './diagram.commands';
import { DiagramStore } from '../../state/diagram.store';

type ColumnProperty =
  | 'primaryKey'
  | 'foreignKey'
  | 'unique'
  | 'nullable'
  | 'notNull'
  | 'identity'
  | 'default'
  | 'comment';

interface ColumnPropertyOption {
  value: ColumnProperty;
  label: string;
}

/**
 * Schemaless marker for a property whose value field is intentionally empty.
 * `true` would be dropped by the DSL metadata serializer, so use a literal.
 */
const PROPERTY_MARKER = 'yes';

/** Right-hand inspector for the current table, column or relationship selection. */
@Component({
  selector: 'app-properties-panel',
  imports: [
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  template: `
    @if (store.selectedColumn(); as column) {
      <h4>Column</h4>
      <div class="section-label">Identity</div>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Name</mat-label>
        <input matInput [value]="column.name" (change)="onColumnName($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Data type</mat-label>
        <input matInput [value]="column.dataType" [matAutocomplete]="dataTypeAutocomplete"
               (change)="onColumnDataType($event)" />
        <mat-autocomplete #dataTypeAutocomplete="matAutocomplete"
                          (optionSelected)="onDataTypeSelected($event.option.value)">
          @for (type of dataTypes; track type) {
            <mat-option [value]="type">{{ type }}</mat-option>
          }
        </mat-autocomplete>
        <mat-hint>Pick a common type or enter a custom one</mat-hint>
      </mat-form-field>

      <div class="section-label">Column properties</div>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Properties</mat-label>
        <mat-select multiple [value]="selectedColumnProperties()"
                    (selectionChange)="onColumnProperties($event.value)">
          @for (property of columnPropertyOptions; track property.value) {
            <mat-option [value]="property.value">{{ property.label }}</mat-option>
          }
        </mat-select>
        <mat-hint>Select multiple properties; remove them from the list below.</mat-hint>
      </mat-form-field>
      <div class="property-chips">
        @for (property of selectedColumnProperties(); track property) {
          <button type="button" class="property-chip" [title]="'Remove ' + columnPropertyLabel(property)"
                  (click)="removeColumnProperty(property)">
            {{ columnPropertyLabel(property) }} <mat-icon>close</mat-icon>
          </button>
        } @empty {
          <span class="muted">No properties assigned</span>
        }
      </div>

      @if (hasColumnProperty('foreignKey')) {
        <div class="property-fields">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Referenced table</mat-label>
            <mat-select [value]="foreignKeyTableId() ?? ''" (selectionChange)="onForeignKeyTable($event.value)">
              <mat-option value="">Not set</mat-option>
              @for (table of store.document()?.tables ?? []; track table.id) {
                <mat-option [value]="table.id">{{ table.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Referenced column</mat-label>
            <mat-select [value]="foreignKeyColumnId() ?? ''" (selectionChange)="onForeignKeyColumn($event.value)">
              <mat-option value="">Not set</mat-option>
              @for (refColumn of referencedColumns(); track refColumn.id) {
                <mat-option [value]="refColumn.id">{{ refColumn.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
      }
      @if (hasColumnProperty('default')) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Default expression</mat-label>
          <input matInput [value]="column.defaultValue ?? ''" (change)="onColumnDefault($event)" />
        </mat-form-field>
      }
      @if (hasColumnProperty('comment')) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Comment / description</mat-label>
          <input matInput [value]="column.comment ?? ''" (change)="onColumnComment($event)" />
        </mat-form-field>
      }
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Metadata (JSON object)</mat-label>
        <input matInput [value]="columnMetadataText()" (change)="onColumnMetadata($event)" />
      </mat-form-field>
      <button mat-stroked-button color="warn" (click)="deleteColumn()">
        <mat-icon>delete</mat-icon> Delete column
      </button>
    } @else if (store.selectedRelationship(); as relationship) {
      <h4>Relationship</h4>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Kind</mat-label>
        <mat-select [value]="relationship.kind" (selectionChange)="onKind($event.value)">
          @for (kind of kinds; track kind) {
            <mat-option [value]="kind">{{ kind === 'DATABASE' ? 'Database (FK)' : 'Application join' }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <div class="relationship-info">
        <div><b>Source</b> {{ relationshipTableName(relationship.sourceTableId) }}</div>
        <div><b>Target</b> {{ relationshipTableName(relationship.targetTableId) }}</div>
        <div><b>Services</b> {{ serviceName(relationshipMeta()?.sourceServiceId ?? null) }} → {{ serviceName(relationshipMeta()?.targetServiceId ?? null) }}</div>
        @if (relationshipMeta()?.joinCondition) {
          <div><b>Join</b> {{ relationshipMeta()?.joinCondition }}</div>
        }
        @if (relationshipMeta()?.warning) {
          <div class="warning">⚠ {{ relationshipMeta()?.warning }}</div>
        }
      </div>
      @if (relationship.kind === 'APPLICATION') {
        <div class="invariant">Dotted line — no FK constraint is generated for this relationship.</div>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Join type</mat-label>
          <mat-select [value]="relationship.joinType ?? 'INNER'" (selectionChange)="onJoinType($event.value)">
            @for (join of joinTypes; track join) {
              <mat-option [value]="join">{{ join }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      } @else {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Constraint name</mat-label>
          <input matInput [value]="relationship.constraintName ?? ''" (change)="onConstraintName($event)" />
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>On delete</mat-label>
          <mat-select [value]="relationship.onDelete ?? 'NO_ACTION'" (selectionChange)="onReferential('onDelete', $event.value)">
            @for (action of actions; track action) {
              <mat-option [value]="action">{{ action }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>On update</mat-label>
          <mat-select [value]="relationship.onUpdate ?? 'NO_ACTION'" (selectionChange)="onReferential('onUpdate', $event.value)">
            @for (action of actions; track action) {
              <mat-option [value]="action">{{ action }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-checkbox
          [checked]="relationship.deferrable"
          (change)="onDeferrable($event.checked)">
          Deferrable
        </mat-checkbox>
      }
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Cardinality</mat-label>
        <mat-select [value]="relationship.cardinality" (selectionChange)="onCardinality($event.value)">
          @for (value of cardinalities; track value) {
            <mat-option [value]="value">{{ value.replaceAll('_', ' ') }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Name</mat-label>
        <input matInput [value]="relationship.name ?? ''" (change)="onRelationshipName($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Source alias</mat-label>
        <input matInput [value]="relationship.sourceAlias ?? ''" (change)="onSourceAlias($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Target alias</mat-label>
        <input matInput [value]="relationship.targetAlias ?? ''" (change)="onTargetAlias($event)" />
      </mat-form-field>
      <button mat-stroked-button color="warn" (click)="deleteRelationship()">
        <mat-icon>delete</mat-icon> Delete relationship
      </button>
    } @else if (store.selectedTable(); as table) {
      <h4>Table</h4>
      <div class="section-label">Table information</div>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Name</mat-label>
        <input matInput [value]="table.name" (change)="onTableName($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Description</mat-label>
        <input matInput [value]="table.description ?? ''" (change)="onTableDescription($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Width</mat-label>
        <input matInput type="number" [value]="table.width" (change)="onTableWidth($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Service / database</mat-label>
        <mat-select [value]="tableMeta()?.serviceId ?? ''" (selectionChange)="onTableService($event.value)">
          <mat-option value="">No service</mat-option>
          @for (service of store.serviceGroups(); track service.id) {
            <mat-option [value]="service.id">{{ service.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <div class="appearance-row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Icon</mat-label>
          <input matInput [value]="tableMeta()?.icon ?? ''" (change)="onTableIcon($event)" />
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Color</mat-label>
          <input matInput type="color" [value]="tableMeta()?.color ?? '#60a5fa'" (change)="onTableColor($event)" />
        </mat-form-field>
      </div>
      <mat-checkbox [checked]="tableMeta()?.collapsed ?? false"
                    (change)="onTableCollapsed($event.checked)">
        Collapse columns
      </mat-checkbox>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Metadata (JSON object)</mat-label>
        <input matInput [value]="tableMetadataText()" (change)="onTableMetadata($event)" />
      </mat-form-field>

      <div class="section-heading">
        <span class="section-label">Columns</span>
        <span class="muted">{{ table.columns.length }}</span>
      </div>
      <div class="column-list">
        @for (column of table.columns; track column.id) {
          <div class="column-row" [class.selected]="isSelectedColumn(column.id)">
            <button type="button" class="column-main" (click)="editColumn(column.id)"
                    [matTooltip]="'Edit ' + column.name">
              <span class="column-badge">{{ columnBadge(table.id, column.id) }}</span>
              <span class="column-name">{{ column.name }}</span>
              <span class="column-type">{{ column.dataType }}</span>
            </button>
            <div class="row-actions">
              <button mat-icon-button [disabled]="$first" (click)="moveColumn(column.id, -1)"
                      matTooltip="Move up"><mat-icon>arrow_upward</mat-icon></button>
              <button mat-icon-button [disabled]="$last" (click)="moveColumn(column.id, 1)"
                      matTooltip="Move down"><mat-icon>arrow_downward</mat-icon></button>
              <button mat-icon-button color="warn" (click)="deleteColumnById(column.id)"
                      matTooltip="Delete column"><mat-icon>delete</mat-icon></button>
            </div>
          </div>
        } @empty {
          <div class="muted empty-list">No columns yet.</div>
        }
      </div>
      <div class="action-row">
        <button mat-stroked-button color="primary" (click)="addColumn()">
          <mat-icon>add</mat-icon> Add column
        </button>
        <button mat-stroked-button (click)="duplicateTable()">
          <mat-icon>content_copy</mat-icon> Duplicate
        </button>
      </div>

      <div class="section-heading">
        <span class="section-label">Relationships</span>
        <span class="muted">{{ tableRelationships().length }}</span>
      </div>
      <div class="relationship-list">
        @for (relationship of tableRelationships(); track relationship.id) {
          <button type="button" class="relationship-row" (click)="editRelationship(relationship.id)">
            <span class="rel-kind" [class.app]="relationship.kind === 'APPLICATION'">
              {{ relationship.kind === 'DATABASE' ? 'FK' : 'APP' }}
            </span>
            <span class="rel-text">{{ relationshipSummary(relationship.id) }}</span>
            <span class="rel-cardinality">{{ relationship.cardinality.replaceAll('_', ' ') }}</span>
          </button>
        } @empty {
          <div class="muted empty-list">No relationships reference this table.</div>
        }
      </div>

      <button mat-stroked-button color="warn" (click)="deleteTable()">
        <mat-icon>delete</mat-icon> Delete table
      </button>
    } @else if (store.selectedService(); as service) {
      <h4>Service group</h4>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Name</mat-label>
        <input matInput [value]="service.name" (change)="onServiceName($event)" />
      </mat-form-field>
      <div class="appearance-row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Icon</mat-label>
          <input matInput [value]="service.icon ?? ''" (change)="onServiceIcon($event)" />
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Color</mat-label>
          <input matInput type="color" [value]="service.color" (change)="onServiceColor($event)" />
        </mat-form-field>
      </div>
      <mat-checkbox [checked]="service.collapsed" (change)="onServiceCollapsed($event.checked)">
        Collapse group
      </mat-checkbox>
      <div class="meta-note">{{ service.tableIds.length }} tables in this boundary.</div>
      <button mat-stroked-button color="warn" (click)="deleteService()"
              matTooltip="Also deletes tables and relationships inside this group">
        <mat-icon>delete</mat-icon> Delete service group
      </button>
    } @else if (store.selectedAnnotation(); as annotation) {
      <h4>Annotation</h4>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Text</mat-label>
        <input matInput [value]="annotation.text" (change)="onAnnotationText($event)" />
      </mat-form-field>
      <button mat-stroked-button color="warn" (click)="deleteAnnotation()">
        <mat-icon>delete</mat-icon> Delete annotation
      </button>
    } @else {
      <div class="placeholder">
        <mat-icon>tune</mat-icon>
        <p>Select a table, column or relationship to edit its properties.</p>
        <p class="legend-note">
          <span class="line-solid"></span> Solid = database FK<br />
          <span class="line-dashed"></span> Dotted = application join (no FK)
        </p>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      padding: 12px;
      overflow-y: auto;
      font-size: 12px;
    }

    h4 {
      margin: 0 0 10px;
      color: #3f51b5;
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    mat-form-field {
      width: 100%;
      margin-bottom: 6px;
      font-size: 12px;
    }

    button {
      margin: 4px 4px 4px 0;
      font-size: 12px;
    }

    .checks {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 4px 0 10px;
    }

    .invariant {
      padding: 8px;
      margin-bottom: 8px;
      border-radius: 4px;
      background: #fff7e6;
      color: #8a5a00;
      font-size: 11px;
    }

    .relationship-info {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px;
      margin-bottom: 10px;
      border: 1px solid #dfe5f0;
      border-radius: 6px;
      background: #f8faff;
      color: #40506b;
      font-size: 11px;
      line-height: 1.4;

      b {
        display: inline-block;
        min-width: 52px;
        color: #66738a;
        font-size: 10px;
        text-transform: uppercase;
      }

      .warning {
        color: #b26a00;
      }
    }

    .appearance-row {
      display: flex;
      gap: 8px;

      mat-form-field {
        min-width: 0;
        flex: 1 1 auto;
      }
    }

    .action-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .meta-note {
      margin: 8px 0;
      color: #66738a;
      font-size: 11px;
    }

    .placeholder {
      color: #66738a;
      text-align: center;
      padding: 24px 8px;
    }

    .placeholder mat-icon {
      font-size: 36px;
      width: 36px;
      height: 36px;
      color: #b0bacb;
    }

    .legend-note {
      margin-top: 24px;
      line-height: 2;
    }

    .line-solid,
    .line-dashed {
      display: inline-block;
      width: 24px;
      margin-right: 8px;
      vertical-align: middle;
      border-top: 2px solid #3f51b5;
    }

    .line-dashed {
      border-top: 2px dashed #f59e0b;
    }

    .section-label {
      color: #66738a;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }

    .section-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 14px 0 5px;
    }

    .muted {
      color: #8a95a8;
      font-size: 11px;
    }

    .empty-list {
      padding: 8px;
    }

    .property-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin: 3px 0 10px;
    }

    .property-chip {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px 6px;
      border: 1px solid #c7d2fe;
      border-radius: 12px;
      background: #eef2ff;
      color: #3730a3;
      font-size: 10px;
      cursor: pointer;
    }

    .property-chip mat-icon {
      width: 12px;
      height: 12px;
      font-size: 12px;
    }

    .property-fields {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px 8px;
      margin-bottom: 8px;
      border: 1px solid #dfe5f0;
      border-radius: 6px;
      background: #f8faff;
    }

    .column-list,
    .relationship-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .column-row {
      display: flex;
      align-items: center;
      border: 1px solid #e1e7f0;
      border-radius: 5px;
      background: #fff;
    }

    .column-row.selected {
      border-color: #3f51b5;
      background: #f0f3ff;
    }

    .column-main {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 1 1 auto;
      min-width: 0;
      padding: 5px 6px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .column-badge {
      min-width: 20px;
      color: #3f51b5;
      font-size: 9px;
      font-weight: 700;
    }

    .column-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .column-type {
      margin-left: auto;
      color: #66738a;
      font-size: 10px;
      white-space: nowrap;
    }

    .row-actions {
      display: flex;
      flex: 0 0 auto;
    }

    .row-actions button {
      width: 26px;
      height: 26px;
      padding: 0;
      margin: 0;
    }

    .row-actions mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }

    .relationship-row {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      padding: 5px 6px;
      border: 1px solid #e1e7f0;
      border-radius: 5px;
      background: #fff;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .relationship-row:hover {
      background: #f8faff;
    }

    .rel-kind {
      padding: 1px 4px;
      border-radius: 3px;
      background: #e8f0fe;
      color: #3f51b5;
      font-size: 9px;
      font-weight: 700;
    }

    .rel-kind.app {
      background: #fff3e0;
      color: #b26a00;
    }

    .rel-text {
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .rel-cardinality {
      color: #8a95a8;
      font-size: 9px;
      white-space: nowrap;
    }
  `,
})
export class PropertiesPanel {
  readonly store = inject(DiagramStore);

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

  onTableColor(event: Event): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.updateTableMeta(id, { color: this.value(event) ?? '#60a5fa' });
    }
  }

  onTableCollapsed(collapsed: boolean): void {
    const id = this.store.selectedTable()?.id;
    if (id) {
      this.store.updateTableMeta(id, { collapsed });
    }
  }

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

  onServiceColor(event: Event): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.updateServiceGroup(id, { color: this.value(event) ?? '#60a5fa' });
    }
  }

  onServiceCollapsed(collapsed: boolean): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.updateServiceGroup(id, { collapsed });
    }
  }

  deleteService(): void {
    const id = this.store.selectedService()?.id;
    if (id) {
      this.store.deleteServiceGroup(id);
    }
  }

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

  relationshipMeta() {
    const id = this.relationshipId();
    return id ? this.store.document()?.canvas.relationshipMeta?.[id] ?? null : null;
  }

  relationshipTableName(tableId: string): string {
    return this.store.document()?.tables.find((table) => table.id === tableId)?.name ?? tableId;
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

  onTableMetadata(event: Event): void {
    const id = this.store.selectedTable()?.id;
    const metadata = this.parseMetadata(event);
    if (id && metadata) {
      this.store.updateTableMeta(id, { metadata });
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
      `${this.relationshipTableName(tableId)}.${this.columnName(tableId, columnId)}`;
    const operator = relationship.kind === 'DATABASE' ? '<' : '-';
    return `${endpoint(relationship.sourceTableId, relationship.sourceColumnId)} ${operator} ${endpoint(relationship.targetTableId, relationship.targetColumnId)}`;
  }

  columnName(tableId: string, columnId: string): string {
    return (
      this.store.document()?.tables
        .find((table) => table.id === tableId)
        ?.columns.find((column) => column.id === columnId)?.name ?? columnId
    );
  }

  editRelationship(relationshipId: string): void {
    this.store.select({ kind: 'relationship', id: relationshipId });
  }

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
}
