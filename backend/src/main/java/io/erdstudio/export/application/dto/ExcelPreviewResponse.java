package io.erdstudio.export.application.dto;

import io.erdstudio.export.application.model.ExportIssue;
import java.util.List;

/** Workbook mapping preview shown before the .xlsx download. */
public record ExcelPreviewResponse(
        String templateName,
        List<ExcelSheetDto> sheets,
        List<ExportIssue> issues,
        int mappedTables,
        int mappedColumns,
        int worksheetCount,
        int serviceCount,
        int unassignedTableCount) {
}
