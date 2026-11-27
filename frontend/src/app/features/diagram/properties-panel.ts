import { Component, inject } from '@angular/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type {
  Cardinality,
  JoinType,
  ReferentialAction,
  RelationshipKind,
} from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';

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
  ],
  template: `
    @if (store.selectedColumn(); as column) {
      <h4>Column</h4>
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
      <div class="checks">
        <mat-checkbox [checked]="column.primaryKey" (change)="onColumnFlag('primaryKey', $event.checked)">
          Primary key
        </mat-checkbox>
        <mat-checkbox [checked]="column.nullable" (change)="onColumnFlag('nullable', $event.checked)">
          Nullable
        </mat-checkbox>
        <mat-checkbox [checked]="column.unique" (change)="onColumnFlag('unique', $event.checked)">
          Unique
        </mat-checkbox>
        <mat-checkbox [checked]="column.identity" (change)="onColumnFlag('identity', $event.checked)">
          Identity
        </mat-checkbox>
      </div>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Default value</mat-label>
        <input matInput [value]="column.defaultValue ?? ''" (change)="onColumnDefault($event)" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Comment</mat-label>
        <input matInput [value]="column.comment ?? ''" (change)="onColumnComment($event)" />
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
      <button mat-stroked-button (click)="addColumn()">
        <mat-icon>add</mat-icon> Add column
      </button>
      <button mat-stroked-button color="warn" (click)="deleteTable()">
        <mat-icon>delete</mat-icon> Delete table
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
