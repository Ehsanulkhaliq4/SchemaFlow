import type { DiagramDocumentDto } from '../../core/api/api.models';

/**
 * Captures everything that changes a TableNode's inputs without changing X6
 * cell structure. Keeping this pure makes the refresh decision testable.
 */
export function nodeDataSignature(document: DiagramDocumentDto): string {
  const tableMeta = document.canvas.tableMeta ?? {};
  return JSON.stringify({
    tables: document.tables.map((table) => ({
      id: table.id,
      description: table.description,
      height: table.height,
      fillColor: table.fillColor,
      columns: table.columns.map((column) => ({
        id: column.id,
        dataType: column.dataType,
        typeArgs: column.typeArgs,
        ordinal: column.ordinal,
        primaryKey: column.primaryKey,
        nullable: column.nullable,
        unique: column.unique,
        identity: column.identity,
        defaultValue: column.defaultValue,
        comment: column.comment,
      })),
    })),
    tableMeta,
    columnMeta: document.canvas.columnMeta ?? {},
  });
}
