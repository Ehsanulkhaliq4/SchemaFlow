package io.erdstudio.export.web;

import io.erdstudio.export.application.ExportFacade;
import io.erdstudio.export.application.dto.ExcelPreviewResponse;
import io.erdstudio.export.application.dto.ExportRequest;
import io.erdstudio.export.application.dto.ExportValidationResponse;
import io.erdstudio.export.application.dto.SqlPreviewResponse;
import io.erdstudio.shared.api.ApiException;
import io.erdstudio.shared.api.ApiResponse;
import jakarta.validation.Valid;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** REST endpoints for workbook/SQL preview, validation and binary downloads. */
@RestController
@RequestMapping("/api/v1/export")
public class ExportController {

    private static final long MAX_TEMPLATE_BYTES = 10L * 1024 * 1024;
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

    @PostMapping(value = "/excel/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<ExcelPreviewResponse> previewExcelWithTemplate(
            @Valid @RequestPart("request") ExportRequest request,
            @RequestPart("template") MultipartFile template) {
        return ApiResponse.ok(facade.previewExcel(
                request, templateBytes(template), templateName(template)));
    }

    @PostMapping(value = "/excel", produces = XLSX_TYPE)
    public ResponseEntity<byte[]> exportExcel(@Valid @RequestBody ExportRequest request) {
        return attachment(
                facade.exportExcel(request),
                XLSX_TYPE,
                safeName(request.document().name()) + "-db-design.xlsx");
    }

    @PostMapping(
            value = "/excel",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE,
            produces = XLSX_TYPE)
    public ResponseEntity<byte[]> exportExcelWithTemplate(
            @Valid @RequestPart("request") ExportRequest request,
            @RequestPart("template") MultipartFile template) {
        return attachment(
                facade.exportExcel(request, templateBytes(template)),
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

    private static byte[] templateBytes(MultipartFile template) {
        if (template.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "EMPTY_TEMPLATE", "The uploaded Excel template is empty");
        }
        if (template.getSize() > MAX_TEMPLATE_BYTES) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "TEMPLATE_TOO_LARGE", "The Excel template must be 10 MB or smaller");
        }
        if (!templateName(template).toLowerCase(java.util.Locale.ROOT).endsWith(".xlsx")) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "INVALID_TEMPLATE_TYPE", "The template must be an .xlsx file");
        }
        try {
            return template.getBytes();
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to read the uploaded Excel template", exception);
        }
    }

    private static String templateName(MultipartFile template) {
        String original = template.getOriginalFilename();
        return original == null ? "template.xlsx" : original;
    }
}
