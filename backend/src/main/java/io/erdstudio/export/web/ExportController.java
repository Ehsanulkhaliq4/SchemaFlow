package io.erdstudio.export.web;

import io.erdstudio.export.application.ExportFacade;
import io.erdstudio.export.application.dto.ExcelPreviewResponse;
import io.erdstudio.export.application.dto.ExportRequest;
import io.erdstudio.export.application.dto.ExportValidationResponse;
import io.erdstudio.export.application.dto.SqlPreviewResponse;
import io.erdstudio.shared.api.ApiResponse;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** REST endpoints for workbook/SQL preview, validation and binary downloads. */
@RestController
@RequestMapping("/api/v1/export")
public class ExportController {

    private static final String XLSX_TYPE =
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private final ExportFacade facade;

    public ExportController(ExportFacade facade) {
        this.facade = facade;
    }

    @PostMapping("/validate")
    public ApiResponse<ExportValidationResponse> validate(
            @Valid @RequestBody ExportRequest request) {
        return ApiResponse.ok(facade.validate(request));
    }

    @PostMapping("/excel/preview")
    public ApiResponse<ExcelPreviewResponse> previewExcel(
            @Valid @RequestBody ExportRequest request) {
        return ApiResponse.ok(facade.previewExcel(request));
    }

    @PostMapping(value = "/excel", produces = XLSX_TYPE)
    public ResponseEntity<byte[]> exportExcel(@Valid @RequestBody ExportRequest request) {
        return attachment(
                facade.exportExcel(request),
                XLSX_TYPE,
                safeName(request.document().name()) + "-db-design.xlsx");
    }

    @PostMapping("/sql/preview")
    public ApiResponse<SqlPreviewResponse> previewSql(
            @Valid @RequestBody ExportRequest request) {
        return ApiResponse.ok(facade.previewSql(request));
    }

    @PostMapping(value = "/sql", produces = MediaType.TEXT_PLAIN_VALUE)
    public ResponseEntity<byte[]> exportSql(@Valid @RequestBody ExportRequest request) {
        ExportFacade.BinaryDownload file = facade.exportSql(request);
        return attachment(file.bytes(), MediaType.TEXT_PLAIN_VALUE, file.fileName());
    }

    @PostMapping(value = "/sql/zip", produces = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ResponseEntity<byte[]> exportSqlZip(@Valid @RequestBody ExportRequest request) {
        return attachment(
                facade.exportSqlZip(request),
                MediaType.APPLICATION_OCTET_STREAM_VALUE,
                safeName(request.document().name()) + "-sql.zip");
    }

    private static ResponseEntity<byte[]> attachment(byte[] bytes, String type, String fileName) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + fileName + "\"")
                .contentType(MediaType.parseMediaType(type))
                .contentLength(bytes.length)
                .body(bytes);
    }

    private static String safeName(String name) {
        if (name == null || name.isBlank()) {
            return "diagram";
        }
        String cleaned = new String(name.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8)
                .replaceAll("[^A-Za-z0-9._-]+", "-")
                .replaceAll("(^-|-$)", "");
        return cleaned.isBlank() ? "diagram" : cleaned;
    }
}
