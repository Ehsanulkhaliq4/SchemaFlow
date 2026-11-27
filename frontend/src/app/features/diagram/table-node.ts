import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { ColumnDto, TableDto } from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';

/** Angular-rendered X6 node: a table with one row and two magnets per column. */
@Component({
  selector: 'app-table-node',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table" [class.selected]="selected()" [style.width.px]="table().width">
      <div class="table-header" (click)="selectTable()">
        <span class="table-icon">▦</span>
        <span class="table-name">{{ table().name }}</span>
        <span class="column-count">{{ table().columns.length }}</span>
      </div>
      @for (column of table().columns; track column.id) {
        <div class="column-row" (click)="selectColumn(column)">
          <span class="key" [class.pk]="column.primaryKey" [class.fk]="isForeignKey(column)">
            {{ columnBadge(column) }}
          </span>
          <span class="column-name">{{ column.name }}</span>
          <span class="data-type">{{ column.dataType }}</span>
        </div>
      }
      @if (table().columns.length === 0) {
        <div class="empty">No columns</div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
      font-family: Roboto, 'Helvetica Neue', sans-serif;
      user-select: none;
    }

    .table {
      width: 100%;
      min-height: 34px;
      border: 1px solid #c7d1e2;
      border-radius: 6px;
      background: #ffffff;
      box-shadow: 0 2px 8px rgba(28, 36, 52, 0.12);
      overflow: hidden;
      font-size: 12px;
    }

    .table.selected {
      border-color: #3f51b5;
      box-shadow: 0 0 0 2px rgba(63, 81, 181, 0.25), 0 4px 12px rgba(28, 36, 52, 0.16);
    }

    .table-header {
      height: 34px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      background: #3f51b5;
      color: #ffffff;
      font-weight: 600;
      cursor: move;
    }

    .table-icon {
      font-size: 14px;
      opacity: 0.8;
    }

    .table-name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .column-count {
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.2);
      padding: 1px 6px;
      font-size: 10px;
    }

    .column-row {
      height: 26px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 10px;
      border-top: 1px solid #edf1f7;
      cursor: pointer;
    }

    .column-row:hover {
      background: #f2f5ff;
    }

    .key {
      display: inline-block;
      width: 20px;
      font-size: 9px;
      font-weight: 700;
      color: #94a0b4;
    }

    .key.pk {
      color: #b8860b;
    }

    .key.fk {
      color: #2563eb;
    }

    .column-name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #1c2434;
    }

    .data-type {
      color: #66738a;
      font-size: 11px;
    }

    .empty {
      height: 26px;
      display: flex;
      align-items: center;
      padding: 0 10px;
      color: #94a0b4;
      font-style: italic;
    }
  `,
})
export class TableNode {
  readonly table = input.required<TableDto>();
  readonly selected = input(false);

  private readonly store = inject(DiagramStore);

  selectTable(): void {
    this.store.select({ kind: 'table', id: this.table().id });
  }

  selectColumn(column: ColumnDto): void {
    this.store.select({ kind: 'column', id: column.id, tableId: this.table().id });
  }

  columnBadge(column: ColumnDto): string {
    if (column.primaryKey) {
      return 'PK';
    }
    return this.isForeignKey(column) ? 'FK' : '';
  }

  isForeignKey(column: ColumnDto): boolean {
    const document = this.store.document();
    if (!document) {
      return false;
    }
    return document.relationships.some(
      (relationship) =>
        relationship.kind === 'DATABASE' &&
        (relationship.sourceColumnId === column.id || relationship.targetColumnId === column.id),
    );
  }
}
