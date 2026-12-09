package io.erdstudio.export.application;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Metadata about the user-supplied workbook template. */
public final class ExcelTemplate {

    public static final String RESOURCE_PATH = "/templates/CMS-DB-Design.xlsx";
    public static final String TEMPLATE_NAME = "CMS-DB-Design.xlsx";
    public static final String NEW_SHEET = "__NEW__";

    /** Original worksheet names, in workbook order. */
    public static final List<String> SHEET_NAMES = List.of(
            "AF-Temp Application",
            "Ref Entities",
            "AF-Submitted Application",
            "Lead Management",
            "App Login",
            "Disbursement",
            "Limit",
            "Financial Transactions",
            "Approval",
            "Recovery",
            "Securities",
            "Product",
            "App Config");

    private ExcelTemplate() {
    }

    public static boolean contains(String sheetName) {
        return sheetName != null && SHEET_NAMES.stream().anyMatch(name -> name.equalsIgnoreCase(sheetName));
    }

    public static String exactName(String sheetName) {
        if (sheetName == null) {
            return null;
        }
        return SHEET_NAMES.stream()
                .filter(name -> name.equalsIgnoreCase(sheetName))
                .findFirst()
                .orElse(null);
    }

    public static String generatedSheetName(String preferred, Set<String> usedNames) {
        String base = worksheetBaseName(preferred);
        String candidate = base;
        int suffix = 2;
        while (containsIgnoreCase(usedNames, candidate)) {
            String tail = " (" + suffix++ + ")";
            candidate = truncate(base, 31 - tail.length()) + tail;
        }
        return candidate;
    }

    public static String worksheetBaseName(String preferred) {
        String candidate = preferred == null ? "" : preferred.trim();
        candidate = candidate
                .replaceAll("[\\\\/?*\\[\\]:]", "-")
                .replaceAll("[\\p{Cntrl}]", "")
                .replaceAll("\\s+", " ")
                .replaceAll("^'+|'+$", "")
                .trim();
        if (candidate.isBlank()) {
            candidate = "Unassigned";
        }
        return truncate(candidate, 31);
    }

    public static boolean containsIgnoreCase(Set<String> names, String candidate) {
        return names.stream().anyMatch(name -> name.equalsIgnoreCase(candidate));
    }

    private static String truncate(String value, int limit) {
        int end = Math.min(value.length(), limit);
        if (end > 0 && end < value.length()
                && Character.isHighSurrogate(value.charAt(end - 1))) {
            end--;
        }
        return value.substring(0, end);
    }

    public static String slug(String value) {
        if (value == null) {
            return "service";
        }
        String slug = value.toLowerCase(Locale.ROOT)
                .replaceAll("\\b(db|database)\\b", "")
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("(^-|-$)", "");
        return slug.isBlank() ? "service" : slug;
    }

    public static String fileName(String value) {
        return slug(value) + ".sql";
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> objectMap(Object value) {
        return value instanceof Map<?, ?> map
                ? (Map<String, Object>) map
                : Map.of();
    }
}
