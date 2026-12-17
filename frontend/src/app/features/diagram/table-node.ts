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
      [class.preview-source]="previewRole() === 'source'"
      [class.preview-target]="previewRole() === 'target'"
      [class.preview-both]="previewRole() === 'both'"
      [style.width.px]="table().width"
      [style.--table-color]="meta()?.color || table().fillColor || '#60a5fa'"
      [style.--preview-color]="previewColor() || null"
    >
      <div class="table-header" (click)="selectTable($event)">
        <mat-icon class="table-icon" aria-hidden="true">{{ meta()?.icon || 'table_chart' }}</mat-icon>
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
              [class.preview-highlight]="isPreviewColumn(column)"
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
      border: 1px solid color-mix(in srgb, var(--table-color) 45%, #b9c5d8);
      border-radius: 8px;
      background: #ffffff;
      color: var(--app-ink);
      box-shadow: 0 4px 12px rgb(30 45 75 / 12%);
      transition: border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease;
      font-family: 'Inter', 'Segoe UI', sans-serif;
    }
    .table:hover { border-color: var(--table-color); box-shadow: 0 8px 18px rgb(30 45 75 / 18%); }
    .table.selected { border-color: var(--app-primary); box-shadow: 0 0 0 2px rgb(64 88 181 / 20%), 0 8px 18px rgb(30 45 75 / 18%); }
    .table.matched { border-color: #f59e0b; }
    .table.related { border-color: var(--app-primary); box-shadow: 0 0 0 1px rgb(64 88 181 / 22%); }
    .table.preview-source,
    .table.preview-target,
    .table.preview-both {
      border-color: var(--preview-color, var(--sf-blue-hover));
      box-shadow:
        0 0 0 2px color-mix(in srgb, var(--preview-color, #2563eb) 22%, transparent),
        0 8px 20px rgb(30 45 75 / 16%);
    }
    .table-header {
      height: 34px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 8px;
      background: linear-gradient(90deg, color-mix(in srgb, var(--table-color) 88%, #3f51b5), var(--table-color));
      border-bottom: 1px solid color-mix(in srgb, var(--table-color) 60%, #3f51b5);
      cursor: pointer;
    }
    .table-icon {
      display: grid;
      place-items: center;
      flex: 0 0 20px;
      width: 20px;
      height: 20px;
      border-radius: 5px;
      background: rgb(255 255 255 / 22%);
      color: #ffffff;
      font-size: 15px;
    }
    .table-title { display: flex; align-items: baseline; gap: 6px; min-width: 0; flex: 1; }
    .table-title b { font-size: 12px; color: #ffffff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .table-title small { color: rgb(255 255 255 / 82%); font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; }
    .column-count { font-size: 10px; color: #ffffff; border: 1px solid rgb(255 255 255 / 35%); border-radius: 8px; padding: 1px 5px; background: rgb(255 255 255 / 14%); }
    .icon-action { width: 22px; height: 22px; padding: 0; border: 0; background: transparent; color: rgb(255 255 255 / 88%); cursor: pointer; display: grid; place-items: center; }
    .icon-action mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .columns { padding: 2px 0; background: #ffffff; }
    .column-row {
      height: 26px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 8px;
      font-size: 11px;
      cursor: pointer;
      border-left: 2px solid transparent;
      border-top: 1px solid #edf1f7;
    }
    .column-row:hover { background: var(--app-surface-soft); }
    .column-row.highlighted { background: var(--app-primary-soft); border-left-color: var(--app-primary); }
    .column-row.preview-highlight {
      background: color-mix(in srgb, var(--preview-color, #2563eb) 11%, #ffffff);
      border-left-color: var(--preview-color, #2563eb);
    }
    .column-row.preview-highlight .column-name {
      color: color-mix(in srgb, var(--preview-color, #2563eb) 72%, #0f172a);
      font-weight: 650;
    }
    .column-row.foreign .column-name { color: #1e6f5c; }
    .key {
      min-width: 18px;
      font-size: 9px;
      font-weight: 800;
      color: #94a0b4;
      text-align: center;
    }
    .key.pk { color: #b8860b; }
    .key.fk { color: #2563eb; }
    .key.unique:not(.pk) { color: #7c4dff; }
    .column-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--app-ink); }
    .column-type { color: var(--app-muted); font-size: 10px; max-width: 82px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .default-mark, .required-mark { font-size: 10px; color: #8794aa; }
    .required-mark { color: #d14343; }
  `,
})
export class TableNode {
  readonly table = input.required<TableDto>();
  readonly selected = input(false);
  readonly meta = input<TableVisualMeta | null>(null);
  readonly columnMeta = input<Record<string, ColumnVisualMeta>>({});
  readonly highlightedColumns = input<string[]>([]);
  readonly previewRole = input<'source' | 'target' | 'both' | null>(null);
  readonly previewColumns = input<string[]>([]);
  readonly previewColor = input<string | null>(null);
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

  isPreviewColumn(column: ColumnDto): boolean {
    return this.previewColumns().includes(column.id);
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
