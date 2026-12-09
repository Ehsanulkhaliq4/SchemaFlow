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
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ooxml.POIXMLException;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Component;

/** Generates Excel workbooks from the canonical export model and selected template. */
@Component
public class ExcelExportService {

    private static final int MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;

    /** Preview worksheet names, headers and entity mappings without generating a file. */
    public ExcelPreviewResponse preview(ExportModel scoped, List<ExportIssue> issues) {
        return preview(scoped, issues, bundledTemplate(), ExcelTemplate.TEMPLATE_NAME);
    }

    public ExcelPreviewResponse preview(
            ExportModel scoped, List<ExportIssue> issues, byte[] template, String templateName) {
        try (XSSFWorkbook workbook = openWorkbook(template)) {
            List<SheetPlan> plans = planSheets(scoped, workbook, issues);
            List<ExcelSheetDto> sheets = new ArrayList<>();
            for (SheetPlan plan : plans) {
                sheets.add(toSheetDto(plan));
            }
            int columns = plans.stream()
                    .flatMap(plan -> plan.tables().stream())
                    .mapToInt(table -> table.columns().size())
                    .sum();
            return new ExcelPreviewResponse(
                    templateName == null || templateName.isBlank()
                            ? ExcelTemplate.TEMPLATE_NAME : templateName,
                    sheets,
                    issues,
                    plans.stream().mapToInt(plan -> plan.tables().size()).sum(),
                    columns,
                    plans.size(),
                    (int) plans.stream().filter(plan -> !plan.defaultGroup()).count(),
                    plans.stream().filter(SheetPlan::defaultGroup)
                            .mapToInt(plan -> plan.tables().size()).sum());
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to read the Excel template", exception);
        }
    }

    /** Writes a workbook by loading the uploaded template and replacing only its data rows. */
    public byte[] generate(ExportModel scoped, List<ExportIssue> issues) {
        return generate(scoped, issues, bundledTemplate());
    }

    public byte[] generate(ExportModel scoped, List<ExportIssue> issues, byte[] template) {
        try (XSSFWorkbook workbook = openWorkbook(template);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            List<SheetPlan> plans = planSheets(scoped, workbook, issues);
            Map<String, Sheet> outputSheets = createOutputSheets(workbook, plans);
            for (SheetPlan plan : plans) {
                Sheet sheet = outputSheets.get(plan.name());
                SheetTemplate style = captureTemplate(plan.templateSheet(), plan.layout());
                clearBody(sheet, plan.layout().headerRow());
                writeRows(sheet, plan.layout(), style, plan.tables());
            }
            removeUnusedSheets(workbook, outputSheets.keySet());
            workbook.write(output);
            return output.toByteArray();
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to generate the Excel workbook", exception);
        }
    }

