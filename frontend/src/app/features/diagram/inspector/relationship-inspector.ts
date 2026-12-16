import { LowerCasePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { RelationshipDto } from '../../../core/api/api.models';
import { CollapsibleSection } from '../../../shared/ui/collapsible-section';
import { IconComponent } from '../../../shared/ui/icon';
import { InspectorFacade } from './inspector.facade';

@Component({
  selector: 'app-relationship-inspector',
  imports: [
    CollapsibleSection,
    IconComponent,
    LowerCasePipe,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  templateUrl: './relationship-inspector.html',
  styleUrl: './relationship-inspector.scss',
})
export class RelationshipInspector {
  readonly facade = inject(InspectorFacade);
  readonly confirmingDelete = signal(false);

  title(relationship: RelationshipDto): string {
    return (
      relationship.name ??
      `${this.facade.tableName(relationship.sourceTableId)} → ${this.facade.tableName(relationship.targetTableId)}`
    );
  }

  confirmDelete(): void {
    this.confirmingDelete.set(true);
  }

  cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  deleteRelationship(): void {
    this.confirmingDelete.set(false);
    this.facade.deleteRelationship();
  }
}
