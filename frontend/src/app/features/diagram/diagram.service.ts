import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api.client';
import type {
  CreateDiagramRequest,
  CreateProjectRequest,
  DiagramDocumentDto,
  DiagramSummaryDto,
  ProjectDto,
  UpdateDiagramRequest,
  UpdateProjectRequest,
} from '../../core/api/api.models';

/** Typed client for project and diagram CRUD (Phase 2). */
@Injectable({ providedIn: 'root' })
export class DiagramService {
  private readonly api = inject(ApiClient);

  listProjects(): Observable<ProjectDto[]> {
    return this.api.get<ProjectDto[]>('projects');
  }

  createProject(request: CreateProjectRequest): Observable<ProjectDto> {
    return this.api.post<ProjectDto>('projects', request);
  }

  updateProject(id: string, request: UpdateProjectRequest): Observable<ProjectDto> {
    return this.api.patch<ProjectDto>(`projects/${id}`, request);
  }

  deleteProject(id: string): Observable<void> {
    return this.api.deleteVoid(`projects/${id}`);
  }

  listDiagrams(projectId: string): Observable<DiagramSummaryDto[]> {
    return this.api.get<DiagramSummaryDto[]>(`projects/${projectId}/diagrams`);
  }

  createDiagram(
    projectId: string,
    request: CreateDiagramRequest,
  ): Observable<DiagramDocumentDto> {
    return this.api.post<DiagramDocumentDto>(`projects/${projectId}/diagrams`, request);
  }

  getDiagram(id: string): Observable<DiagramDocumentDto> {
    return this.api.get<DiagramDocumentDto>(`diagrams/${id}`);
  }

  updateDiagram(
    id: string,
    request: UpdateDiagramRequest,
  ): Observable<DiagramDocumentDto> {
    return this.api.put<DiagramDocumentDto>(`diagrams/${id}`, request);
  }

  deleteDiagram(id: string): Observable<void> {
    return this.api.deleteVoid(`diagrams/${id}`);
  }
}
