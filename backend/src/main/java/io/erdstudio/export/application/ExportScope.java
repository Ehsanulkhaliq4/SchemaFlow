package io.erdstudio.export.application;

import io.erdstudio.export.application.dto.ExportRequest;
import io.erdstudio.export.application.model.ExportIssue;
import io.erdstudio.export.application.model.ExportModel;
import io.erdstudio.export.application.model.ExportRelationshipModel;
import io.erdstudio.export.application.model.ExportTableModel;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Component;

/** Applies the UI's service/entity filters to the normalized export model. */
@Component
public class ExportScope {

    public ExportModel apply(ExportModel model, ExportRequest request, List<ExportIssue> issues) {
        Set<String> serviceIds = new HashSet<>(request.safeServiceIds());
        Set<String> tableIds = new HashSet<>(request.safeTableIds());
        boolean allServices = serviceIds.isEmpty();
        boolean allTables = tableIds.isEmpty();

        List<ExportTableModel> tables = model.tables().stream()
                .filter(table -> allServices || serviceIds.contains(table.serviceId()))
                .filter(table -> allTables || tableIds.contains(table.id().toString()))
                .toList();
        Set<java.util.UUID> includedTableIds = tables.stream()
                .map(ExportTableModel::id)
                .collect(java.util.stream.Collectors.toSet());
        List<ExportRelationshipModel> relationships = model.relationships().stream()
                .filter(relationship -> includedTableIds.contains(relationship.sourceTableId())
                        && includedTableIds.contains(relationship.targetTableId()))
                .toList();
        List<io.erdstudio.export.application.model.ExportServiceInfo> services = model.services()
                .stream()
                .filter(service -> allServices || serviceIds.contains(service.id()))
                .toList();
        if (allTables && !allServices && tables.isEmpty()) {
            issues.add(ExportIssue.warning("EMPTY_SCOPE",
                    "No entities matched the selected services"));
        } else if (!allTables && tables.isEmpty()) {
            issues.add(ExportIssue.warning("EMPTY_SCOPE",
                    "No entities matched the selected tables"));
        }
        return new ExportModel(services, tables, relationships);
    }
}
