# ER Studio — Visual ER Diagram Designer & Database Schema Manager

Professional ER diagram designer with PostgreSQL schema generation, database connection
management, reverse engineering, schema synchronization, and application-level join
visualization.

**Status:** Phase 2 complete (interactive X6 canvas, Monaco DSL editor, multi-service
diagram parsing, service-group boundaries, table/column/relationship editing, canonical
command bus with undo/redo, project/diagram CRUD, revision-safe full-document persistence).

---

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | Angular 22.3, TypeScript 6, Angular Material 22, @ngrx/signals, AntV X6 3.1, Monaco (DSL editor) |
| Backend | Java 21, Spring Boot 4.2, Spring Data JPA, Spring Security, Flyway 12 |
| Database | PostgreSQL 17 (application metadata), PostgreSQL 16+ (target databases) |
| Tests | JUnit 5, ArchUnit, Testcontainers, Vitest, Angular unit-test builder |
| Packaging | Docker + Docker Compose |

## Repository layout

```
.
├── backend/     Spring Boot API (clean architecture, vertical slices)
├── frontend/    Angular SPA (feature-based structure)
├── docs/        Architecture decision records and phase handoffs
└── docker-compose.yml
```

## Phase 1 scope (complete)

- Maven + Maven Wrapper project with Java 21 and Spring Boot 4.2.0.
- Flyway migrations `V1`–`V5` creating the complete metadata schema (projects, diagrams,
  tables, columns, relationships, indexes, encrypted connections, snapshots, sync runs,
  audit and SQL logs).
- Working authentication endpoints (register, login, refresh, logout) with JWT access and
  refresh tokens, BCrypt password hashing, and stateless security.
- Public API health endpoint with database connectivity check.
- Consistent API response/error envelope and global exception handling.
- OpenAPI documentation at `/swagger-ui.html`.
- ArchUnit guard enforcing the dependency rule between layers.
- Angular 22 workspace with Material theme, feature shell (toolbar, three panels, bottom
  console), signal stores, typed API client, login/register screens, and health widget.
- Docker Compose for one-command local startup.

Detailed architecture, file map, request/response DTOs, migration summary, and verification
notes: [`docs/architecture/phase-1.md`](docs/architecture/phase-1.md).

## Phase 2 scope (complete)

- Interactive AntV X6 3 canvas with draggable table nodes rendered as Angular components,
  absolute per-column ports, solid database-FK edges and dotted application-join edges.
- Inspector panel for table, column and relationship properties. Application relationships
  can never carry FK metadata — enforced in the client command normalizer *and* a Flyway
  `CHECK` constraint (`V6__diagram_phase2.sql`).
- Canonical `DiagramStore` command bus: every edit is an immutable document transform on a
  single undo/redo timeline. X6 is a pure view; no X6 history plugin is used.
- Workspace explorer for project/diagram CRUD with explicit confirmation for destructive
  operations.
- Revision-safe `PUT /api/v1/diagrams/{id}` with atomic semantic-row replacement,
  `409 STALE_REVISION` on conflict, and one `diagram_version` snapshot per save.
- `404 NOT_FOUND` for any project/diagram not owned by the authenticated user.
- Dagre auto layout, relationship visibility filters, wheel pan/zoom, keyboard shortcuts
  (undo/redo/delete), and viewport persistence.
- Canvas fills the available workspace width; sidebars are resizable/toggleable, and
  cancelled connection drags are cleaned up instead of leaving stray lines.
- Interactive DSL workspace: Document / Both / Canvas modes, resizable Monaco editor,
  generic multi-service parser/serializer (`<` database FKs, `-` application joins),
  syntax diagnostics, warnings for questionable definitions, bidirectional editor/canvas
  navigation, collapsible service boundaries, layout controls, service filters, search,
  export/share, and a contextual inspector for services and annotations.
- DSL text and visual metadata persist in schemaless `canvas_state` JSONB and round-trip
  through the revision-safe API.
