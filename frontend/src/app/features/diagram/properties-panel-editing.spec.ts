import { TestBed } from '@angular/core/testing';
import type { ColumnDto, DiagramDocumentDto, RelationshipDto } from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';
import { PropertiesPanel } from './properties-panel';

type Selection = ReturnType<InstanceType<typeof DiagramStore>['selection']>;

function column(overrides: Partial<ColumnDto> = {}): ColumnDto {
  return {
    id: 'c1',
    name: 'email',
    dataType: 'VARCHAR(255)',
    typeArgs: { length: 255 },
    ordinal: 0,
    primaryKey: false,
    nullable: true,
    unique: false,
    identity: false,
    defaultValue: null,
    comment: null,
    ...overrides,
  };
}

function documentWith(columns: ColumnDto[], relationships: RelationshipDto[] = []): DiagramDocumentDto {
  const target = {
    id: 'table-2',
    name: 'orders',
    description: null,
    x: 400,
    y: 0,
    width: 260,
    height: null,
    fillColor: null,
    columns: [{ ...column(), id: 'ref-id', name: 'id' }],
  };
  return {
    id: 'doc-1',
    projectId: 'project-1',
    name: 'Demo',
    description: null,
    databaseType: 'POSTGRESQL',
    revision: 1,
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
        columns,
      },
      target,
    ],
    relationships,
    canvas: {
      viewport: { x: 0, y: 0, zoom: 1 },
      selection: [],
      tableMeta: {
        'table-1': {
          serviceId: null,
          icon: null,
          color: null,
          collapsed: false,
          metadata: {},
          comment: null,
        },
      },
      columnMeta: {},
    },
  };
}

function configure(document: DiagramDocumentDto, selection: Selection) {
  const calls = {
    updateColumnProperties: vi.fn(),
    updateColumn: vi.fn(),
    addColumn: vi.fn(),
    reorderColumn: vi.fn(),
    deleteColumn: vi.fn(),
    select: vi.fn(),
    updateTable: vi.fn(),
    updateTableMeta: vi.fn(),
    assignTableToService: vi.fn(),
    duplicateTable: vi.fn(),
    deleteTable: vi.fn(),
  };
  const selectedColumn =
    selection?.kind === 'column'
      ? document.tables
          .flatMap((table) => table.columns)
          .find((item) => item.id === selection.id) ?? null
      : null;
  const selectedTable =
    selection?.kind === 'table'
      ? document.tables.find((table) => table.id === selection.id) ?? null
      : null;
  const selectedRelationship =
    selection?.kind === 'relationship'
      ? document.relationships.find((item) => item.id === selection.id) ?? null
      : null;

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PropertiesPanel],
    providers: [
      PropertiesPanel,
      {
        provide: DiagramStore,
        useValue: {
          document: () => document,
          selection: () => selection,
          selectedColumn: () => selectedColumn,
          selectedTable: () => selectedTable,
          selectedService: () => null,
          selectedAnnotation: () => null,
          selectedRelationship: () => selectedRelationship,
          serviceGroups: () => [],
          ...calls,
        },
      },
    ],
  });
  return { panel: TestBed.inject(PropertiesPanel), calls };
}

