package io.erdstudio.export.application;

import io.erdstudio.export.application.model.ExportColumnModel;
import io.erdstudio.export.application.model.ExportIssue;
import io.erdstudio.export.application.model.ExportModel;
import io.erdstudio.export.application.model.ExportRelationshipModel;
import io.erdstudio.export.application.model.ExportTableModel;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Validates the export model before any workbook or SQL script is generated. */
@Component
public class ExportValidator {

    /** Adds errors/warnings to the supplied list and leaves the model untouched. */
    public void validate(ExportModel model, List<ExportIssue> issues) {
        Map<UUID, ExportTableModel> tablesById = new java.util.LinkedHashMap<>();
        for (ExportTableModel table : model.tables()) {
            tablesById.put(table.id(), table);
            if (table.name() == null || table.name().isBlank()) {
                issues.add(ExportIssue.error("TABLE_NAME_REQUIRED",
                        "A table has no entity name"));
            }
            Set<String> columns = new HashSet<>();
            boolean hasPrimaryKey = false;
            for (ExportColumnModel column : table.columns()) {
                if (column.name() == null || column.name().isBlank()) {
                    issues.add(ExportIssue.error("COLUMN_NAME_REQUIRED",
                            "Table " + safe(table.name()) + " has a column with no name"));
                } else if (!columns.add(column.name().toLowerCase(Locale.ROOT))) {
                    issues.add(ExportIssue.error("DUPLICATE_COLUMN",
                            "Table " + safe(table.name()) + " declares column '"
                                    + column.name() + "' more than once"));
                }
                hasPrimaryKey |= column.primaryKey();
            }
            if (!hasPrimaryKey && !table.columns().isEmpty()) {
                issues.add(ExportIssue.warning("PRIMARY_KEY_MISSING",
                        "Table " + safe(table.name()) + " has no primary key"));
            }
        }

        Map<String, Set<String>> namesByService = new java.util.HashMap<>();
        for (ExportTableModel table : model.tables()) {
            String service = table.serviceId() == null ? "default" : table.serviceId();
            if (!namesByService.computeIfAbsent(service, key -> new HashSet<>())
                    .add(safe(table.name()).toLowerCase(Locale.ROOT))) {
                issues.add(ExportIssue.error("DUPLICATE_TABLE",
                        "Entity '" + safe(table.name()) + "' is declared more than once in "
                                + safe(table.serviceName())));
            }
        }

        for (ExportRelationshipModel relationship : model.relationships()) {
            ExportTableModel source = tablesById.get(relationship.sourceTableId());
            ExportTableModel target = tablesById.get(relationship.targetTableId());
            if (source == null || target == null) {
                issues.add(ExportIssue.error("MISSING_REFERENCED_ENTITY",
                        "Relationship " + safe(relationship.name())
                                + " refers to an entity that is not in the document"));
                continue;
            }
            if (findColumn(source, relationship.sourceColumnId()) == null
                    || findColumn(target, relationship.targetColumnId()) == null) {
                issues.add(ExportIssue.error("MISSING_REFERENCED_COLUMN",
                        "Relationship " + safe(relationship.name())
                                + " refers to a column that is not in the document"));
            }
            if (relationship.isDatabase()
                    && !sameService(source.serviceId(), target.serviceId())) {
                issues.add(ExportIssue.warning("CROSS_DATABASE_FK_SKIPPED",
                        "Database relationship " + safe(source.name()) + "."
                                + safe(columnName(source, relationship.sourceColumnId()))
                                + " -> " + safe(target.name()) + "."
                                + safe(columnName(target, relationship.targetColumnId()))
                                + " crosses service databases; no physical FK will be generated"));
            }
        }
    }

    private static ExportColumnModel findColumn(ExportTableModel table, UUID columnId) {
        return table.columns().stream()
                .filter(column -> column.id().equals(columnId))
                .findFirst()
                .orElse(null);
    }

    private static String columnName(ExportTableModel table, UUID columnId) {
        ExportColumnModel column = findColumn(table, columnId);
        return column == null ? null : column.name();
    }

    private static boolean sameService(String left, String right) {
        return left == null ? right == null : left.equals(right);
    }

    private static String safe(String value) {
        return value == null ? "(unnamed)" : value;
    }
}
