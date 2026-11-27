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
        String base = slug(preferred);
        if (base.isBlank()) {
            base = "Service";
        }
        base = base.substring(0, Math.min(28, base.length()));
        String candidate = base;
        int suffix = 2;
        boolean conflict = true;
        while (conflict) {
            conflict = false;
            for (String used : usedNames) {
                if (used.equalsIgnoreCase(candidate)) {
                    conflict = true;
                    break;
                }
            }
            if (conflict) {
                String tail = "-" + suffix++;
                candidate = base.substring(0, Math.min(31 - tail.length(), base.length())) + tail;
            }
        }
        return candidate;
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
