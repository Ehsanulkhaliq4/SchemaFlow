import { Component, computed, inject, output, signal } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { DiagramSummaryDto, ProjectDto, ServiceMeta } from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';
import { ProjectStore } from '../../state/project.store';
import { UiStore } from '../../state/ui.store';
import { CollapsibleSection } from '../../shared/ui/collapsible-section';
import { IconComponent } from '../../shared/ui/icon';
import { HealthPanel } from '../health/health-panel';

interface ProjectGroup {
  project: ProjectDto;
  diagrams: DiagramSummaryDto[];
}

/** Left workspace explorer: projects, diagrams, services, relationships, health. */
@Component({
  selector: 'app-workspace-explorer',
  imports: [IconComponent, CollapsibleSection, HealthPanel, MatTooltipModule],
  templateUrl: './workspace-explorer.html',
  styleUrl: './workspace-explorer.scss',
})
export class WorkspaceExplorer {
  readonly ui = inject(UiStore);
  readonly projects = inject(ProjectStore);
  readonly diagram = inject(DiagramStore);

  readonly newProjectRequest = output<void>();
  readonly newDiagramRequest = output<void>();
  readonly openDiagramRequest = output<DiagramSummaryDto>();
  readonly renameProjectRequest = output<ProjectDto>();
  readonly deleteProjectRequest = output<ProjectDto>();
  readonly deleteDiagramRequest = output<DiagramSummaryDto>();

  readonly filter = signal('');
  private readonly collapsedProjects = signal<ReadonlySet<string>>(new Set());

  readonly tableCount = computed(() => this.diagram.document()?.tables.length ?? 0);
  readonly columnCount = computed(
    () =>
      this.diagram
        .document()
        ?.tables.reduce((total, table) => total + table.columns.length, 0) ?? 0,
  );
  readonly relationshipCount = computed(() => this.diagram.document()?.relationships.length ?? 0);
  readonly databaseRelationshipCount = computed(
    () =>
      this.diagram
        .document()
        ?.relationships.filter((item) => item.kind === 'DATABASE').length ?? 0,
  );
  readonly applicationRelationshipCount = computed(
    () =>
      this.diagram
        .document()
        ?.relationships.filter((item) => item.kind === 'APPLICATION').length ?? 0,
  );
  readonly hiddenCount = computed(() => this.ui.hiddenServiceIds().length);

  readonly filteredProjects = computed<ProjectGroup[]>(() => {
    const query = this.filter().trim().toLowerCase();
    const diagrams = this.projects.diagrams();
    const groups: ProjectGroup[] = [];
    for (const project of this.projects.projects()) {
      const projectDiagrams = diagrams.filter((diagram) => diagram.projectId === project.id);
      const projectMatches =
        !query ||
        project.name.toLowerCase().includes(query) ||
        (project.description ?? '').toLowerCase().includes(query);
      const visibleDiagrams = projectMatches
        ? projectDiagrams
        : projectDiagrams.filter(
            (diagram) =>
              diagram.name.toLowerCase().includes(query) ||
              diagram.databaseType.toLowerCase().includes(query),
          );
      if (!query || projectMatches || visibleDiagrams.length > 0) {
        groups.push({ project, diagrams: visibleDiagrams });
      }
    }
    return groups;
  });

  readonly filteredServices = computed<ServiceMeta[]>(() => {
    const query = this.filter().trim().toLowerCase();
    const services = this.diagram.serviceGroups();
    return query
      ? services.filter(
          (service) =>
            service.name.toLowerCase().includes(query) ||
            (service.metadata['description'] ?? '').toLowerCase().includes(query),
        )
      : services;
  });

  onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }

  clearFilter(): void {
    this.filter.set('');
  }

  isProjectCollapsed(projectId: string): boolean {
    return this.collapsedProjects().has(projectId);
  }

  toggleProject(projectId: string): void {
    const next = new Set(this.collapsedProjects());
    if (next.has(projectId)) {
      next.delete(projectId);
    } else {
      next.add(projectId);
    }
    this.collapsedProjects.set(next);
  }

  diagramCount(projectId: string): number {
    return this.projects.diagrams().filter((item) => item.projectId === projectId).length;
  }

  selectProject(project: ProjectDto): void {
    void this.projects.selectProject(project.id);
  }

  isServiceSelected(serviceId: string): boolean {
    const selection = this.diagram.selection();
    return selection?.kind === 'service' && selection.id === serviceId;
  }

  focusService(service: ServiceMeta): void {
    this.diagram.focus({ kind: 'service', id: service.id });
  }

  serviceDescription(service: ServiceMeta): string {
    return service.metadata['description'] ?? `${service.tableIds.length} tables in ${service.name}`;
  }

  toggleServiceVisibility(serviceId: string): void {
    this.ui.toggleServiceVisibility(serviceId);
  }

  isServiceHidden(serviceId: string): boolean {
    return this.ui.hiddenServiceIds().includes(serviceId);
  }
}
