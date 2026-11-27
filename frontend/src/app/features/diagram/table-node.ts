import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type {
  ColumnDto,
  ColumnVisualMeta,
  TableDto,
  TableVisualMeta,
} from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';

/** Angular-rendered X6 node: a compact database table card with column ports. */
@Component({
  selector: 'app-table-node',
  imports: [MatIconModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="table"
      [class.selected]="selected()"
      [class.matched]="matched()"
      [class.related]="related()"
      [class.collapsed]="meta()?.collapsed"
      [style.width.px]="table().width"
      [style.--table-color]="meta()?.color || table().fillColor || '#60a5fa'"
    >
      <div class="table-header" (click)="selectTable($event)">
        <span class="table-icon">{{ meta()?.icon || '▦' }}</span>
        <span class="table-title">
          <b>{{ table().name }}</b>
          @if (serviceName()) {
            <small>{{ serviceName() }}</small>
          }
        </span>
        <span class="column-count" [matTooltip]="table().columns.length + ' columns'">{{ table().columns.length }}</span>
        <button class="icon-action" (click)="toggleCollapse($event)" matTooltip="Collapse or expand columns">
          <mat-icon>{{ meta()?.collapsed ? 'unfold_more' : 'unfold_less' }}</mat-icon>
        </button>
      </div>
      @if (!meta()?.collapsed) {
        <div class="columns">
          @for (column of table().columns; track column.id) {
            <div
              class="column-row"
              [class.highlighted]="isHighlighted(column)"
              [class.foreign]="isForeignKey(column)"
              (click)="selectColumn(column, $event)"
              (contextmenu)="columnContext($event, column)"
            >
              <span class="key" [class.pk]="column.primaryKey" [class.fk]="isForeignKey(column)" [class.unique]="column.unique">
                {{ columnBadge(column) }}
              </span>
              <span class="column-name">{{ column.name }}</span>
              <span class="column-type">{{ column.dataType }}</span>
              @if (column.defaultValue) {
                <span class="default-mark" [matTooltip]="'Default: ' + column.defaultValue">=</span>
              }
              @if (!column.nullable && !column.primaryKey) {
                <span class="required-mark" matTooltip="Not null">*</span>
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .table {
      width: 100%;
      overflow: hidden;
      border: 1px solid color-mix(in srgb, var(--table-color) 45%, #30363d);
      border-radius: 10px;
      background: #161b22;
      color: #c9d1d9;
      box-shadow: 0 10px 24px rgb(0 0 0 / 35%);
      transition: border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease;
      font-family: 'Inter', 'Segoe UI', sans-serif;
    }
    .table:hover { border-color: var(--table-color); box-shadow: 0 14px 30px rgb(0 0 0 / 45%); }
    .table.selected { border-color: #58a6ff; box-shadow: 0 0 0 2px rgb(88 166 255 / 35%), 0 14px 30px rgb(0 0 0 / 45%); }
    .table.matched { border-color: #f0b429; }
    .table.related { border-color: #58a6ff; box-shadow: 0 0 0 1px rgb(88 166 255 / 35%); }
    .table-header {
      height: 34px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 8px;
      background: linear-gradient(90deg, color-mix(in srgb, var(--table-color) 26%, #1c2128), #1c2128);
      border-bottom: 1px solid #30363d;
      cursor: pointer;
    }
    .table-icon {
      display: grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      border-radius: 5px;
      background: var(--table-color);
      color: #0d1117;
      font-size: 12px;
      font-weight: 800;
    }
    .table-title { display: flex; align-items: baseline; gap: 6px; min-width: 0; flex: 1; }
    .table-title b { font-size: 12px; color: #f0f6fc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .table-title small { color: #8b949e; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; }
    .column-count { font-size: 10px; color: #8b949e; border: 1px solid #30363d; border-radius: 8px; padding: 1px 5px; }
    .icon-action { width: 22px; height: 22px; padding: 0; border: 0; background: transparent; color: #8b949e; cursor: pointer; display: grid; place-items: center; }
    .icon-action mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .columns { padding: 2px 0; }
    .column-row {
      height: 26px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 8px;
      font-size: 11px;
      cursor: pointer;
      border-left: 2px solid transparent;
    }
    .column-row:hover { background: rgb(88 166 255 / 9%); }
    .column-row.highlighted { background: rgb(88 166 255 / 17%); border-left-color: #58a6ff; }
    .column-row.foreign .column-name { color: #7ee787; }
    .key {
      min-width: 18px;
      font-size: 9px;
      font-weight: 800;
      color: #6e7681;
      text-align: center;
    }
    .key.pk { color: #f0b429; }
    .key.fk { color: #7ee787; }
    .key.unique:not(.pk) { color: #d2a8ff; }
    .column-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #e6edf3; }
    .column-type { color: #8b949e; font-size: 10px; max-width: 82px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .default-mark, .required-mark { font-size: 10px; color: #8b949e; }
    .required-mark { color: #ff7b72; }
  `,
})
export class TableNode {
  readonly table = input.required<TableDto>();
  readonly selected = input(false);
  readonly meta = input<TableVisualMeta | null>(null);
  readonly columnMeta = input<Record<string, ColumnVisualMeta>>({});
  readonly highlightedColumns = input<string[]>([]);
  readonly matched = input(false);
  readonly related = input(false);
  readonly serviceName = input<string | null>(null);

  private readonly store = inject(DiagramStore);

  selectTable(event: MouseEvent): void {
    event.stopPropagation();
    if (event.shiftKey) {
      this.store.toggleSelection({ kind: 'table', id: this.table().id });
    } else {
      this.store.focus({ kind: 'table', id: this.table().id });
    }
  }

  selectColumn(column: ColumnDto, event: MouseEvent): void {
    event.stopPropagation();
    const selection = { kind: 'column' as const, id: column.id, tableId: this.table().id };
    if (event.shiftKey) {
      this.store.toggleSelection(selection);
    } else {
      this.store.focus(selection);
    }
  }

  toggleCollapse(event: Event): void {
    event.stopPropagation();
    this.store.updateTableMeta(this.table().id, { collapsed: !this.meta()?.collapsed });
  }

  columnContext(event: MouseEvent, column: ColumnDto): void {
    event.preventDefault();
    event.stopPropagation();
    document.dispatchEvent(
      new CustomEvent('erd-column-context', {
        detail: { tableId: this.table().id, columnId: column.id, event },
      }),
    );
  }

  isHighlighted(column: ColumnDto): boolean {
    return this.highlightedColumns().includes(column.id);
  }

  isForeignKey(column: ColumnDto): boolean {
    return (
      this.columnMeta()[column.id]?.foreignKey === true ||
      this.store.document()?.relationships.some(
        (relationship) =>
          relationship.kind === 'DATABASE' &&
          (relationship.sourceColumnId === column.id || relationship.targetColumnId === column.id),
      ) === true
    );
  }

  columnBadge(column: ColumnDto): string {
    if (column.primaryKey) {
      return 'PK';
    }
    if (this.isForeignKey(column)) {
      return 'FK';
    }
    if (column.unique) {
      return 'U';
    }
    return '·';
  }
}
