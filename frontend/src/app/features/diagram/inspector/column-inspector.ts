import { Component, inject, signal } from '@angular/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CollapsibleSection } from '../../../shared/ui/collapsible-section';
import { IconComponent } from '../../../shared/ui/icon';
import { InspectorFacade } from './inspector.facade';

@Component({
  selector: 'app-column-inspector',
  imports: [
    CollapsibleSection,
    IconComponent,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  templateUrl: './column-inspector.html',
  styleUrl: './column-inspector.scss',
})
export class ColumnInspector {
  readonly facade = inject(InspectorFacade);
  readonly confirmingDelete = signal(false);

  confirmDelete(): void {
    this.confirmingDelete.set(true);
  }

  cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  deleteColumn(): void {
    this.confirmingDelete.set(false);
    this.facade.deleteColumn();
  }
}
