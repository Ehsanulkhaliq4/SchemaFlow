import type { ColumnDto, DiagramDocumentDto, TableDto } from '../../core/api/api.models';
import { emptyDocument } from './diagram.commands';
import { nodeDataSignature } from './node-data';

function column(overrides: Partial<ColumnDto> = {}): ColumnDto {
  return {
    id: 'c1',
    name: 'id',
    dataType: 'BIGINT',
    typeArgs: {},
    ordinal: 0,
    primaryKey: true,
    nullable: false,
    unique: false,
    identity: false,
    defaultValue: null,
    comment: null,
    ...overrides,
  };
}

function documentWith(table: TableDto): DiagramDocumentDto {
  const base = emptyDocument('doc-1', 'project-1', 'Demo');
  return { ...base, tables: [table] };
}

const table: TableDto = {
  id: 't1',
  name: 'users',
  description: null,
  x: 0,
  y: 0,
  width: 260,
  height: null,
  fillColor: null,
  columns: [column()],
};

describe('DiagramCanvas node input signature', () => {
  it('changes for non-structural column edits that TableNode renders', () => {
    const base = documentWith(table);
    const changed = documentWith({
      ...table,
      columns: [column({ comment: 'stable id', typeArgs: { precision: 19 } })],
    });

    expect(nodeDataSignature(changed)).not.toBe(nodeDataSignature(base));
  });

  it('changes for column order and visual metadata', () => {
    const base = documentWith(table);
    const reordered = documentWith({
      ...table,
      columns: [column({ id: 'c2', name: 'email', ordinal: 0 }), column({ ordinal: 1 })],
    });
    const recolored: DiagramDocumentDto = {
      ...base,
      canvas: { ...base.canvas, columnMeta: { c1: { foreignKey: true, metadata: {}, comment: null } } },
    };

    expect(nodeDataSignature(reordered)).not.toBe(nodeDataSignature(base));
    expect(nodeDataSignature(recolored)).not.toBe(nodeDataSignature(base));
  });

  it('ignores viewport changes that do not affect table content', () => {
    const base = documentWith(table);
    const zoomed: DiagramDocumentDto = {
      ...base,
      canvas: {
        ...base.canvas,
        viewport: { ...base.canvas.viewport, zoom: 2 },
      },
    };

    expect(nodeDataSignature(zoomed)).toBe(nodeDataSignature(base));
  });
});
