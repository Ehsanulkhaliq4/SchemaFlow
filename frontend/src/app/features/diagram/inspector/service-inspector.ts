import { Component, inject, signal } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { TableDto } from '../../../core/api/api.models';
import { CollapsibleSection } from '../../../shared/ui/collapsible-section';
import { IconComponent } from '../../../shared/ui/icon';
import { InspectorFacade } from './inspector.facade';

@Component({
  selector: 'app-service-inspector',
  imports: [
    CollapsibleSection,
    IconComponent,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  templateUrl: './service-inspector.html',
  styleUrl: './service-inspector.scss',
})
export class ServiceInspector {
  readonly facade = inject(InspectorFacade);
  readonly confirmingDelete = signal(false);

  serviceTables(): TableDto[] {
    const service = this.facade.store.selectedService();
    const tables = this.facade.store.document()?.tables ?? [];
    return service ? tables.filter((table) => service.tableIds.includes(table.id)) : [];
  }

  databaseSummary(): string {
    const selection = this.facade.serviceDatabaseSelection();
    if (selection === this.facade.ownDatabaseValue) {
      return 'Own database';
    }
    const group = this.facade
      .shareableDatabaseGroups()
      .find((item) => item.id === selection);
    return group ? `Shared · ${group.serviceNames.length} services` : 'Own database';
  }

  confirmDelete(): void {
    this.confirmingDelete.set(true);
  }

  cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  deleteService(): void {
    this.confirmingDelete.set(false);
    this.facade.deleteService();
  }

  selectTable(tableId: string): void {
    this.facade.selectTable(tableId);
  }
}
