package io.erdstudio.diagram.web;

import io.erdstudio.diagram.application.DiagramService;
import io.erdstudio.diagram.application.dto.CreateProjectRequest;
import io.erdstudio.diagram.application.dto.ProjectDto;
import io.erdstudio.diagram.application.dto.UpdateProjectRequest;
import io.erdstudio.shared.api.ApiResponse;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Project REST endpoints; every project is scoped to the authenticated owner. */
@RestController
@RequestMapping("/api/v1/projects")
public class ProjectController {

    private final DiagramService diagramService;

    public ProjectController(DiagramService diagramService) {
        this.diagramService = diagramService;
    }

    @GetMapping
    public ApiResponse<List<ProjectDto>> list(Principal principal) {
        return ApiResponse.ok(diagramService.listProjects(ownerId(principal)));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<ProjectDto>> create(
            @Valid @RequestBody CreateProjectRequest request, Principal principal) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(
                diagramService.createProject(ownerId(principal), request)));
    }

    @PatchMapping("/{id}")
    public ApiResponse<ProjectDto> update(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateProjectRequest request,
            Principal principal) {
        return ApiResponse.ok(diagramService.updateProject(ownerId(principal), id, request));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable UUID id, Principal principal) {
        diagramService.deleteProject(ownerId(principal), id);
        return ApiResponse.ok(null);
    }

    private static UUID ownerId(Principal principal) {
        return UUID.fromString(principal.getName());
    }
}
