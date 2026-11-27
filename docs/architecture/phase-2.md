# Phase 2 — Interactive Canvas, Diagram Editing and Persistence

## Goal

Replace the Phase 1 canvas placeholder with a working ER editor: draggable tables,
per-column connection ports, solid database-FK edges, dotted application-join edges,
one canonical undo/redo timeline, project/diagram CRUD, and revision-safe full-document
persistence.

Phase 2 does **not** add DDL generation (Phase 5), reverse engineering (Phase 7),
synchronization (Phase 8), or the SQL execution editor (Phase 9). A later Phase 2
extension adds the interactive DSL workspace described below: a Monaco DSL editor,
generic multi-service document parser, service-group boundaries and bidirectional
editor/canvas navigation.

---

## Architecture

```
Browser
  Workspace (Angular)
    ├─ ProjectStore ── explorer: projects, diagrams, active selection
    ├─ DiagramStore ── canonical DiagramDocumentDto + command bus (undo/redo)
    ├─ DslEditor / DslParser ── Monaco DSL text ⇄ canonical document + diagnostics
    ├─ DiagramCanvas ─ AntV X6 view; reports events back to DiagramStore
    ├─ PropertiesPanel ─ edits tables / columns / services / relationships via commands
    └─ NameDialog / ConfirmDialog ─ CRUD + destructive-action confirmation
                │
                │ DiagramService (typed ApiClient, JWT interceptor)
                ▼
Spring Boot vertical slice `io.erdstudio.diagram`
  ProjectController / DiagramController
    └─ DiagramService (@Transactional)
         ├─ ProjectRepository / DiagramRepository
         ├─ DiagramTable / DiagramColumn / Relationship / RelationshipColumn repos
         └─ DiagramVersionRepository (semantic snapshot + canvas state)
                │
                ▼
PostgreSQL metadata DB (Flyway-owned schema, V1–V6)
```

**Invariant:** X6 is a view, never the source of truth. Every edit becomes a
`DiagramCommand` in `DiagramStore`; `DiagramDocumentDto` is the canonical client model and
the server replaces the normalized semantic rows atomically inside one transaction.

**Invariant:** an `APPLICATION` relationship can never carry FK metadata. Both the client
command normalizer and a new database CHECK constraint enforce this.

**Invariant:** saves are optimistic. The client sends the revision it loaded; the server
returns `409 STALE_REVISION` if it no longer matches, so two users cannot silently
overwrite each other.

### X6 plugin decision (implementation note)

ADR-0001 specified `@antv/x6-plugin-*`. During Phase 2 we verified that the published
`3.0.0` plugin packages contain CSS only (no JavaScript), while the complete `2.x`
packages declare a hard `@antv/x6@^2.x` peer and fail to import against X6 3
(`ModifierKey`, `Platform`, `Angle` are no longer exported). The plugin dependencies were
therefore removed. Equivalent behaviour is implemented with X6 3 core APIs and the
canonical store:

| Capability | Phase 2 implementation |
|---|---|
| Selection | X6 `node:click` / `edge:click` / `blank:click` → `DiagramStore.select()` |
| Snap lines | 10px position snapping in `node:moved` + X6 dot grid |
| Pan / zoom | `(wheel)` handler on the canvas host → `graph.translateBy()` / `graph.zoom()` |
| Keyboard | `@HostListener('document:keydown')` → undo/redo/delete commands |
| History | `DiagramStore` command bus (deliberately not X6 history) |
| Minimap | Core X6 `MiniMap` with grid/minimap toggles in Settings |

This keeps X6 3.1 and `@antv/x6-angular-shape` 3.0 working with zero peer-dependency
overrides. ADR-0001 is amended with this note.

## Interactive DSL workspace (Phase 2 extension)

The editor is no longer a static SQL stub. `frontend/src/app/features/dsl/` contains a
generic, hand-written parser/serializer for the architecture DSL: comments, service
sections and metadata, icons/colors, table/column declarations, `pk`/`fk`/`unique`,
nullability, defaults, inline comments, `<` database FKs and `-` application joins.
No table or service name is hardcoded. Deterministic UUID-shaped IDs keep selections
stable across reparses and satisfy backend DTO validation.

Key invariants:

- `DiagramStore` remains the single source of truth. DSL edits call `applyDslText()`;
  canvas edits update the canonical document and regenerate DSL only when its semantic
  signature changes. There is no editor↔canvas update loop.
