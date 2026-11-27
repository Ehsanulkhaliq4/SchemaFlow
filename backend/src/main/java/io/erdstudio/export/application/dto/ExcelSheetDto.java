package io.erdstudio.export.application.dto;

import java.util.List;

/** A worksheet preview entry and the entities mapped to it. */
public record ExcelSheetDto(
        String name,
        List<String> headers,
        List<String> entities,
        boolean generated,
        int columnCount) {
}