describe('PropertiesPanel column editing', () => {
  it('maps every supported property into one dropdown selection', () => {
    const document = documentWith([column()]);
    document.canvas.columnMeta = {
      c1: { foreignKey: false, metadata: {}, comment: null },
    };
    const { panel, calls } = configure(document, {
      kind: 'column',
      id: 'c1',
      tableId: 'table-1',
    });

    expect(panel.selectedColumnProperties()).toEqual(['nullable']);
    panel.onColumnProperties([
      'primaryKey',
      'foreignKey',
      'unique',
      'notNull',
      'identity',
      'default',
      'comment',
    ]);

    expect(calls.updateColumnProperties).toHaveBeenCalledWith('table-1', 'c1', {
      primaryKey: true,
      unique: true,
      nullable: false,
      identity: true,
      columnMeta: {
        foreignKey: true,
        metadata: { propertyDefault: 'yes', propertyComment: 'yes' },
      },
    });
  });

  it('removes a selected property chip together with its value', () => {
    const document = documentWith([
      column({ nullable: false, unique: true, defaultValue: 'now()', comment: 'login' }),
    ]);
    document.canvas.columnMeta = {
      c1: { foreignKey: true, metadata: {}, comment: null },
    };
    const { panel, calls } = configure(document, {
      kind: 'column',
      id: 'c1',
      tableId: 'table-1',
    });

    expect(panel.selectedColumnProperties()).toEqual([
      'foreignKey',
      'unique',
      'notNull',
      'default',
      'comment',
    ]);
    panel.removeColumnProperty('default');

    expect(calls.updateColumnProperties).toHaveBeenCalledWith('table-1', 'c1', {
      defaultValue: null,
      columnMeta: { metadata: { propertyDefault: null } },
    });
  });

  it('edits, orders and deletes columns from the table list', () => {
    const document = documentWith([
      column({ id: 'c1', name: 'id', primaryKey: true, nullable: false, unique: true, identity: true }),
      column({ id: 'c2', name: 'email', ordinal: 1 }),
    ]);
    const { panel, calls } = configure(document, { kind: 'table', id: 'table-1' });

    expect(panel.tableColumns()).toHaveLength(2);
    expect(panel.columnBadge('table-1', 'c1')).toBe('PK');
    panel.editColumn('c2');
    panel.moveColumn('c2', -1);
    panel.deleteColumnById('c2');
    panel.addColumn();

    expect(calls.select).toHaveBeenCalledWith({ kind: 'column', id: 'c2', tableId: 'table-1' });
    expect(calls.reorderColumn).toHaveBeenCalledWith('table-1', 'c2', -1);
    expect(calls.deleteColumn).toHaveBeenCalledWith('table-1', 'c2');
    expect(calls.addColumn).toHaveBeenCalledWith('table-1');
  });

  it('stores foreign key reference fields in schemaless column metadata', () => {
    const document = documentWith([column()]);
    document.canvas.columnMeta = {
      c1: {
        foreignKey: true,
        metadata: { referencesTable: 'table-2' },
        comment: null,
      },
    };
    const { panel, calls } = configure(document, {
      kind: 'column',
      id: 'c1',
      tableId: 'table-1',
    });

    expect(panel.referencedColumns().map((item) => item.id)).toEqual(['ref-id']);
    panel.onForeignKeyTable('table-2');
    panel.onForeignKeyColumn('ref-id');

    expect(calls.updateColumnProperties).toHaveBeenNthCalledWith(1, 'table-1', 'c1', {
      columnMeta: {
        metadata: { referencesTable: 'table-2', referencesColumn: null },
      },
    });
    expect(calls.updateColumnProperties).toHaveBeenNthCalledWith(2, 'table-1', 'c1', {
      columnMeta: { metadata: { referencesColumn: 'ref-id' } },
    });
  });

  it('lists and opens relationships that reference the selected table', () => {
    const relationship: RelationshipDto = {
      id: 'r1',
      kind: 'DATABASE',
      name: null,
      cardinality: 'MANY_TO_ONE',
      sourceTableId: 'table-1',
      sourceColumnId: 'c1',
      targetTableId: 'table-2',
      targetColumnId: 'ref-id',
      sourceAlias: null,
      targetAlias: null,
      joinType: null,
      constraintName: null,
      onDelete: null,
      onUpdate: null,
      deferrable: false,
      description: null,
    };
    const { panel, calls } = configure(
      documentWith([column()], [relationship]),
      { kind: 'table', id: 'table-1' },
    );

    expect(panel.tableRelationships()).toEqual([relationship]);
    expect(panel.relationshipSummary('r1')).toBe('users.email < orders.id');
    panel.editRelationship('r1');
    expect(calls.select).toHaveBeenCalledWith({ kind: 'relationship', id: 'r1' });
  });
});
