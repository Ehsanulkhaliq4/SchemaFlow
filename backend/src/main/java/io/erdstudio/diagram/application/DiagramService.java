package io.erdstudio.diagram.application;

import io.erdstudio.diagram.application.dto.CanvasStateDto;
import io.erdstudio.diagram.application.dto.ColumnDto;
import io.erdstudio.diagram.application.dto.CreateDiagramRequest;
import io.erdstudio.diagram.application.dto.CreateProjectRequest;
import io.erdstudio.diagram.application.dto.DiagramDocumentDto;
import io.erdstudio.diagram.application.dto.DiagramSummaryDto;
import io.erdstudio.diagram.application.dto.ProjectDto;
import io.erdstudio.diagram.application.dto.RelationshipDto;
import io.erdstudio.diagram.application.dto.TableDto;
import io.erdstudio.diagram.application.dto.UpdateDiagramRequest;
import io.erdstudio.diagram.application.dto.UpdateProjectRequest;
import io.erdstudio.diagram.application.dto.ViewportDto;
import io.erdstudio.diagram.domain.Diagram;
import io.erdstudio.diagram.domain.DiagramColumn;
import io.erdstudio.diagram.domain.DiagramColumnRepository;
import io.erdstudio.diagram.domain.DiagramRepository;
import io.erdstudio.diagram.domain.DiagramTable;
import io.erdstudio.diagram.domain.DiagramTableRepository;
import io.erdstudio.diagram.domain.DiagramVersion;
import io.erdstudio.diagram.domain.DiagramVersionRepository;
import io.erdstudio.diagram.domain.Project;
import io.erdstudio.diagram.domain.ProjectRepository;
import io.erdstudio.diagram.domain.Relationship;
import io.erdstudio.diagram.domain.RelationshipColumn;
import io.erdstudio.diagram.domain.RelationshipColumnRepository;
import io.erdstudio.diagram.domain.RelationshipRepository;
import io.erdstudio.shared.api.ApiException;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/** Project and diagram use cases, including atomic document replacement. */
@Service
public class DiagramService {

    private static final Set<String> DATABASE_TYPES = Set.of("POSTGRESQL", "MYSQL");
    private static final Set<String> KINDS = Set.of("DATABASE", "APPLICATION");
    private static final Set<String> CARDINALITIES =
            Set.of("ONE_TO_ONE", "ONE_TO_MANY", "MANY_TO_ONE", "MANY_TO_MANY");
    private static final Set<String> JOIN_TYPES =
            Set.of("INNER", "LEFT", "RIGHT", "FULL_OUTER");
    private static final Set<String> REFERENTIAL_ACTIONS =
            Set.of("NO_ACTION", "RESTRICT", "CASCADE", "SET_NULL", "SET_DEFAULT");
    private static final ViewportDto DEFAULT_VIEWPORT = new ViewportDto(0, 0, 1);

    private final ProjectRepository projectRepository;
    private final DiagramRepository diagramRepository;
    private final DiagramTableRepository tableRepository;
    private final DiagramColumnRepository columnRepository;
    private final RelationshipRepository relationshipRepository;
    private final RelationshipColumnRepository relationshipColumnRepository;
    private final DiagramVersionRepository versionRepository;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final EntityManager entityManager;

    public DiagramService(
            ProjectRepository projectRepository,
            DiagramRepository diagramRepository,
            DiagramTableRepository tableRepository,
            DiagramColumnRepository columnRepository,
            RelationshipRepository relationshipRepository,
            RelationshipColumnRepository relationshipColumnRepository,
            DiagramVersionRepository versionRepository,
            ObjectMapper objectMapper,
            Clock clock,
            EntityManager entityManager) {
        this.projectRepository = projectRepository;
        this.diagramRepository = diagramRepository;
        this.tableRepository = tableRepository;
        this.columnRepository = columnRepository;
        this.relationshipRepository = relationshipRepository;
        this.relationshipColumnRepository = relationshipColumnRepository;
        this.versionRepository = versionRepository;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.entityManager = entityManager;
    }

    @Transactional(readOnly = true)
    public List<ProjectDto> listProjects(UUID ownerId) {
        return projectRepository.findAllByOwnerIdOrderByUpdatedAtDesc(ownerId).stream()
                .map(this::toProjectDto)
                .toList();
    }

