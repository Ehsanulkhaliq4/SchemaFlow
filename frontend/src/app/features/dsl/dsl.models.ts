export type {
  ColumnVisualMeta,
  DslDiagnostic,
  DslPosition,
  DslSourceMap,
  RelationshipVisualMeta,
  ServiceMeta,
  TableVisualMeta,
} from '../../core/api/api.models';

import type {
  ColumnVisualMeta,
  DiagramDocumentDto,
  DslDiagnostic,
  DslSourceMap,
  RelationshipVisualMeta,
  ServiceMeta,
  TableVisualMeta,
} from '../../core/api/api.models';

export interface DslParseResult {
  document: DiagramDocumentDto;
  services: ServiceMeta[];
  sourceMap: DslSourceMap;
  diagnostics: DslDiagnostic[];
  tableMeta: Record<string, TableVisualMeta>;
  columnMeta: Record<string, ColumnVisualMeta>;
  relationshipMeta: Record<string, RelationshipVisualMeta>;
}

export interface DslToolDefaults {
  serviceColor: string;
  serviceIcon: string;
}
