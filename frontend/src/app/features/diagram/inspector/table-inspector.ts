import { Component, inject, signal } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CollapsibleSection } from '../../../shared/ui/collapsible-section';
import { IconComponent } from '../../../shared/ui/icon';
import { InspectorFacade } from './inspector.facade';

@Component({
  selector: 'app-table-inspector',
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
  templateUrl: './table-inspector.html',
  styleUrl: './table-inspector.scss',
})
export class TableInspector {
  readonly facade = inject(InspectorFacade);
  readonly confirmingDelete = signal(false);

  serviceName(): string | null {
    const serviceId = this.facade.tableMeta()?.serviceId;
    if (!serviceId) {
      return null;
    }
    return this.facade.store.serviceGroups().find((service) => service.id === serviceId)?.name ?? null;
  }

  confirmDelete(): void {
    this.confirmingDelete.set(true);
  }

  cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  deleteTable(): void {
    this.confirmingDelete.set(false);
    this.facade.deleteTable();
  }
}