    @Transactional
    public ProjectDto createProject(UUID ownerId, CreateProjectRequest request) {
        String name = requireText(request.name(), "name", 150);
        if (projectRepository.existsByOwnerIdAndNameIgnoreCase(ownerId, name)) {
            throw nameConflict("A project with this name already exists");
        }
        Project project = new Project(ownerId, name, normalizeNullable(request.description()));
        return toProjectDto(projectRepository.saveAndFlush(project));
    }

    @Transactional
    public ProjectDto updateProject(UUID ownerId, UUID projectId, UpdateProjectRequest request) {
        Project project = ownedProject(ownerId, projectId);
        String name = requireText(request.name(), "name", 150);
        if (!project.getName().equalsIgnoreCase(name)
                && projectRepository.existsByOwnerIdAndNameIgnoreCase(ownerId, name)) {
            throw nameConflict("A project with this name already exists");
        }
        project.rename(name, normalizeNullable(request.description()));
        return toProjectDto(projectRepository.saveAndFlush(project));
    }

    @Transactional
    public void deleteProject(UUID ownerId, UUID projectId) {
        projectRepository.delete(ownedProject(ownerId, projectId));
    }

    @Transactional(readOnly = true)
    public List<DiagramSummaryDto> listDiagrams(UUID ownerId, UUID projectId) {
        ownedProject(ownerId, projectId);
        return diagramRepository.findAllByProjectIdOrderByUpdatedAtDesc(projectId).stream()
                .map(this::toSummaryDto)
                .toList();
    }

    @Transactional
    public DiagramDocumentDto createDiagram(UUID ownerId, UUID projectId,
                                            CreateDiagramRequest request) {
        Project project = ownedProject(ownerId, projectId);
        String name = requireText(request.name(), "name", 150);
        if (diagramRepository.existsByProjectIdAndNameIgnoreCase(projectId, name)) {
            throw nameConflict("A diagram with this name already exists in this project");
        }
        Diagram diagram = new Diagram(
                project.getId(),
                name,
                normalizeNullable(request.description()),
                databaseType(request.databaseType()),
                1L,
                writeJson(defaultCanvas()),
                ownerId);
        return toDocument(diagramRepository.saveAndFlush(diagram));
    }

    @Transactional(readOnly = true)
    public DiagramDocumentDto getDocument(UUID ownerId, UUID diagramId) {
        return toDocument(ownedDiagram(ownerId, diagramId));
    }

    @Transactional
    public DiagramDocumentDto replaceDocument(UUID ownerId, UUID diagramId,
                                              UpdateDiagramRequest request) {
        Diagram diagram = ownedDiagram(ownerId, diagramId);
        if (request.revision() != diagram.getRevision()) {
            throw new ApiException(HttpStatus.CONFLICT, "STALE_REVISION",
                    "Diagram has changed; reload it before saving");
        }

        String name = request.name() == null
                ? diagram.getName() : requireText(request.name(), "name", 150);
        String dbType = request.databaseType() == null
                ? diagram.getDatabaseType() : databaseType(request.databaseType());
        String description = normalizeNullable(request.description());
        CanvasStateDto canvas = normalizeCanvas(request.canvas());
        ValidatedDocument document = validateDocument(request.tables(), request.relationships());
        String canvasJson = writeJson(canvas);

        relationshipColumnRepository.deleteAllForDiagram(diagramId);
        relationshipRepository.deleteAllForDiagram(diagramId);
        columnRepository.deleteAllForDiagram(diagramId);
        tableRepository.deleteAllForDiagram(diagramId);

        ensureIdsAvailable(document);

        for (TableDto table : document.tables()) {
            entityManager.persist(new DiagramTable(
                    table.id(), diagramId, table.name(), table.description(),
                    table.x(), table.y(), table.width(), table.height(), table.fillColor()));
            for (ColumnDto column : table.columns()) {
                entityManager.persist(new DiagramColumn(
                        column.id(), table.id(), column.name(), column.dataType(),
                        writeJson(column.typeArgs()), column.ordinal(), column.primaryKey(),
                        column.nullable(), column.unique(), column.identity(),
                        column.defaultValue(), column.comment()));
            }
        }
        for (RelationshipDto relationship : document.relationships()) {
            entityManager.persist(new Relationship(
                    relationship.id(), diagramId, relationship.kind(), relationship.name(),
                    relationship.cardinality(), relationship.sourceTableId(),
                    relationship.targetTableId(), relationship.sourceAlias(),
                    relationship.targetAlias(), relationship.joinType(),
                    relationship.constraintName(), relationship.onDelete(),
                    relationship.onUpdate(), relationship.deferrable(),
                    relationship.description()));
            entityManager.persist(new RelationshipColumn(
                    UUID.randomUUID(), relationship.id(), 0,
                    relationship.sourceColumnId(), relationship.targetColumnId(), "="));
        }

        diagram.replaceDocument(name, description, dbType, canvasJson, ownerId);
        diagramRepository.saveAndFlush(diagram);

        long newRevision = diagram.getRevision();
        String snapshot = writeJson(Map.of(
                "tables", document.tables(),
                "relationships", document.relationships()));
        String summary = "Document replaced with " + document.tables().size()
                + " tables and " + document.relationships().size() + " relationships";
        versionRepository.saveAndFlush(new DiagramVersion(
                diagramId, newRevision, snapshot, canvasJson, summary,
                clock.instant(), ownerId));

        return toDocument(diagram);
    }

