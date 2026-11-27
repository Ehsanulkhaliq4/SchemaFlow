package io.erdstudio.export.application.model;

import java.util.List;

/** Normalized read model shared by Excel, SQL and preview generators. */
public record ExportModel(
        List<ExportServiceInfo> services,
        List<ExportTableModel> tables,
        List<ExportRelationshipModel> relationships) {

    public ExportServiceInfo service(String id) {
        return services.stream()
                .filter(service -> service.id().equals(id))
                .findFirst()
                .orElse(null);
    }
}
