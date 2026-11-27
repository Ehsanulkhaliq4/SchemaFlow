package io.erdstudio.export.application;

import io.erdstudio.export.application.dto.ExcelPreviewResponse;
import io.erdstudio.export.application.dto.ExcelSheetDto;
import io.erdstudio.export.application.model.ExportColumnModel;
import io.erdstudio.export.application.model.ExportIssue;
import io.erdstudio.export.application.model.ExportModel;
import io.erdstudio.export.application.model.ExportServiceInfo;
import io.erdstudio.export.application.model.ExportTableModel;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Component;

/** Generates the CMS-DB-Design.xlsx workbook from the canonical export model. */
@Component
public class ExcelExportService {

    private static final Map<String, String> HEADER_KEYS = Map.of(
            "serial", "S.No",
            "attributes", "Attributes",
            "type", "Type",
            "constraints", "Constraints",
            "entity", "Entity",
            "refEntity", "Ref Entity",
            "serviceName", "Service Name",
            "remarks", "Value/Remarks",
            "requirement", "Requirement Type");

    /** Preview worksheet names, headers and entity mappings without generating a file. */
    public ExcelPreviewResponse preview(ExportModel scoped, List<ExportIssue> issues) {
        try (InputStream stream = templateStream(); XSSFWorkbook workbook = new XSSFWorkbook(stream)) {
            Map<String, List<ExportTableModel>> grouped = groupTables(scoped, issues);
            cloneGeneratedSheets(workbook, grouped);
            List<ExcelSheetDto> sheets = new ArrayList<>();
            for (int index = 0; index < workbook.getNumberOfSheets(); index++) {
                String sheetName = workbook.getSheetName(index);
                Sheet sheet = workbook.getSheet(sheetName);
                sheets.add(toSheetDto(sheetName, headerMap(sheet), grouped.getOrDefault(sheetName, List.of())));
            }
            for (Map.Entry<String, List<ExportTableModel>> entry : grouped.entrySet()) {
                if (ExcelTemplate.contains(entry.getKey())) {
                    continue;
                }
                Sheet clone = workbook.getSheet(entry.getKey());
                sheets.add(toSheetDto(entry.getKey(), headerMap(clone), entry.getValue()));
            }
            int columns = grouped.values().stream()
                    .flatMap(tables -> tables.stream())
                    .mapToInt(table -> table.columns().size())
                    .sum();
            return new ExcelPreviewResponse(
                    ExcelTemplate.TEMPLATE_NAME,
                    sheets,
                    issues,
                    grouped.values().stream().mapToInt(List::size).sum(),
                    columns);
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to read the Excel template", exception);
        }
    }

    /** Writes a workbook by loading the uploaded template and replacing only its data rows. */
    public byte[] generate(ExportModel scoped, List<ExportIssue> issues) {
        try (InputStream stream = templateStream(); XSSFWorkbook workbook = new XSSFWorkbook(stream);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            Map<String, List<ExportTableModel>> grouped = groupTables(scoped, issues);

            cloneGeneratedSheets(workbook, grouped);

            Map<String, SheetTemplate> templates = new HashMap<>();
            Map<String, Map<String, Integer>> headers = new LinkedHashMap<>();
            for (int index = 0; index < workbook.getNumberOfSheets(); index++) {
                String sheetName = workbook.getSheetName(index);
                Sheet sheet = workbook.getSheet(sheetName);
                headers.put(sheetName, headerMap(sheet));
                templates.put(sheetName, captureTemplate(sheet, headers.get(sheetName)));
                clearBody(sheet);
            }

            grouped.forEach((sheetName, tables) -> {
                Sheet sheet = workbook.getSheet(sheetName);
                if (sheet != null) {
                    writeRows(sheet, headers.get(sheetName), templates.get(sheetName), tables);
                }
            });
            workbook.write(output);
            return output.toByteArray();
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to generate the Excel workbook", exception);
        }
    }