    @Transactional
    public void deleteDiagram(UUID ownerId, UUID diagramId) {
        diagramRepository.delete(ownedDiagram(ownerId, diagramId));
    }

    private Project ownedProject(UUID ownerId, UUID projectId) {
        return projectRepository.findByIdAndOwnerId(projectId, ownerId)
                .orElseThrow(() -> notFound("Project not found"));
    }

    private Diagram ownedDiagram(UUID ownerId, UUID diagramId) {
        Diagram diagram = diagramRepository.findById(diagramId)
                .orElseThrow(() -> notFound("Diagram not found"));
        if (!projectRepository.existsByIdAndOwnerId(diagram.getProjectId(), ownerId)) {
            throw notFound("Diagram not found");
        }
        return diagram;
    }

    private ValidatedDocument validateDocument(List<TableDto> rawTables,
                                               List<RelationshipDto> rawRelationships) {
        List<TableDto> tables = new ArrayList<>();
        List<RelationshipDto> relationships = new ArrayList<>();
        Set<UUID> tableIds = new HashSet<>();
        Set<UUID> columnIds = new HashSet<>();
        Set<UUID> relationshipIds = new HashSet<>();
        Set<String> relationshipConnections = new HashSet<>();
        Set<String> tableNames = new HashSet<>();
        Map<UUID, UUID> columnToTable = new HashMap<>();

        for (TableDto table : rawTables == null ? List.<TableDto>of() : rawTables) {
            if (table == null) {
                throw badDocument("tables must not contain null entries");
            }
            String tableName = requireText(table.name(), "table name", 63);
            if (!tableNames.add(tableName.toLowerCase(Locale.ROOT))) {
                throw badDocument("Duplicate table name: " + tableName);
            }
            UUID tableId = table.id() == null ? UUID.randomUUID() : table.id();
            if (!tableIds.add(tableId)) {
                throw badDocument("Duplicate table id: " + tableId);
            }

            List<ColumnDto> columns = new ArrayList<>();
            Set<String> columnNames = new HashSet<>();
            Set<Integer> ordinals = new HashSet<>();
            for (ColumnDto column : table.columns() == null ? List.<ColumnDto>of() : table.columns()) {
                if (column == null) {
                    throw badDocument("columns must not contain null entries");
                }
                String columnName = requireText(column.name(), "column name", 63);
                String dataType = requireText(column.dataType(), "column data type", 64);
                if (!columnNames.add(columnName.toLowerCase(Locale.ROOT))) {
                    throw badDocument("Duplicate column name '" + columnName
                            + "' in table '" + tableName + "'");
                }
                if (column.ordinal() < 0) {
                    throw badDocument("Column ordinal must not be negative: " + columnName);
                }
                if (!ordinals.add(column.ordinal())) {
                    throw badDocument("Duplicate column ordinal " + column.ordinal()
                            + " in table '" + tableName + "'");
                }
                UUID columnId = column.id() == null ? UUID.randomUUID() : column.id();
                if (!columnIds.add(columnId)) {
                    throw badDocument("Duplicate column id: " + columnId);
                }
                columnToTable.put(columnId, tableId);
                columns.add(new ColumnDto(
                        columnId,
                        columnName,
                        dataType,
                        column.typeArgs() == null ? Map.of() : new LinkedHashMap<>(column.typeArgs()),
                        column.ordinal(),
                        column.primaryKey(),
                        column.nullable(),
                        column.unique(),
                        column.identity(),
                        normalizeNullable(column.defaultValue()),
                        normalizeNullable(column.comment())));
            }

            int width = table.width() > 0 ? table.width() : 260;
            tables.add(new TableDto(
                    tableId,
                    tableName,
                    normalizeNullable(table.description()),
                    table.x(),
                    table.y(),
                    width,
                    table.height(),
                    normalizeNullable(table.fillColor()),
                    columns));
        }

        for (RelationshipDto relationship
                : rawRelationships == null ? List.<RelationshipDto>of() : rawRelationships) {
            if (relationship == null) {
                throw badDocument("relationships must not contain null entries");
            }
            UUID relationshipId = relationship.id() == null
                    ? UUID.randomUUID() : relationship.id();
            if (!relationshipIds.add(relationshipId)) {
                throw badDocument("Duplicate relationship id: " + relationshipId);
            }
            String kind = requireEnum(relationship.kind(), "relationship kind", KINDS);
            String cardinality = requireEnum(
                    relationship.cardinality(), "relationship cardinality", CARDINALITIES);
            UUID sourceTableId = requireId(relationship.sourceTableId(), "sourceTableId");
            UUID targetTableId = requireId(relationship.targetTableId(), "targetTableId");
            UUID sourceColumnId = requireId(relationship.sourceColumnId(), "sourceColumnId");
            UUID targetColumnId = requireId(relationship.targetColumnId(), "targetColumnId");
            requireKnownTable(sourceTableId, tableIds, "sourceTableId");
            requireKnownTable(targetTableId, tableIds, "targetTableId");
            requireColumnInTable(sourceColumnId, sourceTableId, columnToTable, "sourceColumnId");
            requireColumnInTable(targetColumnId, targetTableId, columnToTable, "targetColumnId");

            // One logical connection may only be stored once. Physical FKs are
            // direction-insensitive; application joins keep their query direction.
            String connectionKey = kind + "|" + sourceTableId + "|" + sourceColumnId + "|"
                    + targetTableId + "|" + targetColumnId;
            if ("DATABASE".equals(kind)) {
                String reverseKey = kind + "|" + targetTableId + "|" + targetColumnId + "|"
                        + sourceTableId + "|" + sourceColumnId;
                connectionKey = connectionKey.compareTo(reverseKey) <= 0 ? connectionKey : reverseKey;
            }
            if (!relationshipConnections.add(connectionKey)) {
                throw badDocument("Duplicate relationship connection between columns: "
                        + sourceColumnId + " and " + targetColumnId);
            }

            String joinType = normalizeNullable(relationship.joinType());
            String constraintName = normalizeNullable(relationship.constraintName());
            String onDelete = normalizeNullable(relationship.onDelete());
            String onUpdate = normalizeNullable(relationship.onUpdate());
            boolean deferrable = relationship.deferrable();
            if ("APPLICATION".equals(kind)) {
                if (constraintName != null || onDelete != null || onUpdate != null || deferrable) {
                    throw badDocument("APPLICATION relationships must not declare foreign key "
                            + "constraints, referential actions or deferrability");
                }
                joinType = optionalEnum(joinType, "joinType", JOIN_TYPES);
            } else {
                if (joinType != null) {
                    throw badDocument("DATABASE relationships must not declare a joinType");
                }
                if (constraintName != null && constraintName.length() > 63) {
                    throw badDocument("constraintName must be at most 63 characters");
                }
                onDelete = optionalEnum(onDelete, "onDelete", REFERENTIAL_ACTIONS);
                onUpdate = optionalEnum(onUpdate, "onUpdate", REFERENTIAL_ACTIONS);
            }

            String sourceAlias = normalizeNullable(relationship.sourceAlias());
            if (sourceAlias != null && sourceAlias.length() > 40) {
                throw badDocument("sourceAlias must be at most 40 characters");
            }
            String targetAlias = normalizeNullable(relationship.targetAlias());
            if (targetAlias != null && targetAlias.length() > 40) {
                throw badDocument("targetAlias must be at most 40 characters");
            }

            relationships.add(new RelationshipDto(
                    relationshipId,
                    kind,
                    normalizeNullable(relationship.name()),
                    cardinality,
                    sourceTableId,
                    sourceColumnId,
                    targetTableId,
                    targetColumnId,
                    sourceAlias,
                    targetAlias,
                    joinType,
                    constraintName,
                    onDelete,
                    onUpdate,
                    deferrable,
                    normalizeNullable(relationship.description())));
        }
        return new ValidatedDocument(tables, relationships);
    }