- Syntax errors retain the last valid document and surface line-numbered diagnostics in
  both Monaco markers and the diagnostics list. Warnings (for example a `posts.posted_by`
  UUID pointing at `users.id`, or an inferred FK direction) are preserved and shown in
  the inspector; the parser never silently rewrites a questionable definition.
- `canvas_state` JSONB carries DSL text, service groups, source maps, table/relationship
  metadata, annotations and diagnostics as extra keys. `CanvasStateDto` preserves unknown
  keys via `@JsonAnyGetter`/`@JsonAnySetter`, with explicit `@JsonProperty` annotations
  for `viewport` and `selection` so Jackson 3 continues to serialize them.
- `APPLICATION` relationships never carry FK metadata; `DATABASE` relationships represent
  real FK constraints. Cross-service application joins are labelled `APPLICATION JOIN`.

The workspace supports Document / Both / Canvas modes, a resizable editor/canvas split,
service visibility filters, layout controls, search, zoom/fit, multi-selection, collapsible
service boundaries, export/share actions and a contextual inspector for services and
annotations as well as tables, columns and relationships.

---

## Export workspace (Phase 2 extension)

Exports operate on the canonical `DiagramDocumentDto` held by the store, so unsaved DSL/canvas
edits are exported exactly as displayed. Backend validation gates every download.

### REST endpoints

| Endpoint | Result |
|---|---|
| `POST /api/v1/export/validate` | `ExportValidationResponse` — errors, warnings and document counts |
| `POST /api/v1/export/excel/preview` | Worksheet names, headers, mapped entities and generated-sheet flags |
| `POST /api/v1/export/excel` | `.xlsx` attachment |
| `POST /api/v1/export/sql/preview` | Per-service SQL scripts and warnings |
| `POST /api/v1/export/sql?serviceId=…` | One `.sql` attachment (or the first service when omitted) |
| `POST /api/v1/export/sql/zip` | ZIP of all selected service scripts |

`ExportRequest` carries `document`, `serviceIds`, `tableIds`, `sheetMappings` and the optional
`serviceId`. Empty ID lists mean "all". Validation errors return `422 EXPORT_VALIDATION_FAILED`;
warnings are informational and must be acknowledged in the UI before downloading.

### Excel

`backend/src/main/resources/templates/CMS-DB-Design.xlsx` is the byte-for-byte user-supplied
template. `ExcelExportService` opens it with Apache POI, reads each header row by value (so the
original odd headers `t`, `f`, `ler` still map to `S.No`), captures per-category cell styles and
row heights, clears only body rows/merges, and writes mapped attribute rows. All 13 sheets,
their order, widths, fonts, fills, borders and number formats survive. If a service has no
explicit worksheet mapping, a new sheet is cloned from `Ref Entities` and styled identically.

Mapping rules: table → `Entity`, column → `Attributes`, type → `Type`, PK/FK → `PK`, `FK` or
`PK, FK`, nullable/unique → `Constraints`, referenced table → `Ref Entity`,
service/database → `Service Name`, requirement metadata → `Requirement Type`, and
default/comment/unmapped metadata → `Value/Remarks`. Unrecognized metadata is reported as a
warning and retained in the remarks rather than silently discarded.

### PostgreSQL SQL

`SqlExportService` creates one script per microservice. All `CREATE TABLE` statements are emitted
in dependency order, then foreign keys are added as deterministic `ALTER TABLE ADD CONSTRAINT`
statements so cycles remain valid. Composite PKs/FKs, `GENERATED BY DEFAULT AS IDENTITY`,
`VARCHAR(n)`/`NUMERIC(p,s)` type arguments, `ON DELETE`/`ON UPDATE` actions, `DEFERRABLE`,
unique and lookup indexes, and `COMMENT ON` statements are supported. Identifiers are quoted
and constraint names are capped at PostgreSQL's 63-byte limit.

Only `DATABASE` relationships become foreign keys, and only when both tables belong to the same
service. Cross-service database relationships are listed as skipped comments;
`APPLICATION` relationships are emitted as `APPLICATION JOIN [TYPE] table.col → table.col`
comments with no constraint. Nothing is ever executed against a database.

### Frontend

