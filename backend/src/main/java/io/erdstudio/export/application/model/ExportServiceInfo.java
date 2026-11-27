package io.erdstudio.export.application.model;

import java.util.Map;

/** A service/database extracted from the canonical canvas state. */
public record ExportServiceInfo(
        String id,
        String name,
        String databaseName,
        String fileName,
        String sheetName,
        boolean generatedSheet,
        String description,
        Map<String, Object> metadata) {
}