    private void ensureIdsAvailable(ValidatedDocument document) {
        for (TableDto table : document.tables()) {
            if (tableRepository.existsById(table.id())) {
                throw badDocument("Table id is already in use: " + table.id());
            }
            for (ColumnDto column : table.columns()) {
                if (columnRepository.existsById(column.id())) {
                    throw badDocument("Column id is already in use: " + column.id());
                }
            }
        }
        for (RelationshipDto relationship : document.relationships()) {
            if (relationshipRepository.existsById(relationship.id())) {
                throw badDocument("Relationship id is already in use: " + relationship.id());
            }
        }
    }

    private CanvasStateDto normalizeCanvas(CanvasStateDto canvas) {
        ViewportDto viewport = canvas == null || canvas.viewport() == null
                ? DEFAULT_VIEWPORT : canvas.viewport();
        if (!Double.isFinite(viewport.x()) || !Double.isFinite(viewport.y())
                || !Double.isFinite(viewport.zoom())) {
            throw badDocument("Canvas viewport coordinates and zoom must be finite numbers");
        }
        List<String> selection = canvas == null || canvas.selection() == null
                ? List.of() : canvas.selection().stream().filter(Objects::nonNull).toList();
        Map<String, Object> extra = canvas == null ? Map.of() : canvas.extra();
        return new CanvasStateDto(viewport, selection, extra);
    }