| File | Responsibility |
|---|---|
| `features/export/export.service.ts` | Validation/preview calls and blob downloads via `ApiClient.postBlob` |
| `features/export/export-dialog.ts` | Warning acknowledgement, service/sheet selection, worksheet preview, SQL file tabs, copy/download/ZIP actions |
| `features/diagram/diagram-canvas.ts` | X6 Export plugin — PNG/SVG and PDF via lazy `jspdf` |
| `features/workspace/workspace.*` | Export menu entries for Excel, SQL, all-SQL ZIP, DSL, PNG, SVG, PDF and JSON |

---

## Backend file map

All paths are relative to `backend/`.

| File | Responsibility |
|---|---|
| `src/main/resources/db/migration/V6__diagram_phase2.sql` | Application-relationship FK invariant + list indexes |
| `src/main/java/io/erdstudio/diagram/domain/` | `Project`, `Diagram`, `DiagramTable`, `DiagramColumn`, `Relationship`, `RelationshipColumn`, `DiagramVersion` entities and Spring Data repositories |
| `src/main/java/io/erdstudio/diagram/application/DiagramService.java` | Ownership checks, document validation, atomic replacement, revision bump, version snapshots |
| `src/main/java/io/erdstudio/diagram/application/dto/` | Typed request/response records; `CanvasStateDto` is a class that preserves extra JSON keys |
| `src/main/java/io/erdstudio/diagram/web/ProjectController.java` | `/api/v1/projects` |
| `src/main/java/io/erdstudio/diagram/web/DiagramController.java` | `/api/v1/projects/{projectId}/diagrams`, `/api/v1/diagrams/{id}` |
| `src/main/resources/templates/CMS-DB-Design.xlsx` | Byte-for-byte Excel export template (13 worksheets) |
| `src/main/java/io/erdstudio/export/application/` | Export model factory, validation, scoping, Excel/POI and SQL generators, facade |
| `src/main/java/io/erdstudio/export/web/ExportController.java` | `/api/v1/export/*` validation, preview and binary endpoints |
| `src/test/java/io/erdstudio/diagram/DiagramIntegrationTest.java` | Seven end-to-end scenarios (Testcontainers), including canvas-extra round-trip |
| `src/test/java/io/erdstudio/export/ExportServiceTest.java` | Worksheet preservation/mapping, SQL isolation/cycles, validation gate |

The migration adds no new tables — V1–V5 already contained the complete metadata model:

```sql
ALTER TABLE relationship
    ADD CONSTRAINT ck_relationship_no_application_fk CHECK (
        kind <> 'APPLICATION' OR (
            constraint_name IS NULL
            AND on_delete IS NULL
            AND on_update IS NULL
            AND is_deferrable = false
        )
    );

CREATE INDEX idx_project_owner_updated ON project (owner_id, updated_at DESC);
CREATE INDEX idx_diagram_project_updated ON diagram (project_id, updated_at DESC);
```

---

## API endpoints

All endpoints require the bearer access token. The caller is taken from
`Principal.getName()` (a string UUID); ownership is enforced in `DiagramService`, and a
missing/foreign resource returns `404 NOT_FOUND`.

| Method | Path | Request | Response `data` |
|---|---|---|---|
| GET | `/api/v1/projects` | — | `List<ProjectDto>` |
| POST | `/api/v1/projects` | `CreateProjectRequest` | `ProjectDto` (201) |
| PATCH | `/api/v1/projects/{id}` | `UpdateProjectRequest` | `ProjectDto` |
| DELETE | `/api/v1/projects/{id}` | — | `null` |
| GET | `/api/v1/projects/{projectId}/diagrams` | — | `List<DiagramSummaryDto>` |
| POST | `/api/v1/projects/{projectId}/diagrams` | `CreateDiagramRequest` | `DiagramDocumentDto` (201) |
| GET | `/api/v1/diagrams/{id}` | — | `DiagramDocumentDto` |
| PUT | `/api/v1/diagrams/{id}` | `UpdateDiagramRequest` | `DiagramDocumentDto` |
| DELETE | `/api/v1/diagrams/{id}` | — | `null` |

Every response is wrapped: `{ "success": true, "data": ..., "error": null, "timestamp": "..." }`.

### DTOs

