# Phase 1 — Foundation and Working Skeleton

Phase 1 delivers a runnable full-stack skeleton: a Spring Boot API with authentication,
Flyway-managed PostgreSQL metadata schema, and an Angular workspace shell with typed API
integration. The diagram canvas (AntV X6), DDL generation, reverse engineering, and sync
remain deliberately deferred to later phases.

## Architecture

```text
Browser (Angular 22 SPA)
  ├── standalone components + signals (NgRx signals stores)
  ├── typed ApiClient -> /api/v1/*
  ├── auth interceptor -> Bearer access token
  └── dev proxy / production nginx -> Spring Boot

Spring Boot 4.2 API
  ├── shared/          API envelope, exceptions, JWT primitives (cross-cutting)
  ├── identity/        domain -> application -> web vertical slice
  ├── health/          application -> web vertical slice
  └── config/          security, clock, OpenAPI

PostgreSQL 17 (metadata only)
  └── Flyway V1–V5 owns the schema; Hibernate ddl-auto=none
```

Dependency rule enforced by `ArchitectureTest`: `domain` and `application` packages must not
depend on `web` or `infrastructure`; `@RestController` classes must live in `..web..`, and
JPA entities must live in `..domain..`.

### Key design choices

- **Diagram source of truth:** the metadata schema stores normalized semantic entities
  (`diagram_table`, `diagram_column`, `relationship`, indexes) plus JSONB canvas state and
  version snapshots. Phase 2 will keep X6 as a view over this canonical state.
- **Relationship kinds:** `DATABASE` means a real FK and may carry constraint/on-delete/on-update
  metadata; `APPLICATION` means a dotted join with no FK. A check constraint forbids join-type
  metadata on `DATABASE` rows. DDL generation in Phase 5 will emit FK constraints only for
  `DATABASE` relationships.
- **Credentials:** external database passwords are reserved for encrypted `connection_profile`
  storage via `ERD_MASTER_KEY`; no password is returned to the frontend or logged.
- **Destructive changes:** `schema_sync_run.confirmation_token` is already present for the
  explicit-confirmation workflow that will be enforced in Phase 8.
- **Tokens:** access tokens are signed HMAC-SHA256 JWTs (15-minute default); refresh tokens
  are random opaque strings stored only as SHA-256 hashes (14-day default). Refresh rotation
  revokes the previous token.

## Backend file map

| Path | Purpose |
|---|---|
| `backend/pom.xml` | Java 21, Spring Boot 4.2.0, Web, JPA, Security, Flyway, springdoc, ArchUnit, Testcontainers; Maven Wrapper generated |
| `backend/mvnw`, `backend/.mvn/wrapper/` | Reproducible Maven 3.9.16 build |
| `backend/Dockerfile` | Two-stage build producing a Java 21 runtime image |
| `backend/src/main/resources/application.yml` | Datasource, Flyway, JPA, JWT, CORS, springdoc and logging configuration |
| `backend/src/main/resources/db/migration/V1__core.sql` | `citext`, `set_updated_at()`, `app_user`, `refresh_token` |
| `backend/src/main/resources/db/migration/V2__projects_diagrams.sql` | `project`, `diagram` (JSONB `canvas_state`), `diagram_version` (JSONB `semantic_snapshot`) |
| `backend/src/main/resources/db/migration/V3__semantics.sql` | Tables, columns, relationships, relationship columns, indexes and index columns |
| `backend/src/main/resources/db/migration/V4__connections.sql` | Encrypted connection profiles and schema snapshots |
| `backend/src/main/resources/db/migration/V5__operations.sql` | Sync runs with confirmation token, SQL execution logs, audit log |
| `backend/src/main/java/io/erdstudio/ErdsApplication.java` | Boot entry point |
| `backend/src/main/java/io/erdstudio/config/SecurityConfig.java` | Stateless security chain, CORS, explicit `ProviderManager`, allow-list |
| `backend/src/main/java/io/erdstudio/config/ClockConfig.java` | Injectable `Clock` for deterministic time/tests |
| `backend/src/main/java/io/erdstudio/config/OpenApiConfig.java` | OpenAPI metadata |
| `backend/src/main/java/io/erdstudio/shared/api/` | `ApiResponse<T>`, `ApiException`, global exception handler |
| `backend/src/main/java/io/erdstudio/shared/security/` | JWT issue/validate, refresh hashing, auth filter and 401/403 handlers |
| `backend/src/main/java/io/erdstudio/identity/domain/` | `AppUser`, `RefreshToken` and Spring Data repositories |
| `backend/src/main/java/io/erdstudio/identity/application/` | `AuthService`, `AppUserDetailsService`, request/response DTOs |
| `backend/src/main/java/io/erdstudio/identity/web/AuthController.java` | `/api/v1/auth/*` endpoints |
| `backend/src/main/java/io/erdstudio/health/` | `/api/v1/health` endpoint and DTO |
| `backend/src/test/java/io/erdstudio/architecture/ArchitectureTest.java` | Clean-architecture rules |
| `backend/src/test/java/io/erdstudio/AbstractIntegrationTest.java` | Shared PostgreSQL 17 Testcontainer |
| `backend/src/test/java/io/erdstudio/health/HealthIntegrationTest.java` | Health endpoint + Flyway schema assertions |
| `backend/src/test/java/io/erdstudio/identity/AuthIntegrationTest.java` | Register/login/refresh/logout/protected route/validation |