    private DiagramDocumentDto toDocument(Diagram diagram) {
        List<DiagramTable> tables = tableRepository.findAllByDiagramIdOrderByNameAsc(diagram.getId());
        List<UUID> tableIds = tables.stream().map(DiagramTable::getId).toList();
        Map<UUID, List<DiagramColumn>> columnsByTable = new HashMap<>();
        if (!tableIds.isEmpty()) {
            for (DiagramColumn column : columnRepository.findAllByTableIdIn(tableIds)) {
                columnsByTable.computeIfAbsent(column.getTableId(), key -> new ArrayList<>())
                        .add(column);
            }
        }

        List<TableDto> tableDtos = new ArrayList<>();
        for (DiagramTable table : tables) {
            List<DiagramColumn> columns =
                    columnsByTable.getOrDefault(table.getId(), new ArrayList<>());
            columns.sort(Comparator.comparingInt(DiagramColumn::getOrdinal));
            tableDtos.add(new TableDto(
                    table.getId(),
                    table.getName(),
                    table.getDescription(),
                    table.getPosX(),
                    table.getPosY(),
                    table.getWidth(),
                    table.getHeight(),
                    table.getFillColor(),
                    columns.stream().map(this::toColumnDto).toList()));
        }

        List<Relationship> relationships =
                relationshipRepository.findAllByDiagramIdOrderByKindAscNameAsc(diagram.getId());
        List<UUID> relationshipIds = relationships.stream().map(Relationship::getId).toList();
        Map<UUID, List<RelationshipColumn>> pairsByRelationship = new HashMap<>();
        if (!relationshipIds.isEmpty()) {
            for (RelationshipColumn pair
                    : relationshipColumnRepository.findAllByRelationshipIdIn(relationshipIds)) {
                pairsByRelationship.computeIfAbsent(
                        pair.getRelationshipId(), key -> new ArrayList<>()).add(pair);
            }
        }
        List<RelationshipDto> relationshipDtos = new ArrayList<>();
        for (Relationship relationship : relationships) {
            List<RelationshipColumn> pairs =
                    pairsByRelationship.getOrDefault(relationship.getId(), List.of());
            RelationshipColumn first = pairs.stream()
                    .min(Comparator.comparingInt(RelationshipColumn::getOrdinal))
                    .orElse(null);
            relationshipDtos.add(new RelationshipDto(
                    relationship.getId(),
                    relationship.getKind(),
                    relationship.getName(),
                    relationship.getCardinality(),
                    relationship.getSourceTableId(),
                    first == null ? null : first.getSourceColumnId(),
                    relationship.getTargetTableId(),
                    first == null ? null : first.getTargetColumnId(),
                    relationship.getSourceAlias(),
                    relationship.getTargetAlias(),
                    relationship.getJoinType(),
                    relationship.getConstraintName(),
                    relationship.getOnDelete(),
                    relationship.getOnUpdate(),
                    relationship.isDeferrable(),
                    relationship.getDescription()));
        }

        return new DiagramDocumentDto(
                diagram.getId(),
                diagram.getProjectId(),
                diagram.getName(),
                diagram.getDescription(),
                diagram.getDatabaseType(),
                diagram.getRevision(),
                readCanvas(diagram.getCanvasState()),
                tableDtos,
                relationshipDtos);
    }

