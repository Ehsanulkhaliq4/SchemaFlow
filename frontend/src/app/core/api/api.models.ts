export interface ApiErrorDetail {
  code: string;
  message: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: ApiErrorDetail | null;
  timestamp: string;
}

export interface HealthDto {
  status: string;
  database: string;
  application: string;
  version: string;
  checkedAt: string;
}

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresInSeconds: number;
  user: UserDto;
}

export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RefreshRequest {
  refreshToken: string;
}

export type RelationshipVisibility =
  | 'DATABASE_ONLY'
  | 'APPLICATION_ONLY'
  | 'ALL';

// Phase 2 — projects and diagram documents

export type DatabaseType = 'POSTGRESQL' | 'MYSQL';
export type RelationshipKind = 'DATABASE' | 'APPLICATION';
export type DatabaseTopology = 'SHARED' | 'DATABASE_PER_SERVICE';
export type RelationshipRouteStyle = 'smart' | 'orthogonal' | 'straight';
export type Cardinality =
  | 'ONE_TO_ONE'
  | 'ONE_TO_MANY'
  | 'MANY_TO_ONE'
  | 'MANY_TO_MANY';
export type JoinType = 'INNER' | 'LEFT' | 'RIGHT' | 'FULL_OUTER';
export type ReferentialAction =
  | 'NO_ACTION'
  | 'RESTRICT'
  | 'CASCADE'
  | 'SET_NULL'
  | 'SET_DEFAULT';

export interface ProjectDto {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectRequest {
  name: string;
  description: string | null;
}

export interface UpdateProjectRequest {
  name: string;
  description: string | null;
}

export interface DiagramSummaryDto {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  databaseType: DatabaseType;
  revision: number;
  updatedAt: string;
}

export interface CreateDiagramRequest {
  name: string;
  description: string | null;
  databaseType: DatabaseType;
}

export interface ViewportDto {
  x: number;
  y: number;
  zoom: number;
}

export interface DslPosition {
  line: number;
  column: number;
}

export interface CanvasAnnotation {
  id: string;
  text: string;
  x: number;
  y: number;
}

export interface DslDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  line: number;
  column: number;
}

export interface DslSourceMap {
  services: Record<string, DslPosition>;
  tables: Record<string, DslPosition>;
  columns: Record<string, DslPosition>;
  relationships: Record<string, DslPosition>;
}

export interface ServiceMeta {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed: boolean;
  autoSize?: boolean;
  databaseId?: string;
  metadata: Record<string, string>;
  tableIds: string[];
}

export interface TableVisualMeta {
  serviceId: string | null;
  icon: string | null;
  color: string | null;
  collapsed: boolean;
  metadata: Record<string, string>;
  comment: string | null;
}

export interface ColumnVisualMeta {
  foreignKey: boolean;
  metadata: Record<string, string>;
  comment: string | null;
}

export interface RelationshipVisualMeta {
  joinCondition: string;
  sourceServiceId: string | null;
  targetServiceId: string | null;
  warning: string | null;
  metadata: Record<string, string>;
  routeVertices?: Array<{ x: number; y: number }>;
  routeStyle?: RelationshipRouteStyle;
}

/** Extra keys are round-tripped through the schemaless backend canvas_state JSONB column. */
export interface CanvasStateDto {
  viewport: ViewportDto;
  selection: string[];
  dslText?: string;
  dslSignature?: string;
  services?: ServiceMeta[];
  databaseTopology?: DatabaseTopology;
  annotations?: CanvasAnnotation[];
  sourceMap?: DslSourceMap;
  diagnostics?: DslDiagnostic[];
  tableMeta?: Record<string, TableVisualMeta>;
  columnMeta?: Record<string, ColumnVisualMeta>;
  relationshipMeta?: Record<string, RelationshipVisualMeta>;
  [key: string]: unknown;
}

export interface ColumnDto {
  id: string;
  name: string;
  dataType: string;
  typeArgs: Record<string, unknown>;
  ordinal: number;
  primaryKey: boolean;
  nullable: boolean;
  unique: boolean;
  identity: boolean;
  defaultValue: string | null;
  comment: string | null;
}

export interface TableDto {
  id: string;
  name: string;
  /** Canvas-only membership hint; service groups remain authoritative in canvas.services. */
  serviceId?: string | null;
  description: string | null;
  x: number;
  y: number;
  width: number;
  height: number | null;
  fillColor: string | null;
  columns: ColumnDto[];
}

export interface RelationshipDto {
  id: string;
  kind: RelationshipKind;
  name: string | null;
  cardinality: Cardinality;
  sourceTableId: string;
  sourceColumnId: string;
  targetTableId: string;
  targetColumnId: string;
  sourceAlias: string | null;
  targetAlias: string | null;
  joinType: JoinType | null;
  constraintName: string | null;
  onDelete: ReferentialAction | null;
  onUpdate: ReferentialAction | null;
  deferrable: boolean;
  description: string | null;
}

export interface DiagramDocumentDto {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  databaseType: DatabaseType;
  revision: number;
  canvas: CanvasStateDto;
  tables: TableDto[];
  relationships: RelationshipDto[];
}

export interface UpdateDiagramRequest {
  name: string;
  description: string | null;
  databaseType: DatabaseType;
  revision: number;
  canvas: CanvasStateDto;
  tables: TableDto[];
  relationships: RelationshipDto[];
}

// Export workspace — validation, workbook mapping and PostgreSQL DDL previews.

export interface ExportIssue {
  severity: 'ERROR' | 'WARNING';
  code: string;
  message: string;
}

export interface ExportRequest {
  document: DiagramDocumentDto;
  serviceIds: string[];
  tableIds: string[];
  sheetMappings: Record<string, string>;
  serviceId: string | null;
}

export interface ExportValidationResponse {
  valid: boolean;
  errors: ExportIssue[];
  warnings: ExportIssue[];
  tableCount: number;
  columnCount: number;
  databaseRelationshipCount: number;
  applicationRelationshipCount: number;
  services: string[];
}

export interface ExcelSheetDto {
  name: string;
  headers: string[];
  entities: string[];
  generated: boolean;
  columnCount: number;
}

export interface ExcelPreviewResponse {
  templateName: string;
  sheets: ExcelSheetDto[];
  issues: ExportIssue[];
  mappedTables: number;
  mappedColumns: number;
  worksheetCount: number;
  serviceCount: number;
  unassignedTableCount: number;
}

export interface SqlFileDto {
  serviceId: string;
  serviceName: string;
  fileName: string;
  sql: string;
  tableCount: number;
  foreignKeyCount: number;
}

export interface SqlPreviewResponse {
  files: SqlFileDto[];
  issues: ExportIssue[];
}
