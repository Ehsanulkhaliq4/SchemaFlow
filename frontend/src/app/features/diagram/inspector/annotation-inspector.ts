import { Component, inject, signal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { CollapsibleSection } from '../../../shared/ui/collapsible-section';
import { IconComponent } from '../../../shared/ui/icon';
import { InspectorFacade } from './inspector.facade';

@Component({
  selector: 'app-annotation-inspector',
  imports: [CollapsibleSection, IconComponent, MatFormFieldModule, MatInputModule],
  templateUrl: './annotation-inspector.html',
  styleUrl: './annotation-inspector.scss',
})
export class AnnotationInspector {
  readonly facade = inject(InspectorFacade);
  readonly confirmingDelete = signal(false);

  confirmDelete(): void {
    this.confirmingDelete.set(true);
  }

  cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  deleteAnnotation(): void {
    this.confirmingDelete.set(false);
    this.facade.deleteAnnotation();
  }
}
