import { Component, computed, inject } from '@angular/core';
import { DiagramStore } from '../../../state/diagram.store';
import { IconComponent } from '../../../shared/ui/icon';

@Component({
  selector: 'app-inspector-empty',
  imports: [IconComponent],
  templateUrl: './inspector-empty.html',
  styleUrl: './inspector-empty.scss',
})
export class InspectorEmpty {
  readonly store = inject(DiagramStore);

  readonly columnCount = computed(
    () =>
      this.store
        .document()
        ?.tables.reduce((total, table) => total + table.columns.length, 0) ?? 0,
  );
  readonly tableCount = computed(() => this.store.document()?.tables.length ?? 0);
  readonly relationshipCount = computed(() => this.store.document()?.relationships.length ?? 0);
  readonly errorCount = computed(
    () =>
      this.store
        .document()
        ?.canvas.diagnostics?.filter((item) => item.severity === 'error').length ?? 0,
  );
  readonly warningCount = computed(
    () =>
      this.store
        .document()
        ?.canvas.diagnostics?.filter((item) => item.severity === 'warning').length ?? 0,
  );
  readonly quickTables = computed(() => (this.store.document()?.tables ?? []).slice(0, 6));
  readonly remainingTables = computed(() => Math.max(0, this.tableCount() - 6));

  selectTable(tableId: string): void {
    this.store.select({ kind: 'table', id: tableId });
  }
}
