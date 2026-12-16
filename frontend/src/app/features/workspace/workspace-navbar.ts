import { Component, computed, inject, output } from '@angular/core';
import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AuthStore } from '../../state/auth.store';
import { DiagramStore } from '../../state/diagram.store';
import { ProjectStore } from '../../state/project.store';
import { UiStore, type WorkspaceMode } from '../../state/ui.store';
import { IconComponent } from '../../shared/ui/icon';

export type ExportAction =
  | 'excel'
  | 'sql'
  | 'sql-zip'
  | 'dsl'
  | 'png'
  | 'svg'
  | 'pdf'
  | 'json';

/** Workspace navigation bar: context, modes, search, actions and profile. */
@Component({
  selector: 'app-workspace-navbar',
  imports: [IconComponent, MatDividerModule, MatMenuModule, MatTooltipModule],
  templateUrl: './workspace-navbar.html',
  styleUrl: './workspace-navbar.scss',
})
export class WorkspaceNavbar {
  readonly ui = inject(UiStore);
  readonly diagram = inject(DiagramStore);
  readonly projects = inject(ProjectStore);
  readonly auth = inject(AuthStore);

  readonly saveRequest = output<void>();
  readonly renameRequest = output<void>();
  readonly shareRequest = output<void>();
  readonly logoutRequest = output<void>();
  readonly newProjectRequest = output<void>();
  readonly newDiagramRequest = output<void>();
  readonly validateRequest = output<void>();
  readonly zoomInRequest = output<void>();
  readonly zoomOutRequest = output<void>();
  readonly fitRequest = output<void>();
  readonly exportRequest = output<ExportAction>();

  readonly diagnostics = computed(() => this.diagram.document()?.canvas.diagnostics ?? []);
  readonly errorCount = computed(
    () => this.diagnostics().filter((item) => item.severity === 'error').length,
  );
  readonly warningCount = computed(
    () => this.diagnostics().filter((item) => item.severity === 'warning').length,
  );
  readonly validationState = computed<'valid' | 'warning' | 'error'>(() => {
    if (this.errorCount() > 0) {
      return 'error';
    }
    return this.warningCount() > 0 ? 'warning' : 'valid';
  });
  readonly validationLabel = computed(() => {
    if (!this.diagram.hasDocument()) {
      return 'No document';
    }
    if (this.errorCount() > 0) {
      return `${this.errorCount()} error${this.errorCount() === 1 ? '' : 's'}`;
    }
    if (this.warningCount() > 0) {
      return `${this.warningCount()} warning${this.warningCount() === 1 ? '' : 's'}`;
    }
    return 'Valid';
  });
  readonly validationTooltip = computed(() => {
    if (!this.diagram.hasDocument()) {
      return 'Open a diagram to validate its DSL';
    }
    return `${this.validationLabel()} · click to validate and sync DSL to the canvas`;
  });
  readonly zoomPercent = computed(() =>
    Math.round((this.diagram.document()?.canvas.viewport.zoom ?? 1) * 100),
  );
  readonly projectName = computed(() => this.projects.activeProject()?.name ?? 'No project');
  readonly diagramName = computed(
    () => this.diagram.document()?.name ?? 'No diagram',
  );
  readonly databaseType = computed(
    () => this.diagram.document()?.databaseType ?? '—',
  );
  readonly canZoom = computed(
    () => this.diagram.hasDocument() && this.ui.workspaceMode() !== 'DOCUMENT',
  );
  readonly initials = computed(() => {
    const user = this.auth.user();
    const source = user?.displayName?.trim() || user?.email || '';
    if (!source) {
      return '?';
    }
    const parts = source.split(/[\s@._-]+/).filter(Boolean);
    return (parts[0]?.[0] ?? '?').concat(parts[1]?.[0] ?? parts[0]?.[1] ?? '').toUpperCase();
  });
  readonly userEmail = computed(() => this.auth.user()?.email ?? 'Loading account…');
  readonly userName = computed(() => this.auth.user()?.displayName ?? 'Workspace user');

  onSearch(event: Event): void {
    this.ui.setSearchQuery((event.target as HTMLInputElement).value);
  }

  clearSearch(): void {
    this.ui.setSearchQuery('');
    const input = globalThis.document.querySelector<HTMLInputElement>('.search-input');
    if (input) {
      input.value = '';
    }
  }

  setMode(mode: WorkspaceMode): void {
    this.ui.setWorkspaceMode(mode);
  }

  adjustLeftWidth(delta: number): void {
    if (!this.ui.leftSidebarOpen()) {
      this.ui.toggleLeftSidebar();
    }
    this.ui.setLeftSidebarWidth(this.ui.leftSidebarWidth() + delta);
  }

  adjustRightWidth(delta: number): void {
    if (!this.ui.rightSidebarOpen()) {
      this.ui.toggleRightSidebar();
    }
    this.ui.setRightSidebarWidth(this.ui.rightSidebarWidth() + delta);
  }

  adjustEditorWidth(delta: number): void {
    this.ui.setEditorWidth(this.ui.editorWidth() + delta);
  }

  requestExport(action: ExportAction): void {
    this.exportRequest.emit(action);
  }
}
