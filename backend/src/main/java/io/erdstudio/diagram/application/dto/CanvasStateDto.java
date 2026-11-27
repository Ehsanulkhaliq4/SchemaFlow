package io.erdstudio.diagram.application.dto;

import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Canvas state. Unknown keys are preserved because the DSL editor stores its document,
 * service groups and source map in the schemaless canvas_state JSONB column.
 */
public final class CanvasStateDto {

    private final ViewportDto viewport;
    private final List<String> selection;
    private final Map<String, Object> extra = new LinkedHashMap<>();

    @JsonCreator
    public CanvasStateDto(
            @JsonProperty("viewport") ViewportDto viewport,
            @JsonProperty("selection") List<String> selection) {
        this.viewport = viewport;
        this.selection = selection;
    }

    public CanvasStateDto(ViewportDto viewport, List<String> selection, Map<String, Object> extra) {
        this(viewport, selection);
        if (extra != null) {
            this.extra.putAll(extra);
        }
    }

    @JsonProperty("viewport")
    public ViewportDto viewport() {
        return viewport;
    }

    @JsonProperty("selection")
    public List<String> selection() {
        return selection;
    }

    @JsonAnyGetter
    public Map<String, Object> extra() {
        return Map.copyOf(extra);
    }

    @JsonAnySetter
    public void put(String key, Object value) {
        if (key != null && !key.equals("viewport") && !key.equals("selection")) {
            extra.put(key, value);
        }
    }
}