```ts
ProjectDto          { id, name, description, createdAt, updatedAt }
CreateProjectRequest{ name, description }
UpdateProjectRequest{ name, description }

DiagramSummaryDto   { id, projectId, name, description, databaseType, revision, updatedAt }
CreateDiagramRequest{ name, description, databaseType } // POSTGRESQL | MYSQL

ViewportDto         { x, y, zoom }
CanvasStateDto      { viewport: ViewportDto, selection: string[] }
ColumnDto           { id, name, dataType, typeArgs, ordinal, primaryKey, nullable,
                      unique, identity, defaultValue, comment }
TableDto            { id, name, description, x, y, width, height, fillColor, columns: ColumnDto[] }
RelationshipDto     { id, kind, name, cardinality, sourceTableId, sourceColumnId,
                      targetTableId, targetColumnId, sourceAlias, targetAlias, joinType,
                      constraintName, onDelete, onUpdate, deferrable, description }
DiagramDocumentDto  { id, projectId, name, description, databaseType, revision,
                      canvas: CanvasStateDto, tables: TableDto[], relationships: RelationshipDto[] }
UpdateDiagramRequest{ name, description, databaseType, revision, canvas, tables, relationships }
```

Enums: `kind = DATABASE | APPLICATION`, `cardinality = ONE_TO_ONE | ONE_TO_MANY |
MANY_TO_ONE | MANY_TO_MANY`, `joinType = INNER | LEFT | RIGHT | FULL_OUTER`,
referential actions `= NO_ACTION | RESTRICT | CASCADE | SET_NULL | SET_DEFAULT`.

### Save semantics

`PUT /diagrams/{id}`:

1. Requires `request.revision == diagram.revision`, otherwise `409 STALE_REVISION`.
2. Validates unique table names (case-insensitive), unique column names/ordinals per table,
   unique IDs, that every relationship endpoint exists in the submitted document, and that no
   logical connection is submitted twice. `DATABASE` connections are compared without direction
   (a reversed FK is the same constraint); `APPLICATION` joins keep their query direction.
3. Rejects a `DATABASE` relationship with a `joinType`, or an `APPLICATION` relationship
   with `constraintName` / `onDelete` / `onUpdate` / `deferrable=true` (`400 INVALID_DIAGRAM_DOCUMENT`).
4. In one transaction: deletes old `relationship_column → relationship → diagram_column →
   diagram_table` rows, inserts submitted rows with client UUIDs, increments `revision`,
   updates `canvas_state` and audit fields, and inserts one `diagram_version` row containing
   the JSON semantic snapshot + canvas state + change summary.

---

## Frontend file map

All paths are relative to `frontend/src/app/`.

| File | Responsibility |
|---|---|
| `core/api/api.models.ts` | Phase 2 DTO/enum types |
| `core/api/api.client.ts` | Adds `patch()` and `deleteVoid()` for null-data DELETEs |
| `features/diagram/diagram.service.ts` | Typed project/diagram HTTP client |
| `features/diagram/diagram.commands.ts` | Pure document transforms + normalization + id/canvas helpers |
| `features/diagram/table-node.ts` | Angular component rendered inside each X6 node (foreignObject) |
| `features/diagram/diagram-canvas.ts` | X6 graph, ports/edges, selection, wheel pan/zoom, dagre layout |
| `features/diagram/properties-panel.ts` | Inspector forms for table/column/relationship |
| `features/diagram/name-dialog.ts` | Create/rename project, create diagram |
| `features/diagram/confirm-dialog.ts` | Explicit confirmation for destructive actions |
| `state/diagram.store.ts` | Canonical document + command bus + save |
| `state/project.store.ts` | Explorer state and active project/diagram |
| `features/workspace/workspace.*` | Toolbar, explorer, canvas, inspector and export menu composition |

`package.json` adds `@antv/x6@3.1.8`, `@antv/x6-angular-shape@3.0.1`, and `@antv/layout@2.0.0`.
`angular.json` raises the lazy-chunk/component-style budgets to fit X6 and whitelists
X6's `mousetrap` CommonJS dependency.

### Interaction map

| User action | Store command | Persistence |
|---|---|---|
| Drag table | `moveTable` | included in next save |
| Drag `out-*` port to `in-*` port | `addRelationship` (normalizes kind invariants) | included in next save |
| Edit inspector fields | `updateTable` / `updateColumn` / `updateRelationship` | included in next save |
| Auto layout | `execute('Auto layout', setLayout(...))` | positions included in next save |
| Pan / zoom | `updateViewport` (not undoable) | `canvas_state.viewport` |
| Save | `DiagramStore.save()` | `PUT /diagrams/{id}` with current revision |
| Undo / redo / Delete | command bus / delete commands | included in next save |

Relationship visibility (`DATABASE_ONLY`, `APPLICATION_ONLY`, `ALL`) filters which edges
X6 renders; it never mutates the document.