    private CanvasStateDto readCanvas(String json) {
        CanvasStateDto canvas = objectMapper.readValue(json, CanvasStateDto.class);
        if (canvas == null || canvas.viewport() == null) {
            return defaultCanvas();
        }
        return canvas.selection() == null
                ? new CanvasStateDto(canvas.viewport(), List.of(), canvas.extra()) : canvas;
    }

    private ColumnDto toColumnDto(DiagramColumn column) {
        Map<String, Object> typeArgs = objectMapper.readValue(
                column.getTypeArgs(), new TypeReference<Map<String, Object>>() {});
        return new ColumnDto(
                column.getId(),
                column.getName(),
                column.getDataType(),
                typeArgs,
                column.getOrdinal(),
                column.isPrimaryKey(),
                column.isNullable(),
                column.isUnique(),
                column.isIdentity(),
                column.getDefaultValue(),
                column.getComment());
    }

    private ProjectDto toProjectDto(Project project) {
        return new ProjectDto(
                project.getId(),
                project.getName(),
                project.getDescription(),
                project.getCreatedAt(),
                project.getUpdatedAt());
    }

    private DiagramSummaryDto toSummaryDto(Diagram diagram) {
        return new DiagramSummaryDto(
                diagram.getId(),
                diagram.getProjectId(),
                diagram.getName(),
                diagram.getDescription(),
                diagram.getDatabaseType(),
                diagram.getRevision(),
                diagram.getUpdatedAt());
    }

    private String writeJson(Object value) {
        return objectMapper.writeValueAsString(value);
    }

    private static CanvasStateDto defaultCanvas() {
        return new CanvasStateDto(DEFAULT_VIEWPORT, List.of());
    }

    private static String databaseType(String raw) {
        if (raw == null || raw.isBlank()) {
            return "POSTGRESQL";
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        if (!DATABASE_TYPES.contains(normalized)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_DATABASE_TYPE",
                    "databaseType must be POSTGRESQL or MYSQL");
        }
        return normalized;
    }

    private static String requireEnum(String raw, String field, Set<String> allowed) {
        String value = requireText(raw, field, 32).toUpperCase(Locale.ROOT);
        if (!allowed.contains(value)) {
            throw badDocument(field + " must be one of " + allowed);
        }
        return value;
    }

    private static String optionalEnum(String raw, String field, Set<String> allowed) {
        String value = normalizeNullable(raw);
        if (value == null) {
            return null;
        }
        value = value.toUpperCase(Locale.ROOT);
        if (!allowed.contains(value)) {
            throw badDocument(field + " must be one of " + allowed);
        }
        return value;
    }

    private static String requireText(String value, String field, int maxLength) {
        if (value == null || value.isBlank()) {
            throw badDocument(field + " must not be blank");
        }
        String trimmed = value.trim();
        if (trimmed.length() > maxLength) {
            throw badDocument(field + " must be at most " + maxLength + " characters");
        }
        return trimmed;
    }

    private static UUID requireId(UUID value, String field) {
        if (value == null) {
            throw badDocument(field + " must not be null");
        }
        return value;
    }

    private static void requireKnownTable(UUID tableId, Collection<UUID> tableIds, String field) {
        if (!tableIds.contains(tableId)) {
            throw badDocument(field + " references a table that is not in the document: "
                    + tableId);
        }
    }

    private static void requireColumnInTable(UUID columnId, UUID tableId,
                                             Map<UUID, UUID> columnToTable, String field) {
        UUID actualTableId = columnToTable.get(columnId);
        if (actualTableId == null) {
            throw badDocument(field + " references a column that is not in the document: "
                    + columnId);
        }
        if (!actualTableId.equals(tableId)) {
            throw badDocument(field + " belongs to a different table than its table reference");
        }
    }

    private static String normalizeNullable(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }

    private static ApiException badDocument(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_DIAGRAM_DOCUMENT", message);
    }

    private static ApiException nameConflict(String message) {
        return new ApiException(HttpStatus.CONFLICT, "NAME_IN_USE", message);
    }

    private static ApiException notFound(String message) {
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", message);
    }

    private record ValidatedDocument(List<TableDto> tables, List<RelationshipDto> relationships) {
    }
}