    private List<SheetPlan> planSheets(
            ExportModel model, XSSFWorkbook workbook, List<ExportIssue> issues) {
        if (model.tables().isEmpty()) {
            throw new IllegalArgumentException("There are no tables to export to Excel");
        }
        for (ExportTableModel table : model.tables()) {
            if (table.columns().isEmpty()) {
                throw new IllegalArgumentException(
                        "Table '" + safe(table.name()) + "' has no columns to export");
            }
        }
        if (model.services().size() > 255) {
            throw new IllegalArgumentException("Excel supports at most 255 worksheets per workbook");
        }
        Map<String, List<ExportTableModel>> tablesByService = new LinkedHashMap<>();
        for (ExportServiceInfo service : model.services()) {
            tablesByService.put(service.id(), new ArrayList<>());
        }
        for (ExportTableModel table : model.tables()) {
            tablesByService.computeIfAbsent(table.serviceId(), ignored -> new ArrayList<>()).add(table);
        }
        tablesByService.values().forEach(tables -> tables.sort(Comparator.comparing(
                ExportTableModel::name, Comparator.nullsLast(String::compareToIgnoreCase))));
        Set<String> serviceIds = model.services().stream()
                .map(ExportServiceInfo::id)
                .collect(java.util.stream.Collectors.toSet());

        Set<String> usedNames = new LinkedHashSet<>();
        List<SheetPlan> plans = new ArrayList<>();
        Sheet formattingSheet = formattingSheet(workbook);
        for (ExportServiceInfo service : model.services()) {
            if ("default".equals(service.id())) {
                continue;
            }
            String preferred = service.sheetName() == null || service.sheetName().isBlank()
                    ? service.name() : service.sheetName();
            plans.add(planSheet(
                    workbook,
                    formattingSheet,
                    preferred,
                    tablesByService.getOrDefault(service.id(), List.of()),
                    false,
                    usedNames,
                    issues));
        }

        List<ExportTableModel> unassigned = new ArrayList<>(
                tablesByService.getOrDefault("default", List.of()));
        tablesByService.forEach((serviceId, tables) -> {
            if (!"default".equals(serviceId) && !serviceIds.contains(serviceId)) {
                unassigned.addAll(tables);
            }
        });
        if (!unassigned.isEmpty()) {
            String preferred = defaultSheetName(workbook, usedNames);
            plans.add(planSheet(
                    workbook,
                    formattingSheet,
                    preferred,
                    unassigned,
                    true,
                    usedNames,
                    issues));
            if (plans.size() > 255) {
                throw new IllegalArgumentException("Excel supports at most 255 worksheets per workbook");
            }
        }
        if (plans.isEmpty()) {
            throw new IllegalArgumentException("There are no services or unassigned tables to export");
        }
        return plans;
    }

    private SheetPlan planSheet(
            XSSFWorkbook workbook,
            Sheet formattingSheet,
            String preferred,
            List<ExportTableModel> tables,
            boolean defaultGroup,
            Set<String> usedNames,
            List<ExportIssue> issues) {
        Sheet matched = findSheet(workbook, preferred);
        if (matched != null && !hasUsableHeaders(matched)) {
            matched = null;
        }
        if (matched != null && ExcelTemplate.containsIgnoreCase(usedNames, matched.getSheetName())) {
            matched = null;
        }
        String name = matched == null
                ? uniqueWorkbookName(workbook, preferred, usedNames)
                : matched.getSheetName();
        usedNames.add(name);
        Sheet source = matched == null ? formattingSheet : matched;
        SheetLayout layout = headerLayout(source);
        reportUnmappedHeaders(source.getSheetName(), layout, issues);
        long rowCount = tables.stream().mapToLong(table -> table.columns().size()).sum();
        if (rowCount + layout.headerRow() >= 1_048_576L) {
            throw new IllegalArgumentException(
                    "Worksheet '" + name + "' exceeds Excel's maximum row limit");
        }
        return new SheetPlan(name, tables, source, layout, matched == null, defaultGroup);
    }

    private String uniqueWorkbookName(
            XSSFWorkbook workbook, String preferred, Set<String> usedNames) {
        Set<String> occupied = new LinkedHashSet<>(usedNames);
        for (int index = 0; index < workbook.getNumberOfSheets(); index++) {
            occupied.add(workbook.getSheetName(index));
        }
        return ExcelTemplate.generatedSheetName(preferred, occupied);
    }

    private String defaultSheetName(XSSFWorkbook workbook, Set<String> usedNames) {
        for (String candidate : List.of("Unassigned", "Ref Entities", "General", "Default")) {
            Sheet sheet = findSheet(workbook, candidate);
            if (!ExcelTemplate.containsIgnoreCase(usedNames,
                    sheet == null ? candidate : sheet.getSheetName())) {
                return sheet == null ? candidate : sheet.getSheetName();
            }
        }
        return ExcelTemplate.generatedSheetName("Unassigned", usedNames);
    }

    private Sheet formattingSheet(XSSFWorkbook workbook) {
        for (String candidate : List.of("Ref Entities", "Unassigned", "General", "Default")) {
            Sheet sheet = findSheet(workbook, candidate);
            if (sheet != null && hasUsableHeaders(sheet)) {
                return sheet;
            }
        }
        Sheet best = null;
        int bestScore = -1;
        for (int index = 0; index < workbook.getNumberOfSheets(); index++) {
            Sheet candidate = workbook.getSheetAt(index);
            try {
                int score = headerLayout(candidate).headers().size();
                if (score > bestScore) {
                    best = candidate;
                    bestScore = score;
                }
            } catch (IllegalArgumentException ignored) {
                // This sheet is not a schema data sheet.
            }
        }
        if (best == null) {
            throw new IllegalArgumentException(
                    "The template needs a worksheet with Attributes and Entity headers");
        }
        return best;
    }

