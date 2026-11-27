package io.erdstudio.diagram.web;

import io.erdstudio.diagram.application.DiagramService;
import io.erdstudio.diagram.application.dto.CreateDiagramRequest;
import io.erdstudio.diagram.application.dto.DiagramDocumentDto;
import io.erdstudio.diagram.application.dto.DiagramSummaryDto;
import io.erdstudio.diagram.application.dto.UpdateDiagramRequest;
import io.erdstudio.shared.api.ApiResponse;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Diagram listing, document and version REST endpoints. */
@RestController
@RequestMapping("/api/v1")
public class DiagramController {

    private final DiagramService diagramService;

    public DiagramController(DiagramService diagramService) {
        this.diagramService = diagramService;
    }

    @GetMapping("/projects/{projectId}/diagrams")
    public ApiResponse<List<DiagramSummaryDto>> list(
            @PathVariable UUID projectId, Principal principal) {
        return ApiResponse.ok(diagramService.listDiagrams(ownerId(principal), projectId));
    }

    @PostMapping("/projects/{projectId}/diagrams")
    public ResponseEntity<ApiResponse<DiagramDocumentDto>> create(
            @PathVariable UUID projectId,
            @Valid @RequestBody CreateDiagramRequest request,
            Principal principal) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(
                diagramService.createDiagram(ownerId(principal), projectId, request)));
    }

    @GetMapping("/diagrams/{id}")
    public ApiResponse<DiagramDocumentDto> get(
            @PathVariable UUID id, Principal principal) {
        return ApiResponse.ok(diagramService.getDocument(ownerId(principal), id));
    }

    @PutMapping("/diagrams/{id}")
    public ApiResponse<DiagramDocumentDto> update(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateDiagramRequest request,
            Principal principal) {
        return ApiResponse.ok(diagramService.replaceDocument(ownerId(principal), id, request));
    }

    @DeleteMapping("/diagrams/{id}")
    public ApiResponse<Void> delete(@PathVariable UUID id, Principal principal) {
        diagramService.deleteDiagram(ownerId(principal), id);
        return ApiResponse.ok(null);
    }

    private static UUID ownerId(Principal principal) {
        return UUID.fromString(principal.getName());
    }
}
