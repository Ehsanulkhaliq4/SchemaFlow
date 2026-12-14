import { emptyDocument } from '../diagram/diagram.commands';
import {
  parseDsl,
  regenerateDslFromDocument,
  serializeDslWithSourceMap,
} from './dsl-parser';

describe('DSL source maps', () => {
  it('maps generated table and column lines back to their diagram ids', () => {
    const document = emptyDocument('diagram-1', 'project-1', 'Test diagram');
    document.tables = [
      {
        id: 'table-1',
        name: 'users',
        description: null,
        x: 0,
        y: 0,
        width: 320,
        height: null,
        fillColor: null,
        columns: [
          {
            id: 'column-1',
            name: 'username',
            dataType: 'VARCHAR(255)',
            typeArgs: { length: 255 },
            ordinal: 0,
            primaryKey: false,
            nullable: false,
            unique: true,
            identity: false,
            defaultValue: null,
            comment: null,
          },
        ],
      },
    ];

    const serialized = serializeDslWithSourceMap(document);
    expect(serialized.sourceMap.tables['table-1']).toEqual({ line: 2, column: 1 });
    expect(serialized.sourceMap.columns['column-1']).toEqual({ line: 3, column: 3 });

    const parsedMap = parseDsl(serialized.text, { base: document }).sourceMap;
    expect(parsedMap.columns['column-1']).toEqual({ line: 3, column: 3 });

    const regenerated = regenerateDslFromDocument(document);
    expect(regenerated.canvas.sourceMap?.columns['column-1']).toEqual({ line: 3, column: 3 });
  });
});