- Professional exports from the **current unsaved** diagram: `.xlsx` built from the supplied
  `CMS-DB-Design.xlsx` template (all 13 worksheets, headers, styles, widths and merges
  preserved), per-service PostgreSQL `.sql` scripts with a combined ZIP, `.erd` DSL, PNG,
  SVG and PDF.
- Excel export previews worksheet/entity mapping, lets services be selected and mapped to
  existing or generated worksheets, and preserves unmapped metadata as warnings.
- SQL export generates PK/FK/UNIQUE/NOT NULL/DEFAULT/identity/index DDL, topological table
  order with cycle-safe `ALTER TABLE ADD CONSTRAINT`, and **never** creates cross-database
  foreign keys; application joins appear only as comments. No SQL is ever executed.
- Export validation reports errors/warnings before download, with explicit acknowledgement
  required for warnings.
- 25 backend tests and 54 frontend tests, all green; production build verified.

Detailed architecture, API DTOs, migration, file map, integration notes and verification:
[`docs/architecture/phase-2.md`](docs/architecture/phase-2.md).

---

## Running locally

### Option A — Docker Compose (recommended)

```bash
cp .env.example .env
# edit .env for a real deployment (dev defaults are intentionally weak)
docker compose up --build
```

- Angular UI: http://localhost:4200
- API: http://localhost:8080/api/v1
- Swagger UI: http://localhost:8080/swagger-ui.html
- Health: http://localhost:8080/api/v1/health

### Option B — Backend and frontend separately

```bash
# terminal 1 — database
docker compose up -d postgres

# terminal 2 — API
cd backend
./mvnw spring-boot:run

# terminal 3 — UI
cd frontend
npm ci
npm start
```

## Testing

```bash
# Backend (unit + integration + architecture; integration tests use Testcontainers)
cd backend && ./mvnw test

# Frontend
cd frontend && npm ci && npm test -- --watch=false

# Frontend production build
cd frontend && npm run build
```

Verified totals: **backend 18/18**, **frontend 38/38**, production build succeeds.

## API surface

### Phase 1 — auth and health

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/auth/register` | No | Create a user account |
| POST | `/api/v1/auth/login` | No | Obtain access + refresh tokens |
| POST | `/api/v1/auth/refresh` | No | Rotate refresh token and issue new access token |
| POST | `/api/v1/auth/logout` | Yes | Revoke the current session |
| GET | `/api/v1/auth/me` | Yes | Current user profile |
| GET | `/api/v1/health` | No | API/database health |

### Phase 2 — projects and diagrams

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/projects` | Yes | List the caller's projects |
| POST | `/api/v1/projects` | Yes | Create a project |
| PATCH | `/api/v1/projects/{id}` | Yes | Rename / edit a project |
| DELETE | `/api/v1/projects/{id}` | Yes | Delete a project and its diagrams |
| GET | `/api/v1/projects/{projectId}/diagrams` | Yes | List diagrams in a project |
| POST | `/api/v1/projects/{projectId}/diagrams` | Yes | Create an empty diagram |
| GET | `/api/v1/diagrams/{id}` | Yes | Load a full `DiagramDocumentDto` |
| PUT | `/api/v1/diagrams/{id}` | Yes | Replace a document (optimistic revision) |
| DELETE | `/api/v1/diagrams/{id}` | Yes | Delete a diagram |

All responses use `ApiResponse<T>`: `{ success, data, error, timestamp }`.
Non-owner access returns `404 NOT_FOUND`; a stale PUT returns `409 STALE_REVISION`.

## Configuration

See `.env.example` and `backend/src/main/resources/application.yml`.

- `ERD_JWT_SECRET` — base64-encoded HMAC key (>= 32 bytes) for access tokens.
- `ERD_MASTER_KEY` — base64-encoded 32-byte AES-GCM key for encrypting external database
  passwords (used from Phase 4 onward).
- Database passwords for the application's own metadata DB are supplied via
  `SPRING_DATASOURCE_*` environment variables.

Never commit real secrets.