    private Map<String, List<ExportTableModel>> groupTables(
            ExportModel scoped, List<ExportIssue> issues) {
        Map<String, ExportServiceInfo> serviceById = new LinkedHashMap<>();
        scoped.services().forEach(service -> serviceById.put(service.id(), service));
        Map<String, List<ExportTableModel>> grouped = new LinkedHashMap<>();
        for (String sheetName : ExcelTemplate.SHEET_NAMES) {
            grouped.put(sheetName, new ArrayList<>());
        }
        for (ExportTableModel table : scoped.tables()) {
            ExportServiceInfo service = serviceById.get(table.serviceId());
            String sheetName = service == null
                    ? ExcelTemplate.SHEET_NAMES.get(1) : service.sheetName();
            if (!grouped.containsKey(sheetName)) {
                grouped.put(sheetName, new ArrayList<>());
            }
            grouped.get(sheetName).add(table);
        }
        grouped.forEach((sheet, tables) -> tables.sort(Comparator
                .comparing(ExportTableModel::name, Comparator.nullsLast(String::compareToIgnoreCase))));
        return grouped;
    }

    private ExcelSheetDto toSheetDto(
            String sheetName, Map<String, Integer> headers, List<ExportTableModel> tables) {
        List<String> headerNames = headerNames(headers);
        return new ExcelSheetDto(
                sheetName,
                headerNames,
                tables.stream().map(table -> safe(table.name())).toList(),
                !ExcelTemplate.contains(sheetName),
                tables.stream().mapToInt(table -> table.columns().size()).sum());
    }

    private List<String> headerNames(Map<String, Integer> headers) {
        List<String> names = new ArrayList<>();
        headers.entrySet().stream()
                .sorted(Map.Entry.comparingByValue())
                .forEach(entry -> names.add(HEADER_KEYS.getOrDefault(entry.getKey(), entry.getKey())));
        return names;
    }

    private Map<String, Integer> headerMap(Sheet sheet) {
        Map<String, Integer> result = new LinkedHashMap<>();
        Row row = sheet.getRow(0);
        if (row == null) {
            return result;
        }
        result.put("serial", 0);
        for (Cell cell : row) {
            String value = cell.getStringCellValue().trim().toLowerCase(Locale.ROOT);
            String key = switch (value) {
                case "s.no", "s.no.", "no", "t", "f" -> "serial";
                case "attributes", "attribute" -> "attributes";
                case "type" -> "type";
                case "constraints", "constraint" -> "constraints";
                case "entity", "entities" -> "entity";
                case "ref entity", "reference entity" -> "refEntity";
                case "service name", "service" -> "serviceName";
                case "value/remarks", "remarks", "value" -> "remarks";
                case "requirement type", "requirement" -> "requirement";
                default -> null;
            };
            if (key != null) {
                result.put(key, cell.getColumnIndex());
            }
        }
        return result;
    }

    private SheetTemplate captureTemplate(Sheet sheet, Map<String, Integer> headers) {
        Map<String, CellStyle> normal = new HashMap<>();
        Map<String, CellStyle> primary = new HashMap<>();
        Map<String, CellStyle> foreign = new HashMap<>();
        short height = sheet.getRow(1) != null ? sheet.getRow(1).getHeight()
                : sheet.getDefaultRowHeight();
        int last = Math.min(sheet.getLastRowNum(), 60);
        for (int index = 1; index <= last; index++) {
            Row row = sheet.getRow(index);
            if (row == null) {
                continue;
            }
            String type = text(row, headers.get("type")).toLowerCase(Locale.ROOT);
            String category = type.startsWith("pk") ? "primary"
                    : type.equals("fk") ? "foreign" : "normal";
            Map<String, CellStyle> target = switch (category) {
                case "primary" -> primary;
                case "foreign" -> foreign;
                default -> normal;
            };
            headers.forEach((key, column) -> {
                Cell cell = row.getCell(column);
                if (cell != null && !target.containsKey(key)) {
                    target.put(key, cell.getCellStyle());
                }
            });
            if (!normal.isEmpty() && !primary.isEmpty() && !foreign.isEmpty()) {
                break;
            }
        }
        headers.forEach((key, column) -> {
            Cell headerCell = sheet.getRow(0) == null ? null : sheet.getRow(0).getCell(column);
            if (headerCell != null) {
                normal.putIfAbsent(key, headerCell.getCellStyle());
                primary.putIfAbsent(key, headerCell.getCellStyle());
                foreign.putIfAbsent(key, headerCell.getCellStyle());
            }
        });
        return new SheetTemplate(normal, primary, foreign, height);
    }

