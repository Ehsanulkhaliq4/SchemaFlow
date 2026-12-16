import { Component, inject } from '@angular/core';
import { DiagramStore } from '../../state/diagram.store';
import { AnnotationInspector } from './inspector/annotation-inspector';
import { ColumnInspector } from './inspector/column-inspector';
import { InspectorEmpty } from './inspector/inspector-empty';
import { InspectorFacade } from './inspector/inspector.facade';
import { RelationshipInspector } from './inspector/relationship-inspector';
import { ServiceInspector } from './inspector/service-inspector';
import { TableInspector } from './inspector/table-inspector';

/**
 * Contextual inspector shell. Each selection kind gets its own focused editor;
 * shared editing logic lives in InspectorFacade and mutates DiagramStore only.
 */
@Component({
  selector: 'app-properties-panel',
  imports: [
    AnnotationInspector,
    ColumnInspector,
    InspectorEmpty,
    RelationshipInspector,
    ServiceInspector,
    TableInspector,
  ],
  providers: [InspectorFacade],
  template: `
    @if (store.selectedColumn()) {
      <app-column-inspector />
    } @else if (store.selectedRelationship()) {
      <app-relationship-inspector />
    } @else if (store.selectedTable()) {
      <app-table-inspector />
    } @else if (store.selectedService()) {
      <app-service-inspector />
    } @else if (store.selectedAnnotation()) {
      <app-annotation-inspector />
    } @else {
      <app-inspector-empty />
    }
  `,
  styles: `
    :host {
      display: block;
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      background: var(--sf-surface);
    }
  `,
})
export class PropertiesPanel {
  readonly store = inject(DiagramStore);
}