    private boolean hasUsableHeaders(Sheet sheet) {
        try {
            headerLayout(sheet);
            return true;
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private Sheet findSheet(XSSFWorkbook workbook, String name) {
        for (int index = 0; index < workbook.getNumberOfSheets(); index++) {
            Sheet sheet = workbook.getSheetAt(index);
            if (sheet.getSheetName().equalsIgnoreCase(name)) {
                return sheet;
            }
        }
        return null;
    }

    private ExcelSheetDto toSheetDto(SheetPlan plan) {
        return new ExcelSheetDto(
                plan.name(),
                plan.layout().displayHeaders(),
                plan.tables().stream().map(table -> safe(table.name())).toList(),
                plan.generated(),
                plan.tables().stream().mapToInt(table -> table.columns().size()).sum());
    }

    private SheetLayout headerLayout(Sheet sheet) {
        DataFormatter formatter = new DataFormatter(Locale.ROOT);
        int lastRow = Math.min(sheet.getLastRowNum(), 30);
        for (int rowIndex = 0; rowIndex <= lastRow; rowIndex++) {
            Row row = sheet.getRow(rowIndex);
            if (row == null) {
                continue;
            }
            Map<String, Integer> headers = new LinkedHashMap<>();
            List<String> displayHeaders = new ArrayList<>();
            for (Cell cell : row) {
                String value = formatter.formatCellValue(cell).trim();
                if (value.isBlank()) {
                    continue;
                }
                displayHeaders.add(value);
                String key = headerKey(value);
                if (key != null && headers.putIfAbsent(key, cell.getColumnIndex()) != null) {
                    throw new IllegalArgumentException(
                            "Worksheet '" + sheet.getSheetName()
                                    + "' has duplicate '" + value + "' headers");
                }
            }
            if (headers.containsKey("attributes") && headers.containsKey("entity")) {
                if (headers.containsKey("type") && headers.containsKey("dataType")) {
                    headers.put("tableType", headers.remove("type"));
                }
                return new SheetLayout(rowIndex, headers, displayHeaders);
            }
        }
        throw new IllegalArgumentException(
                "Worksheet '" + sheet.getSheetName()
                        + "' needs Attributes and Entity headers within its first 31 rows");
    }

    private String headerKey(String header) {
        return switch (header.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ")) {
            case "s.no", "s.no.", "serial", "serial no", "no", "t", "f" -> "serial";
            case "attributes", "attribute", "column", "column name" -> "attributes";
            case "type" -> "type";
            case "data type", "datatype" -> "dataType";
            case "keys", "key" -> "keys";
            case "constraints", "constraint" -> "constraints";
            case "entity", "entities", "table", "table name" -> "entity";
            case "ref entity", "reference entity", "referenced table",
                    "foreign / attribute table name", "foreign/attribute table name",
                    "foreign table name" -> "refEntity";
            case "foreign column name", "referenced column name" -> "refColumn";
            case "domain" -> "domain";
            case "group" -> "group";
            case "sub group", "subgroup" -> "subGroup";
            case "sample values", "sample value" -> "sampleValues";
            case "service name", "service" -> "serviceName";
            case "value/remarks", "remarks", "value", "description" -> "remarks";
            case "requirement type", "requirement" -> "requirement";
            default -> null;
        };
    }

    private void reportUnmappedHeaders(
            String sheetName, SheetLayout layout, List<ExportIssue> issues) {
        List<String> unmapped = layout.displayHeaders().stream()
                .filter(header -> headerKey(header) == null)
                .toList();
        if (!unmapped.isEmpty()) {
            issues.add(ExportIssue.warning("UNMAPPED_TEMPLATE_HEADERS",
                    "Worksheet '" + sheetName + "' has headers with no schema mapping: "
                            + String.join(", ", unmapped)));
        }
    }

    private Map<String, Sheet> createOutputSheets(
            XSSFWorkbook workbook, List<SheetPlan> plans) {
        Map<String, Sheet> sheets = new LinkedHashMap<>();
        for (SheetPlan plan : plans) {
            Sheet sheet;
            if (plan.generated()) {
                sheet = workbook.createSheet(plan.name());
                copyHeaderSection(plan.templateSheet(), sheet, plan.layout());
            } else {
                sheet = plan.templateSheet();
            }
            sheets.put(plan.name(), sheet);
        }
        return sheets;
    }

    private void copyHeaderSection(Sheet source, Sheet target, SheetLayout layout) {
        target.setDefaultRowHeight(source.getDefaultRowHeight());
        target.setDefaultColumnWidth(source.getDefaultColumnWidth());
        target.setDisplayGridlines(source.isDisplayGridlines());
        target.setHorizontallyCenter(source.getHorizontallyCenter());
        target.setVerticallyCenter(source.getVerticallyCenter());
        target.setMargin(Sheet.LeftMargin, source.getMargin(Sheet.LeftMargin));
        target.setMargin(Sheet.RightMargin, source.getMargin(Sheet.RightMargin));
        target.setMargin(Sheet.TopMargin, source.getMargin(Sheet.TopMargin));
        target.setMargin(Sheet.BottomMargin, source.getMargin(Sheet.BottomMargin));

        for (int rowIndex = 0; rowIndex <= layout.headerRow(); rowIndex++) {
            Row sourceRow = source.getRow(rowIndex);
            if (sourceRow == null) {
                continue;
            }
            Row targetRow = target.createRow(rowIndex);
            targetRow.setHeight(sourceRow.getHeight());
            targetRow.setZeroHeight(sourceRow.getZeroHeight());
            for (int column = 0; column < sourceRow.getLastCellNum(); column++) {
                Cell sourceCell = sourceRow.getCell(column);
                if (sourceCell == null) {
                    continue;
                }
                Cell targetCell = targetRow.createCell(column);
                targetCell.setCellStyle(sourceCell.getCellStyle());
                copyCellValue(sourceCell, targetCell);
            }
        }
        Row header = source.getRow(layout.headerRow());
        if (header != null) {
            for (int column = 0; column < header.getLastCellNum(); column++) {
                target.setColumnWidth(column, source.getColumnWidth(column));
                target.setColumnHidden(column, source.isColumnHidden(column));
            }
        }
        for (int index = 0; index < source.getNumMergedRegions(); index++) {
            CellRangeAddress region = source.getMergedRegion(index);
            if (region.getLastRow() <= layout.headerRow()) {
                target.addMergedRegion(region.copy());
            }
        }
    }

    private void copyCellValue(Cell source, Cell target) {
        switch (source.getCellType()) {
            case STRING -> target.setCellValue(source.getRichStringCellValue());
            case NUMERIC -> target.setCellValue(source.getNumericCellValue());
            case BOOLEAN -> target.setCellValue(source.getBooleanCellValue());
            case FORMULA -> target.setCellFormula(source.getCellFormula());
            case ERROR -> target.setCellErrorValue(source.getErrorCellValue());
            case BLANK, _NONE -> target.setBlank();
        }
    }

    private void removeUnusedSheets(XSSFWorkbook workbook, Set<String> keptNames) {
        for (int index = workbook.getNumberOfSheets() - 1; index >= 0; index--) {
            if (!ExcelTemplate.containsIgnoreCase(keptNames, workbook.getSheetName(index))) {
                workbook.removeSheetAt(index);
            }
        }
    }

    private SheetTemplate captureTemplate(Sheet sheet, SheetLayout layout) {
        Map<String, Integer> headers = layout.headers();
        Map<String, CellStyle> normal = new HashMap<>();
        Map<String, CellStyle> primary = new HashMap<>();
        Map<String, CellStyle> foreign = new HashMap<>();
        int firstBodyRow = layout.headerRow() + 1;
        short height = sheet.getRow(firstBodyRow) != null ? sheet.getRow(firstBodyRow).getHeight()
                : sheet.getDefaultRowHeight();
        int last = Math.min(sheet.getLastRowNum(), firstBodyRow + 60);
        for (int index = firstBodyRow; index <= last; index++) {
            Row row = sheet.getRow(index);
            if (row == null) {
                continue;
            }
            Integer typeColumn = headers.get("keys");
            if (typeColumn == null) {
                typeColumn = headers.getOrDefault("type", headers.get("tableType"));
            }
            String type = text(row, typeColumn).toLowerCase(Locale.ROOT);
            String category = type.startsWith("pk") ? "primary"
                    : type.startsWith("fk") ? "foreign" : "normal";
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
            Cell headerCell = sheet.getRow(layout.headerRow()) == null
                    ? null : sheet.getRow(layout.headerRow()).getCell(column);
            if (headerCell != null) {
                normal.putIfAbsent(key, headerCell.getCellStyle());
                primary.putIfAbsent(key, headerCell.getCellStyle());
                foreign.putIfAbsent(key, headerCell.getCellStyle());
            }
        });
        return new SheetTemplate(normal, primary, foreign, height);
    }

    private record SheetLayout(
            int headerRow, Map<String, Integer> headers, List<String> displayHeaders) {
    }

    private record SheetPlan(
            String name,
            List<ExportTableModel> tables,
            Sheet templateSheet,
            SheetLayout layout,
            boolean generated,
            boolean defaultGroup) {
    }

    private void clearBody(Sheet sheet, int headerRow) {
        for (int index = sheet.getNumMergedRegions() - 1; index >= 0; index--) {
            if (sheet.getMergedRegion(index).getLastRow() > headerRow) {
                sheet.removeMergedRegion(index);
            }
        }
        for (int index = sheet.getLastRowNum(); index > headerRow; index--) {
            Row row = sheet.getRow(index);
            if (row != null) {
                sheet.removeRow(row);
            }
        }
    }

    private void writeRows(
            Sheet sheet,
            SheetLayout layout,
            SheetTemplate template,
            List<ExportTableModel> tables) {
        Map<String, Integer> headers = layout.headers();
        int rowIndex = layout.headerRow() + 1;
        int serial = 1;
        for (ExportTableModel table : tables) {
            int start = rowIndex;
            Map<String, Object> tableValues = nested(table.metadata());
            for (ExportColumnModel column : table.columns()) {
                Row row = sheet.createRow(rowIndex++);
                row.setHeight(template.height());
                String type = exportType(column);
                String category = type.startsWith("PK") ? "primary"
                        : type.contains("FK") ? "foreign" : "normal";
                Map<String, Object> columnValues = nested(column.metadata());
                List<String> remarks = new ArrayList<>();
                if (column.defaultValue() != null && !column.defaultValue().isBlank()) {
                    remarks.add("Default: " + column.defaultValue());
                }
                if (column.comment() != null && !column.comment().isBlank()) {
                    remarks.add("Comment: " + column.comment());
                }
                appendMetadata(remarks, column.metadata());
                appendNestedMetadata(remarks, columnValues);
                String requirement = firstValue(columnValues, column.metadata(),
                        "requirement", "requirementType", "requirement_type");
                if (requirement == null) {
                    requirement = firstValue(tableValues, table.metadata(),
                            "requirement", "requirementType", "requirement_type");
                }
                Map<String, String> values = new LinkedHashMap<>();
                boolean separateDataType = headers.containsKey("dataType");
                String referenceTable = column.foreignKeyTargetTableName();
                if (referenceTable == null) {
                    referenceTable = firstValue(columnValues, column.metadata(),
                            "referencesTable", "foreignTableName", "refEntity");
                }
                String referenceColumn = column.foreignKeyTargetColumnName();
                if (referenceColumn == null) {
                    referenceColumn = firstValue(columnValues, column.metadata(),
                            "referencesColumn", "foreignColumnName", "refColumn");
                }
                String sampleValues = firstValue(columnValues, column.metadata(),
                        "sampleValues", "sampleValue");
                if (sampleValues == null && !remarks.isEmpty()) {
                    sampleValues = String.join(" | ", remarks);
                }
                values.put("attributes", column.name());
                values.put("type", separateDataType ? tableType(table, tableValues) : type);
                values.put("tableType", tableType(table, tableValues));
                values.put("dataType", columnDataType(column));
                values.put("keys", keys(column));
                values.put("constraints", constraints(column, separateDataType));
                values.put("entity", table.name());
                values.put("refEntity", referenceTable);
                values.put("refColumn", referenceColumn);
                values.put("domain", firstValue(tableValues, table.metadata(), "domain"));
                values.put("group", firstValue(tableValues, table.metadata(), "group"));
                values.put("subGroup", firstValue(
                        tableValues, table.metadata(), "subGroup", "subgroup"));
                values.put("sampleValues", sampleValues);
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
            Integer serialColumn = headers.get("serial");
            if (serialColumn != null && rowIndex - 1 > start) {
                sheet.addMergedRegion(new CellRangeAddress(
                        start, rowIndex - 1, serialColumn, serialColumn));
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

    private String columnDataType(ExportColumnModel column) {
        String type = column.dataType() == null ? "" : column.dataType().trim();
        if (type.isBlank() || type.contains("(")) {
            return type;
        }
        Object length = column.typeArgs().get("length");
        Object precision = column.typeArgs().get("precision");
        Object scale = column.typeArgs().get("scale");
        if (precision != null && scale != null) {
            return type + "(" + precision + "," + scale + ")";
        }
        if (precision != null) {
            return type + "(" + precision + ")";
        }
        return length == null ? type : type + "(" + length + ")";
    }

    private String tableType(ExportTableModel table, Map<String, Object> tableValues) {
        String explicit = firstValue(
                tableValues, table.metadata(), "type", "tableType", "table_type");
        if (explicit != null) {
            return explicit;
        }
        String name = table.name() == null ? "" : table.name().toUpperCase(Locale.ROOT);
        for (String suffix : List.of("CT", "SP", "ST", "LT", "CA", "TL")) {
            if (name.endsWith("_" + suffix)) {
                return suffix;
            }
        }
        return null;
    }

    private String keys(ExportColumnModel column) {
        List<String> keys = new ArrayList<>();
        if (column.primaryKey()) {
            keys.add("PK");
        }
        if (column.foreignKey()) {
            keys.add("FK");
        }
        String explicit = firstValue(
                nested(column.metadata()), column.metadata(), "keys", "key", "keyType");
        if (explicit != null) {
            for (String key : explicit.split(",")) {
                String normalized = key.trim();
                if (!normalized.isBlank()
                        && keys.stream().noneMatch(existing ->
                                existing.equalsIgnoreCase(normalized))) {
                    keys.add(normalized);
                }
            }
        }
        if (column.unique() && !column.primaryKey()
                && keys.stream().noneMatch(key -> key.toUpperCase(Locale.ROOT).startsWith("UK"))) {
            keys.add("UK");
        }
        return keys.isEmpty() ? null : String.join(", ", keys);
    }

    private String constraints(ExportColumnModel column, boolean separateKeys) {
        List<String> constraints = new ArrayList<>();
        if (!column.primaryKey() && column.nullable()) {
            constraints.add("Nullable");
        }
        if (!separateKeys && column.unique() && !column.primaryKey()) {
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

    private void appendMetadata(List<String> remarks, Map<String, Object> metadata) {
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

    private byte[] bundledTemplate() {
        try (InputStream input = templateStream()) {
            return input.readAllBytes();
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to read the bundled Excel template", exception);
        }
    }

    private XSSFWorkbook openWorkbook(byte[] template) {
        if (template == null || template.length == 0) {
            throw new IllegalArgumentException("The Excel template is empty");
        }
        if (template.length > MAX_TEMPLATE_BYTES) {
            throw new IllegalArgumentException("The Excel template exceeds the 10 MB limit");
        }
        try {
            return new XSSFWorkbook(new java.io.ByteArrayInputStream(template));
        } catch (IOException | POIXMLException exception) {
            throw new IllegalArgumentException(
                    "The uploaded file is not a readable .xlsx workbook", exception);
        }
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