    private void cloneGeneratedSheets(
            XSSFWorkbook workbook, Map<String, List<ExportTableModel>> grouped) {
        int templateCloneIndex = workbook.getSheetIndex("Ref Entities");
        for (String sheetName : grouped.keySet()) {
            if (!ExcelTemplate.contains(sheetName) && workbook.getSheet(sheetName) == null) {
                Sheet clone = workbook.cloneSheet(templateCloneIndex);
                workbook.setSheetName(workbook.getSheetIndex(clone), sheetName);
            }
        }
    }

    private void clearBody(Sheet sheet) {
        for (int index = sheet.getNumMergedRegions() - 1; index >= 0; index--) {
            sheet.removeMergedRegion(index);
        }
        for (int index = sheet.getLastRowNum(); index >= 1; index--) {
            Row row = sheet.getRow(index);
            if (row != null) {
                sheet.removeRow(row);
            }
        }
    }

    private void writeRows(
            Sheet sheet,
            Map<String, Integer> headers,
            SheetTemplate template,
            List<ExportTableModel> tables) {
        int rowIndex = 1;
        for (ExportTableModel table : tables) {
            if (table.columns().isEmpty()) {
                continue;
            }
            int start = rowIndex;
            int serial = 1;
            Map<String, Object> tableValues = nested(table.metadata());
            for (ExportColumnModel column : table.columns()) {
                Row row = sheet.createRow(rowIndex++);
                row.setHeight(template.height());
                String type = exportType(column);
                String category = type.startsWith("PK") ? "primary"
                        : type.equals("FK") ? "foreign" : "normal";
                Map<String, Object> columnValues = nested(column.metadata());
                List<String> remarks = new ArrayList<>();
                if (column.defaultValue() != null && !column.defaultValue().isBlank()) {
                    remarks.add("Default: " + column.defaultValue());
                }
                if (column.comment() != null && !column.comment().isBlank()) {
                    remarks.add("Comment: " + column.comment());
                }
                appendMetadata(remarks, column.metadata(), tableName(column));
                appendNestedMetadata(remarks, columnValues);
                String requirement = firstValue(columnValues, column.metadata(),
                        "requirement", "requirementType", "requirement_type");
                if (requirement == null) {
                    requirement = firstValue(tableValues, table.metadata(),
                            "requirement", "requirementType", "requirement_type");
                }
                Map<String, String> values = new LinkedHashMap<>();
                values.put("attributes", column.name());
                values.put("type", type);
                values.put("constraints", constraints(column, tableValues));
                values.put("entity", table.name());
                values.put("refEntity", column.foreignKeyTargetTableName());
                values.put("serviceName", serviceName(table));
                values.put("remarks", remarks.isEmpty() ? null : String.join(" | ", remarks));
                values.put("requirement", requirement);

                boolean firstRowOfTable = rowIndex - 1 == start;
                int serialValue = serial;
                headers.forEach((key, cellIndex) -> {
                    Cell cell = row.createCell(cellIndex);
                    cell.setCellStyle(template.style(key, category));
                    String value = values.get(key);
                    if ("serial".equals(key)) {
                        if (firstRowOfTable) {
                            cell.setCellValue(serialValue);
                        }
                    } else if (value != null && !value.isBlank()) {
                        cell.setCellValue(value);
                    }
                });
                if (firstRowOfTable) {
                    serial++;
                }
            }
            if (rowIndex - 1 > start) {
                sheet.addMergedRegion(new org.apache.poi.ss.util.CellRangeAddress(
                        start, rowIndex - 1, 0, 0));
            }
        }
    }

