package io.erdstudio.export.application;

import io.erdstudio.diagram.application.dto.ColumnDto;
import io.erdstudio.diagram.application.dto.DiagramDocumentDto;
import io.erdstudio.diagram.application.dto.RelationshipDto;
import io.erdstudio.diagram.application.dto.TableDto;
import io.erdstudio.export.application.dto.ExportRequest;
import io.erdstudio.export.application.model.ExportColumnModel;
import io.erdstudio.export.application.model.ExportIssue;
import io.erdstudio.export.application.model.ExportModel;
import io.erdstudio.export.application.model.ExportRelationshipModel;
import io.erdstudio.export.application.model.ExportServiceInfo;
import io.erdstudio.export.application.model.ExportTableModel;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Projects the canonical diagram document into the shared export read model. */
@Component
public class ExportModelFactory {

    private static final String DEFAULT_SERVICE_ID = "default";
    private static final Set<String> SERVICE_KEYS = Set.of(
            "id", "name", "color", "icon", "type", "description", "database",
            "databaseName", "sheet", "worksheet", "file", "filename", "collapsed",
            "x", "y", "width", "height", "tableids", "metadata");
    private static final Set<String> TABLE_KEYS = Set.of(
            "serviceid", "service", "icon", "color", "collapsed", "comment",
            "description", "sheet", "worksheet", "requirement", "requirementtype", "metadata",
            "domain", "group", "subgroup", "type", "tabletype");
    private static final Set<String> COLUMN_KEYS = Set.of(
            "foreignkey", "comment", "metadata", "keys", "key", "keytype",
            "referencescolumn", "referencestable", "samplevalue", "samplevalues");
    private static final Set<String> NESTED_VALUE_KEYS = Set.of(
            "icon", "color", "collapsed", "comment", "description", "requirement",
            "requirementtype", "default", "index", "indexed", "constraint", "constraints",
            "fk", "pk", "unique", "name", "join", "jointype", "cardinality", "ondelete",
            "onupdate", "deferrable", "sheet", "worksheet", "serviceid",
            "domain", "group", "subgroup", "type", "tabletype", "keys", "key",
            "keytype", "referencescolumn", "referencestable", "samplevalue", "samplevalues");

