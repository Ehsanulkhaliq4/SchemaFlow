import { TestBed } from '@angular/core/testing';
import { DiagramStore } from '../../state/diagram.store';
import { PropertiesPanel } from './properties-panel';

type Selection = ReturnType<InstanceType<typeof DiagramStore>['selection']>;

function createCalls() {
  return {
    updateTableMeta: vi.fn(),
    assignTableToService: vi.fn(),
    duplicateTable: vi.fn(),
    updateServiceGroup: vi.fn(),
    deleteServiceGroup: vi.fn(),
    updateAnnotation: vi.fn(),
    deleteAnnotation: vi.fn(),
  };
}

type Calls = ReturnType<typeof createCalls>;

function event(value: string): Event {
  return { target: { value } } as unknown as Event;
}

function configure(selection: Selection, document: unknown): Calls {
  const calls = createCalls();
  const selectedTable = selection?.kind === 'table' ? { id: selection.id } : null;
  const selectedService = selection?.kind === 'service' ? { id: selection.id } : null;
  const selectedAnnotation = selection?.kind === 'annotation' ? { id: selection.id } : null;
  const selectedRelationship = selection?.kind === 'relationship' ? { id: selection.id } : null;

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PropertiesPanel],
    providers: [
      PropertiesPanel,
      {
        provide: DiagramStore,
        useValue: {
          selection: () => selection,
          selectedColumn: () => null,
          selectedTable: () => selectedTable,
          selectedService: () => selectedService,
          selectedAnnotation: () => selectedAnnotation,
          selectedRelationship: () => selectedRelationship,
          serviceGroups: () => [],
          document: () => document,
          ...calls,
        },
      },
    ],
  });
  return calls;
}

describe('PropertiesPanel contextual editing', () => {
  it('edits table service, appearance and duplication', () => {
    const calls = configure(
      { kind: 'table', id: 'table-1' },
      {
        tables: [],
        relationships: [],
        canvas: {
          viewport: { x: 0, y: 0, zoom: 1 },
          selection: [],
          tableMeta: {
            'table-1': {
              serviceId: 'service-1',
              icon: 'people',
              color: '#60a5fa',
              collapsed: false,
              metadata: {},
              comment: null,
            },
          },
        },
      },
    );
    const panel = TestBed.inject(PropertiesPanel);

    expect(panel.tableMeta()?.icon).toBe('people');
    panel.onTableService('service-2');
    panel.onTableIcon(event('table'));
    panel.onTableColor(event('#ff0000'));
    panel.onTableColorValue('#8b5cf6');
    const invalidColorInput = document.createElement('input');
    invalidColorInput.value = 'blue';
    panel.onTableColor({ target: invalidColorInput } as unknown as Event);
    panel.onTableCollapsed(true);
    panel.duplicateTable();

    expect(calls.assignTableToService).toHaveBeenCalledWith('table-1', 'service-2');
    expect(calls.updateTableMeta).toHaveBeenCalledWith('table-1', { icon: 'table' });
    expect(calls.updateTableMeta).toHaveBeenCalledWith('table-1', { color: '#ff0000' });
    expect(calls.updateTableMeta).toHaveBeenCalledWith('table-1', { color: '#8b5cf6' });
    expect(invalidColorInput.validationMessage).toContain('6-digit hex color');
    expect(calls.updateTableMeta).not.toHaveBeenCalledWith('table-1', { color: 'blue' });
    expect(calls.updateTableMeta).toHaveBeenCalledWith('table-1', { collapsed: true });
    expect(calls.duplicateTable).toHaveBeenCalledWith('table-1');
  });

  it('edits service group appearance, collapse and deletion', () => {
    const calls = configure(
      { kind: 'service', id: 'service-1' },
      {
        tables: [],
        relationships: [],
        canvas: {
          viewport: { x: 0, y: 0, zoom: 1 },
          selection: [],
          services: [
            {
              id: 'service-1',
              name: 'USER-SERVICE DB',
              color: '#60a5fa',
              icon: 'person',
              x: 0,
              y: 0,
              width: 800,
              height: 500,
              collapsed: false,
              metadata: {},
              tableIds: ['table-1'],
            },
          ],
        },
      },
    );
    const panel = TestBed.inject(PropertiesPanel);

    panel.onServiceName(event('ACCOUNT DB'));
    panel.onServiceIcon(event('account_circle'));
    panel.onServiceColor(event('#ff0000'));
    panel.onServiceColorValue('#14b8a6');
    panel.onServiceCollapsed(true);
    panel.deleteService();

    expect(calls.updateServiceGroup).toHaveBeenCalledWith('service-1', { name: 'ACCOUNT DB' });
    expect(calls.updateServiceGroup).toHaveBeenCalledWith('service-1', { icon: 'account_circle' });
    expect(calls.updateServiceGroup).toHaveBeenCalledWith('service-1', { color: '#ff0000' });
    expect(calls.updateServiceGroup).toHaveBeenCalledWith('service-1', { color: '#14b8a6' });
    expect(calls.updateServiceGroup).toHaveBeenCalledWith('service-1', { collapsed: true });
    expect(calls.deleteServiceGroup).toHaveBeenCalledWith('service-1');
  });

  it('edits and deletes annotations', () => {
    const calls = configure(
      { kind: 'annotation', id: 'annotation-1' },
      {
        tables: [],
        relationships: [],
        canvas: {
          viewport: { x: 0, y: 0, zoom: 1 },
          selection: [],
          annotations: [{ id: 'annotation-1', text: 'Note', x: 10, y: 20 }],
        },
      },
    );
    const panel = TestBed.inject(PropertiesPanel);

    panel.onAnnotationText(event('Updated note'));
    panel.deleteAnnotation();

    expect(calls.updateAnnotation).toHaveBeenCalledWith('annotation-1', 'Updated note');
    expect(calls.deleteAnnotation).toHaveBeenCalledWith('annotation-1');
  });

  it('shows relationship endpoints, services, join condition and warnings', () => {
    configure(
      { kind: 'relationship', id: 'relationship-1' },
      {
        tables: [
          {
            id: 'table-1',
            name: 'users',
            description: null,
            x: 0,
            y: 0,
            width: 260,
            height: null,
            fillColor: null,
            columns: [],
          },
        ],
        relationships: [],
        canvas: {
          viewport: { x: 0, y: 0, zoom: 1 },
          selection: [],
          services: [
            {
              id: 'service-1',
              name: 'USER-SERVICE DB',
              color: '#60a5fa',
              icon: 'person',
              x: 0,
              y: 0,
              width: 800,
              height: 500,
              collapsed: false,
              metadata: {},
              tableIds: ['table-1'],
            },
          ],
          relationshipMeta: {
            'relationship-1': {
              kind: 'APPLICATION',
              joinCondition: 'users.id = posts.user_id',
              sourceServiceId: 'service-1',
              targetServiceId: null,
              warning: 'Type mismatch preserved',
            },
          },
        },
      },
    );
    const panel = TestBed.inject(PropertiesPanel);

    expect(panel.relationshipTableName('table-1')).toBe('users');
    expect(panel.relationshipTableName('missing')).toBe('missing');
    expect(panel.serviceName('service-1')).toBe('USER-SERVICE DB');
    expect(panel.serviceName(null)).toBe('application');
    expect(panel.relationshipMeta()?.joinCondition).toBe('users.id = posts.user_id');
    expect(panel.relationshipMeta()?.warning).toBe('Type mismatch preserved');
  });
});
