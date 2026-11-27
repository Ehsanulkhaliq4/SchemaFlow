import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../core/api/api.client';
import type { DatabaseType, DiagramSummaryDto, ProjectDto } from '../core/api/api.models';
import { DiagramService } from '../features/diagram/diagram.service';
import { DiagramStore } from './diagram.store';

interface ProjectState {
  projects: ProjectDto[];
  diagrams: DiagramSummaryDto[];
  activeProjectId: string | null;
  activeDiagramId: string | null;
  loading: boolean;
  error: string | null;
}

/** Explorer state: projects, their diagrams, and which diagram is open. */
export const ProjectStore = signalStore(
  { providedIn: 'root' },
  withState<ProjectState>({
    projects: [],
    diagrams: [],
    activeProjectId: null,
    activeDiagramId: null,
    loading: false,
    error: null,
  }),
  withComputed(({ projects, activeProjectId }) => ({
    activeProject: computed(
      () => projects().find((project) => project.id === activeProjectId()) ?? null,
    ),
  })),
  withMethods((store, service = inject(DiagramService)) => ({
    async load(): Promise<void> {
      patchState(store, { loading: true, error: null });
      try {
        const projects = await firstValueFrom(service.listProjects());
        const activeProjectId = store.activeProjectId() ?? projects[0]?.id ?? null;
        patchState(store, { projects, activeProjectId, loading: false });
        if (activeProjectId) {
          const diagrams = await firstValueFrom(service.listDiagrams(activeProjectId));
          patchState(store, { diagrams });
        } else {
          patchState(store, { diagrams: [] });
        }
      } catch (error) {
        patchState(store, { loading: false, error: apiError(error).message });
      }
    },
    async loadDiagrams(projectId: string): Promise<void> {
      patchState(store, { activeProjectId: projectId, error: null });
      try {
        const diagrams = await firstValueFrom(service.listDiagrams(projectId));
        patchState(store, { diagrams });
      } catch (error) {
        patchState(store, { error: apiError(error).message });
      }
    },
    clearError(): void {
      patchState(store, { error: null });
    },
  })),
  withMethods(
    (store, service = inject(DiagramService), diagramStore = inject(DiagramStore)) => ({
      async selectProject(projectId: string): Promise<void> {
        await store.loadDiagrams(projectId);
      },
      async createProject(name: string, description: string | null): Promise<void> {
        try {
          const project = await firstValueFrom(service.createProject({ name, description }));
          await store.load();
          await store.loadDiagrams(project.id);
        } catch (error) {
          patchState(store, { error: apiError(error).message });
        }
      },
      async createDiagram(
        name: string,
        description: string | null,
        databaseType: DatabaseType,
      ): Promise<void> {
        const projectId = store.activeProjectId();
        if (!projectId) {
          patchState(store, { error: 'Create or select a project first' });
          return;
        }
        try {
          const document = await firstValueFrom(
            service.createDiagram(projectId, { name, description, databaseType }),
          );
          await store.loadDiagrams(projectId);
          diagramStore.setDocument(document);
          patchState(store, { activeDiagramId: document.id, error: null });
        } catch (error) {
          patchState(store, { error: apiError(error).message });
        }
      },
      async openDiagram(id: string): Promise<void> {
        if (store.activeDiagramId() !== id) {
          diagramStore.clear();
        }
        patchState(store, { activeDiagramId: id, error: null });
        await diagramStore.load(id);
      },
      async deleteDiagram(id: string): Promise<void> {
        const projectId = store.activeProjectId();
        try {
          await firstValueFrom(service.deleteDiagram(id));
          if (store.activeDiagramId() === id) {
            diagramStore.clear();
            patchState(store, { activeDiagramId: null });
          }
          if (projectId) {
            await store.loadDiagrams(projectId);
          }
        } catch (error) {
          patchState(store, { error: apiError(error).message });
        }
      },
      async deleteProject(id: string): Promise<void> {
        try {
          await firstValueFrom(service.deleteProject(id));
          if (store.activeProjectId() === id) {
            diagramStore.clear();
            patchState(store, { activeProjectId: null, activeDiagramId: null, diagrams: [] });
          }
          await store.load();
        } catch (error) {
          patchState(store, { error: apiError(error).message });
        }
      },
    }),
  ),
);