    /** Builds the model and records metadata that cannot be represented in either target. */
    public ExportModel build(DiagramDocumentDto document, ExportRequest request, List<ExportIssue> issues) {
        Map<String, Object> extra = document.canvas() == null
                ? Map.of() : document.canvas().extra();
        Map<String, Map<String, Object>> tableMeta = mapOfMaps(extra.get("tableMeta"));
        Map<String, Map<String, Object>> columnMeta = mapOfMaps(extra.get("columnMeta"));
        Map<String, Map<String, Object>> relationshipMeta = mapOfMaps(extra.get("relationshipMeta"));

        Set<String> usedSheets = new HashSet<>();
        List<ExportServiceInfo> services = buildServices(extra, issues, usedSheets);
        boolean needsDefault = nullSafe(document.tables()).stream().anyMatch(table -> {
            String serviceId = metaString(
                    tableMeta.getOrDefault(table.id().toString(), Map.of()),
                    "serviceId", "service", "database");
            return serviceId == null || services.stream().noneMatch(service ->
                    service.id().equals(serviceId)
                            || service.name().equalsIgnoreCase(serviceId)
                            || service.databaseName().equalsIgnoreCase(serviceId));
        });
        if (needsDefault && services.stream().noneMatch(service -> service.id().equals(DEFAULT_SERVICE_ID))) {
            String sheetName = ExcelTemplate.generatedSheetName("Unassigned", usedSheets);
            usedSheets.add(sheetName);
            services.add(new ExportServiceInfo(
                    DEFAULT_SERVICE_ID, "Unassigned", "default", "default.sql",
                    sheetName, false, "Tables not assigned to a service", Map.of()));
        }

        List<ExportTableModel> tables = new ArrayList<>();
        for (TableDto table : nullSafe(document.tables())) {
            Map<String, Object> meta = tableMeta.getOrDefault(table.id().toString(), Map.of());
            String rawService = metaString(meta, "serviceId", "service", "database");
            ExportServiceInfo service = resolveService(rawService, services);
            String serviceId = service == null ? DEFAULT_SERVICE_ID : service.id();
            String serviceName = service == null ? "Unassigned" : service.name();
            List<ExportColumnModel> columns = new ArrayList<>();
            for (ColumnDto column : nullSafe(table.columns())) {
                Map<String, Object> colMeta = columnMeta.getOrDefault(
                        column.id().toString(), Map.of());
                columns.add(new ExportColumnModel(
                        column.id(),
                        column.name(),
                        column.dataType(),
                        column.typeArgs() == null ? Map.of() : column.typeArgs(),
                        column.ordinal(),
                        column.primaryKey(),
                        column.nullable(),
                        column.unique() || column.primaryKey(),
                        column.identity(),
                        column.defaultValue(),
                        column.comment(),
                        new LinkedHashMap<>(colMeta),
                        null,
                        null,
                        null));
                reportUnmapped(
                        issues,
                        "COLUMN_METADATA",
                        column.name() + " in " + table.name(),
                        colMeta,
                        COLUMN_KEYS);
                reportUnmapped(issues, "COLUMN_VALUE", column.name() + " in " + table.name(),
                        ExcelTemplate.objectMap(colMeta.get("metadata")), NESTED_VALUE_KEYS);
            }
            tables.add(new ExportTableModel(
                    table.id(),
                    table.name(),
                    serviceId,
                    serviceName,
                    table.description(),
                    columns,
                    new LinkedHashMap<>(meta)));
            reportUnmapped(issues, "TABLE_METADATA", table.name(), meta, TABLE_KEYS);
            reportUnmapped(issues, "TABLE_VALUE", table.name(),
                    ExcelTemplate.objectMap(meta.get("metadata")), NESTED_VALUE_KEYS);
        }

        List<ExportRelationshipModel> relationships = new ArrayList<>();
        for (RelationshipDto relationship : nullSafe(document.relationships())) {
            Map<String, Object> meta = relationshipMeta.getOrDefault(
                    relationship.id().toString(), Map.of());
            reportUnmapped(issues, "RELATIONSHIP_VALUE", safeName(relationship.name()),
                    new LinkedHashMap<>(meta), NESTED_VALUE_KEYS);
            relationships.add(new ExportRelationshipModel(
                    relationship.id(),
                    relationship.kind(),
                    relationship.name(),
                    relationship.cardinality(),
                    relationship.sourceTableId(),
                    relationship.sourceColumnId(),
                    relationship.targetTableId(),
                    relationship.targetColumnId(),
                    relationship.joinType(),
                    relationship.constraintName(),
                    relationship.onDelete(),
                    relationship.onUpdate(),
                    relationship.deferrable(),
                    relationship.description(),
                    new LinkedHashMap<>(meta)));
        }

        Map<UUID, ExportTableModel> tablesById = new LinkedHashMap<>();
        tables.forEach(table -> tablesById.put(table.id(), table));
        Map<UUID, FkTarget> foreignKeys = new LinkedHashMap<>();
        for (ExportRelationshipModel relationship : relationships) {
            if (!relationship.isDatabase()
                    || relationship.sourceColumnId() == null
                    || relationship.targetColumnId() == null) {
                continue;
            }
            ExportTableModel target = tablesById.get(relationship.targetTableId());
            if (target == null) {
                continue;
            }
            String targetColumn = target.columns().stream()
                    .filter(column -> column.id().equals(relationship.targetColumnId()))
                    .map(ExportColumnModel::name)
                    .findFirst()
                    .orElse(null);
            foreignKeys.putIfAbsent(relationship.sourceColumnId(), new FkTarget(
                    target.id(), target.name(), targetColumn));
        }

        List<ExportTableModel> annotated = new ArrayList<>();
        for (ExportTableModel table : tables) {
            List<ExportColumnModel> columns = new ArrayList<>();
            for (ExportColumnModel column : table.columns()) {
                FkTarget target = foreignKeys.get(column.id());
                columns.add(new ExportColumnModel(
                        column.id(), column.name(), column.dataType(), column.typeArgs(),
                        column.ordinal(), column.primaryKey(), column.nullable(), column.unique(),
                        column.identity(), column.defaultValue(), column.comment(), column.metadata(),
                        target == null ? null : target.tableId(),
                        target == null ? null : target.tableName(),
                        target == null ? null : target.columnName()));
            }
            annotated.add(new ExportTableModel(
                    table.id(), table.name(), table.serviceId(), table.serviceName(),
                    table.description(), columns, table.metadata()));
        }
        return new ExportModel(services, annotated, relationships);
    }

