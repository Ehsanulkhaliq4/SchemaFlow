package io.erdstudio.export.application.model;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** A table projected from the canonical document for export generation. */
public record ExportTableModel(
        UUID id,
        String name,
        String serviceId,
        String serviceName,
        String description,
        List<ExportColumnModel> columns,
        Map<String, Object> metadata) {
}