    private String exportType(ExportColumnModel column) {
        if (column.primaryKey() && column.foreignKey()) {
            return "PK, FK";
        }
        if (column.primaryKey()) {
            return "PK";
        }
        if (column.foreignKey()) {
            return "FK";
        }
        return column.dataType() == null ? "" : column.dataType();
    }

    private String constraints(ExportColumnModel column, Map<String, Object> tableValues) {
        List<String> constraints = new ArrayList<>();
        if (!column.primaryKey() && column.nullable()) {
            constraints.add("Nullable");
        }
        if (column.unique() && !column.primaryKey()) {
            constraints.add("Unique");
        }
        String explicit = firstValue(
                nested(column.metadata()), column.metadata(), "constraints", "constraint");
        if (explicit != null && !explicit.isBlank()) {
            constraints.add(explicit);
        }
        return constraints.isEmpty() ? null : String.join(", ", constraints);
    }

    private String serviceName(ExportTableModel table) {
        if (table.serviceName() != null && !table.serviceName().isBlank()) {
            return table.serviceName();
        }
        Object service = table.metadata().get("service");
        return service == null ? null : service.toString();
    }

    private void appendNestedMetadata(List<String> remarks, Map<String, Object> values) {
        values.forEach((key, value) -> {
            if (!Set.of("icon", "color", "collapsed", "comment", "description", "service",
                    "requirement", "requirementtype").contains(key.toLowerCase(Locale.ROOT))
                    && value != null && !value.toString().isBlank()) {
                remarks.add(key + "=" + value);
            }
        });
    }

    private void appendMetadata(List<String> remarks, Map<String, Object> metadata, String prefix) {
        metadata.forEach((key, value) -> {
            if (!Set.of("metadata", "foreignkey", "comment").contains(key.toLowerCase(Locale.ROOT))
                    && value != null && !value.toString().isBlank()
                    && !remarks.contains(value.toString())) {
                remarks.add(key + "=" + value);
            }
        });
    }

    private Map<String, Object> nested(Map<String, Object> metadata) {
        Object value = metadata.get("metadata");
        return value instanceof Map<?, ?> map
                ? ExcelTemplate.objectMap(map)
                : Map.of();
    }

    private String firstValue(
            Map<String, Object> preferred, Map<String, Object> fallback, String... keys) {
        for (String key : keys) {
            for (Map<String, Object> source : List.of(preferred, fallback)) {
                Object value = source.get(key);
                if (value != null && !value.toString().isBlank()) {
                    return value.toString();
                }
            }
        }
        return null;
    }

    private String tableName(Object value) {
        return value == null ? "" : value.toString();
    }

    private static String text(Row row, Integer column) {
        if (column == null || row == null) {
            return "";
        }
        Cell cell = row.getCell(column);
        return cell == null ? "" : cell.toString().trim();
    }

    private static String safe(String value) {
        return value == null ? "(unnamed)" : value;
    }

    private static InputStream templateStream() {
        InputStream stream = ExcelExportService.class.getResourceAsStream(ExcelTemplate.RESOURCE_PATH);
        if (stream == null) {
            throw new IllegalStateException("Missing workbook template: " + ExcelTemplate.RESOURCE_PATH);
        }
        return stream;
    }

    private record SheetTemplate(
            Map<String, CellStyle> normal,
            Map<String, CellStyle> primary,
            Map<String, CellStyle> foreign,
            short height) {

        private CellStyle style(String key, String category) {
            Map<String, CellStyle> source = switch (category) {
                case "primary" -> primary;
                case "foreign" -> foreign;
                default -> normal;
            };
            CellStyle style = source.get(key);
            if (style == null) {
                style = normal.get(key);
            }
            return style;
        }
    }
}