    private List<ExportServiceInfo> buildServices(
            Map<String, Object> extra,
            List<ExportIssue> issues,
            Set<String> usedSheets) {
        List<ExportServiceInfo> services = new ArrayList<>();
        for (Object raw : list(extra.get("services"))) {
            Map<String, Object> map = ExcelTemplate.objectMap(raw);
            String id = string(map.get("id"));
            if (id == null || id.isBlank()) {
                continue;
            }
            String name = string(map.get("name"));
            if (name == null || name.isBlank()) {
                name = id;
            }
            String database = firstString(map, "database", "databaseName", "db");
            if (database == null || database.isBlank()) {
                database = name;
            }
            String fileHint = firstString(map, "file", "filename", "sqlFile");
            String fileName = fileHint == null || fileHint.isBlank()
                    ? ExcelTemplate.fileName(database)
                    : (fileHint.toLowerCase(Locale.ROOT).endsWith(".sql")
                            ? fileHint : fileHint + ".sql");
            String sheet = resolveSheet(name, issues, usedSheets);
            services.add(new ExportServiceInfo(
                    id, name, database, fileName, sheet,
                    !ExcelTemplate.contains(sheet),
                    firstString(map, "description"),
                    new LinkedHashMap<>(map)));
            reportUnmapped(issues, "SERVICE_METADATA", name, map, SERVICE_KEYS);
        }
        return services;
    }

    private String resolveSheet(
            String serviceName, List<ExportIssue> issues, Set<String> usedSheets) {
        boolean collision = ExcelTemplate.containsIgnoreCase(usedSheets,
                ExcelTemplate.worksheetBaseName(serviceName));
        String base = ExcelTemplate.worksheetBaseName(serviceName);
        String created = ExcelTemplate.generatedSheetName(serviceName, usedSheets);
        usedSheets.add(created);
        if (!base.equals(serviceName.trim())) {
            issues.add(ExportIssue.warning("SHEET_NAME_SANITIZED",
                    "Service '" + serviceName + "' uses valid worksheet name '" + created + "'"));
        } else if (collision) {
            issues.add(ExportIssue.warning("SHEET_NAME_COLLISION",
                    "Service '" + serviceName + "' uses unique worksheet name '" + created + "'"));
        }
        return created;
    }

    private ExportServiceInfo resolveService(String rawService, List<ExportServiceInfo> services) {
        if (rawService == null || rawService.isBlank()) {
            return services.stream()
                    .filter(service -> DEFAULT_SERVICE_ID.equals(service.id()))
                    .findFirst()
                    .orElse(null);
        }
        return services.stream()
                .filter(service -> service.id().equals(rawService)
                        || service.name().equalsIgnoreCase(rawService)
                        || service.databaseName().equalsIgnoreCase(rawService))
                .findFirst()
                .orElse(null);
    }

    private void reportUnmapped(
            List<ExportIssue> issues,
            String code,
            String subject,
            Map<String, Object> metadata,
            Set<String> recognized) {
        List<String> unmapped = metadata.keySet().stream()
                .filter(key -> !recognized.contains(key.toLowerCase(Locale.ROOT)))
                .sorted()
                .toList();
        if (!unmapped.isEmpty()) {
            issues.add(ExportIssue.warning(code,
                    "Preserved unmapped metadata on " + subject + ": "
                            + String.join(", ", unmapped)));
        }
    }

    private static String string(Object value) {
        return value == null || value.toString().isBlank() ? null : value.toString();
    }

    private static String metaString(Map<String, Object> map, String... keys) {
        for (String key : keys) {
            Object value = map.get(key);
            if (value != null && !value.toString().isBlank()) {
                return value.toString();
            }
        }
        return null;
    }

    private static String firstString(Map<String, Object> map, String... keys) {
        return metaString(map, keys);
    }

    private static List<?> list(Object value) {
        return value instanceof List<?> items ? items : List.of();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Map<String, Object>> mapOfMaps(Object value) {
        if (!(value instanceof Map<?, ?> map)) {
            return Map.of();
        }
        Map<String, Map<String, Object>> result = new LinkedHashMap<>();
        map.forEach((key, item) -> {
            if (key != null && item instanceof Map<?, ?> inner) {
                result.put(key.toString(), (Map<String, Object>) inner);
            }
        });
        return result;
    }

    private static String safeName(String value) {
        return value == null || value.isBlank() ? "relationship" : value;
    }

    private static <T> List<T> nullSafe(List<T> list) {
        return list == null ? List.of() : list;
    }

    private record FkTarget(UUID tableId, String tableName, String columnName) {
    }
}