### Relationship edge invariant

`DiagramStore.document.relationships` is the only source of truth. X6 cells are a projection of
that array, and each edge keeps the canonical relationship id for its whole lifetime.

- `features/diagram/relationship-edges.ts` sanitizes persisted relationships (duplicate ids,
  orphaned endpoints, duplicate logical connections), projects visible edge specs, and owns the
  canonical connection key used for deduplication. Reversed physical FK pairs are the same
  relationship; different columns and `APPLICATION` joins remain distinct.
- Table movement only writes `x`/`y`. The structural signature excludes coordinates, so X6
  updates edge geometry itself and neither edges nor column ports are removed/recreated on a
  drag. Zoom, pan, selection, hover and search never rebuild edges.
- Relationship/kind/label changes reconcile edges in place with `setSource`/`setTarget` and keep
  the existing id. Reconnecting an existing endpoint calls `updateRelationship` instead of
  inserting a second relationship.
- Only a newly created temporary edge can call `addRelationship`. Temp edges are cleaned after
  X6 and document-level mouseup, Escape, mode changes, reconcile and Refresh, so releasing a drag
  over toolbar/menus cannot leave a ghost line.
- Deleting a table, column, service group or relationship removes canonical relationships and
  their derived cells in the same command. Loading, creating, saving and setting a document run
  the one-time repair, so stale/ghost edges cannot be reintroduced by reload.

`semanticSignature` excludes visual-only fields (`x`/`y`, size, colour), so table movement does not
regenerate DSL text, add an undo entry, or disturb an in-progress connection drag.

### Workspace layout controls

- The explorer and properties sidebars are resizable via drag handles, with widths held in
  `UiStore` (`leftSidebarWidth`, `rightSidebarWidth`; clamped to 180–420px and 220–480px).
- Toolbar buttons toggle each sidebar independently, so the properties panel can always be
  reopened after hiding it. A **Maximize canvas** button hides both sidebars and toggles
  back to restore them.
- The properties panel starts closed and the explorer is narrower so the canvas fills most
  of the available width on first load. The canvas host is a real flex child and X6 is
  initialized after render, then resized by a `ResizeObserver`.
- The column data-type inspector uses a `mat-autocomplete` populated with common
  PostgreSQL/MySQL types while still allowing custom type strings.
- Connection drags are tracked in a temporary-edge set. X6 `validateEdge`, plus cleanup on
  `edge:mouseup` / `node:mouseup` / `blank:mouseup` and `Escape`, removes cancelled or
  invalid drag edges. The **Refresh** button rebuilds the canvas from canonical store state,
  and **Delete** removes the selected table, column or relationship.

---

## Testing instructions

### Backend

```bash
cd backend
./mvnw -B test
```

Uses PostgreSQL 17 Testcontainers and Flyway V1–V6. Verified result: **18 tests, 0
failures** (7 diagram integration tests, 2 health, 4 architecture, 5 auth).

### Frontend

```bash
cd frontend
npm ci
npm test -- --watch=false
npm run build
```

Verified result: **38 tests, 0 failures** across 12 files; production build succeeds
(initial bundle 314 kB raw / 85 kB estimated transfer, Monaco loaded as a lazy chunk).

### Full stack smoke

```bash
docker compose up --build -d
curl -fsS http://localhost:8080/api/v1/health
curl -fsS http://localhost:8080/swagger-ui.html > /dev/null
```

Register/login through the UI, create a project and diagram, edit the DSL in **Both**
mode, observe the canvas update, add tables, connect two column ports, edit properties,
press **Save**, reload, and reopen the diagram from the explorer. The revision shown next
to the diagram name increments on save, and `diagram_version` gains one row per save.
The automated smoke check also verifies that `dslText`, `dslSignature`, services,
diagnostics, source maps, table metadata and annotations survive PUT/GET, that a stale
revision returns `409 STALE_REVISION`, and that a foreign user receives `404 NOT_FOUND`.

---

## Deferred to later phases

- Explicit application-join configuration UI for query patterns (Phase 4/6).
- DB connection management, reverse engineering (Phase 7).
- Schema diff/synchronization with destructive confirmation (Phase 8).
- SQL execution editor and execution logs (Phase 9). SQL *generation* is implemented;
  execution is deliberately not.
- Round-trip Excel import back into the DSL/canvas (the current workbook export is one-way).