## REST API (Phase 1)

Every response body is:

```json
{
  "success": true,
  "data": { "...": "..." },
  "error": null,
  "timestamp": "2026-11-27T10:00:00Z"
}
```

Errors use the same envelope with `success: false`, `data: null`, and
`error: { "code": "...", "message": "..." }`. Validation failures return HTTP 400; duplicate
email returns 409 `EMAIL_IN_USE`; bad credentials and invalid/expired tokens return 401.

| Method | Path | Auth | Request body | Response `data` |
|---|---|---|---|---|
| POST | `/api/v1/auth/register` | No | `RegisterRequest` | `AuthResponse` (201) |
| POST | `/api/v1/auth/login` | No | `LoginRequest` | `AuthResponse` |
| POST | `/api/v1/auth/refresh` | No | `RefreshRequest` | new `AuthResponse` |
| POST | `/api/v1/auth/logout` | Bearer | `LogoutRequest` | `null` |
| GET | `/api/v1/auth/me` | Bearer | — | `UserDto` |
| GET | `/api/v1/health` | No | — | `HealthDto` |

DTO definitions:

```ts
RegisterRequest = { email: string; password: string; displayName: string }
LoginRequest    = { email: string; password: string }
RefreshRequest  = { refreshToken: string }
LogoutRequest   = { refreshToken: string }

UserDto = { id: string; email: string; displayName: string; createdAt: string }
AuthResponse = {
  accessToken: string; refreshToken: string; tokenType: string;
  expiresInSeconds: number; user: UserDto
}
HealthDto = {
  status: string; database: string; application: string;
  version: string; checkedAt: string
}
```

Example register request:

```bash
curl -X POST http://localhost:8080/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"SecurePass123!","displayName":"You"}'
```

Use the returned `accessToken` as `Authorization: Bearer <token>`. OpenAPI UI is at
`/swagger-ui.html` and the spec at `/v3/api-docs`.

## Frontend file map

| Path | Purpose |
|---|---|
| `frontend/angular.json` | Angular 22 application builder, production budgets, Material theme, dev proxy |
| `frontend/proxy.conf.json` | Proxies `/api`, Swagger and OpenAPI to `localhost:8080` in development |
| `frontend/src/styles.scss` | Global styles; Azure Blue Material theme loaded via `angular.json` |
| `frontend/src/index.html` | App title, Roboto and Material Icons fonts |
| `frontend/src/app/app.ts`, `app.html`, `app.config.ts`, `app.routes.ts` | Root component, HTTP/interceptor providers, lazy routes |
| `frontend/src/app/core/config/environment.ts` | Relative `/api/v1` base URL (works in dev and behind nginx) |
| `frontend/src/app/core/api/` | Typed `ApiClient`, models, `ApiError`, error interceptor and tests |
| `frontend/src/app/core/auth/` | Token storage, bearer interceptor, auth service, route guard and tests |
| `frontend/src/app/state/auth.store.ts` | Login/register/logout state via `@ngrx/signals` |
| `frontend/src/app/state/health.store.ts` | API/database health state |
| `frontend/src/app/state/ui.store.ts` | Sidebar, bottom panel, relationship visibility and notifications |
| `frontend/src/app/features/auth/` | Login and registration screens |
| `frontend/src/app/features/health/` | Health badge widget |
| `frontend/src/app/features/workspace/` | Toolbar, explorer, canvas placeholder, properties and bottom console |
| `frontend/Dockerfile`, `frontend/nginx.conf` | Static production build with SPA fallback and `/api/` reverse proxy |
| `frontend/src/app/**/*.spec.ts` | Vitest unit tests for app, API client, auth service/tokens/guard |

### Frontend/backend integration

- `authInterceptor` reads the access token from `TokenStorage` and attaches the bearer header.
- `apiErrorInterceptor` converts all HTTP failures into the shared `ApiError` type; stores
  surface `error.message` in the UI.
- `AuthStore.loadCurrentUser()` runs when the workspace loads; an invalid/expired token is
  cleared locally and the guard redirects anonymous users to `/login?returnUrl=...`.
- `RelationshipVisibility` is already represented in the UI store. It will filter solid FK
  lines versus dotted application-join lines when X6 lands in Phase 2.
- The workspace buttons that belong to later phases are intentionally disabled with tooltips
  naming their target phase — no fake or unimplemented critical functionality is presented.

## Testing instructions

```bash
# Backend: 11 tests (4 architecture, 2 health/schema, 5 authentication)
cd backend
./mvnw test

# Frontend: 9 Vitest tests
cd frontend
npm ci
npm test -- --watch=false
npm run build

# Full stack smoke test
cd ..
cp .env.example .env        # replace secrets for non-local use
docker compose up --build
curl http://localhost:8080/api/v1/health
curl http://localhost:4200/api/v1/health
```

Docker Compose was verified end to end in Phase 1: PostgreSQL became healthy, Flyway created
all 16 metadata tables, the health endpoint reported `UP/UP`, Swagger UI returned 200, the
Angular SPA was served on port 4200, its nginx `/api/` proxy worked, and register →
`/auth/me` → login succeeded through that proxy.

## What Phase 2 will add

AntV X6 canvas with draggable table nodes, column ports and relationship edges; canonical
command bus for shared undo/redo; persistence of `canvas_state` and semantic snapshots;
project/diagram CRUD endpoints and Angular diagram stores.
