import {
  Component,
  computed,
  ElementRef,
  effect,
  HostListener,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { DiagramSummaryDto, ProjectDto } from '../../core/api/api.models';
import { AuthStore } from '../../state/auth.store';
import { DiagramStore } from '../../state/diagram.store';
import { ProjectStore } from '../../state/project.store';
import { persistUiState, UiStore, type WorkspaceMode } from '../../state/ui.store';
import { IconComponent } from '../../shared/ui/icon';
import { ConfirmDialog, type ConfirmDialogData } from '../diagram/confirm-dialog';
import { DiagramCanvas } from '../diagram/diagram-canvas';
import { DiagramService } from '../diagram/diagram.service';
import { NameDialog, type NameDialogData, type NameDialogResult } from '../diagram/name-dialog';
import { PropertiesPanel } from '../diagram/properties-panel';
import { DslEditor } from '../dsl/dsl-editor';
import {
  ExportDialog,
  type ExportDialogMode,
} from '../export/export-dialog';
import { WorkspaceExplorer } from './workspace-explorer';
import { WorkspaceNavbar, type ExportAction } from './workspace-navbar';

@Component({
  selector: 'app-workspace',
  imports: [
    DiagramCanvas,
    DslEditor,
    IconComponent,
    MatTooltipModule,
    PropertiesPanel,
    WorkspaceExplorer,
    WorkspaceNavbar,
  ],
  templateUrl: './workspace.html',
  styleUrl: './workspace.scss',
})
export class Workspace implements OnInit {
  @ViewChild('workspaceMain') private readonly workspaceMain?: ElementRef<HTMLElement>;
  @ViewChild(DiagramCanvas) private readonly canvas?: DiagramCanvas;
  @ViewChild(DslEditor) private readonly dslEditor?: DslEditor;

  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly service = inject(DiagramService);
  readonly auth = inject(AuthStore);
  readonly ui = inject(UiStore);
  readonly projects = inject(ProjectStore);
  readonly diagram = inject(DiagramStore);

  readonly selectionLabel = computed(() => {
    switch (this.diagram.selection()?.kind) {
      case 'table':
        return 'Table';
      case 'column':
        return 'Column';
      case 'relationship':
        return 'Relationship';
      case 'service':
        return 'Service group';
      case 'annotation':
        return 'Annotation';
      default:
        return 'Overview';
    }
  });

  private resizing: 'left' | 'right' | 'editor' | null = null;

  constructor() {
    // A canvas focus request reveals the inspector that edits the clicked object.
    effect(() => {
      if (this.diagram.focusRequest()) {
        this.ui.openRightSidebar();
      }
    });

    // Keep the panel layout between reloads.
    effect(() => {
      persistUiState({
        leftSidebarOpen: this.ui.leftSidebarOpen(),
        rightSidebarOpen: this.ui.rightSidebarOpen(),
        leftSidebarWidth: this.ui.leftSidebarWidth(),
        rightSidebarWidth: this.ui.rightSidebarWidth(),
        workspaceMode: this.ui.workspaceMode(),
        editorWidth: this.ui.editorWidth(),
        showGrid: this.ui.showGrid(),
        showMinimap: this.ui.showMinimap(),
        relationshipVisibility: this.ui.relationshipVisibility(),
      });
    });
  }

  ngOnInit(): void {
    this.ui.enforceCompactLayout();
    void this.auth.loadCurrentUser();
    void this.projects.load();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.ui.enforceCompactLayout();
  }

  startResize(event: MouseEvent, side: 'left' | 'right' | 'editor'): void {
    event.preventDefault();
    this.resizing = side;
  }

  @HostListener('document:mousemove', ['$event'])
  onResizeMove(event: MouseEvent): void {
    if (this.resizing === 'left') {
      this.ui.setLeftSidebarWidth(event.clientX);
    } else if (this.resizing === 'right') {
      this.ui.setRightSidebarWidth(window.innerWidth - event.clientX);
    } else if (this.resizing === 'editor') {
      const rect = this.workspaceMain?.nativeElement.getBoundingClientRect();
      if (rect) {
        this.ui.setEditorWidth(event.clientX - rect.left);
      }
    }
  }

  @HostListener('document:mouseup')
  stopResize(): void {
    this.resizing = null;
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

  setMode(mode: WorkspaceMode): void {
    this.ui.setWorkspaceMode(mode);
  }

  toggleFocusCanvas(): void {
    if (this.ui.workspaceMode() === 'CANVAS') {
      this.ui.setWorkspaceMode('BOTH');
    } else {
      this.ui.setWorkspaceMode('CANVAS');
    }
  }

  get canvasFocused(): boolean {
    return this.ui.workspaceMode() === 'CANVAS';
  }

  closeMobilePanels(): void {
    if (window.matchMedia('(max-width: 980px)').matches) {
      this.ui.focusCanvas();
    }
  }

  @HostListener('document:keydown', ['$event'])
  onGlobalKeyDown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void this.save();
      return;
    }
    if (event.key === '/' && !this.isTypingTarget(event.target)) {
      const input = globalThis.document.querySelector<HTMLInputElement>('.search-input');
      if (input) {
        event.preventDefault();
        input.focus();
      }
    }
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    return (
      target.closest('input, textarea, select, [contenteditable="true"], .monaco-editor') !== null
    );
  }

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

  validateDocument(): void {
    if (!this.diagram.hasDocument()) {
      this.ui.notify('Open a diagram to validate its DSL');
      return;
    }
    this.dslEditor?.validate();
  }

  zoomIn(): void {
    if (this.canvas) {
      this.canvas.zoomIn();
    } else {
      this.ui.notify('Switch to Canvas or Both mode to zoom the diagram');
    }
  }

  zoomOut(): void {
    if (this.canvas) {
      this.canvas.zoomOut();
    } else {
      this.ui.notify('Switch to Canvas or Both mode to zoom the diagram');
    }
  }

  fitCanvas(): void {
    if (this.canvas) {
      this.canvas.fit();
    } else {
      this.ui.notify('Switch to Canvas or Both mode to fit the diagram');
    }
  }

  handleExport(action: ExportAction): void {
    switch (action) {
      case 'excel':
        this.openExportDialog('EXCEL');
        break;
      case 'sql':
        this.openExportDialog('SQL');
        break;
      case 'sql-zip':
        this.exportAllSql();
        break;
      case 'dsl':
        this.exportDsl();
        break;
      case 'json':
        this.exportJson();
        break;
      case 'png':
      case 'svg':
      case 'pdf':
        void this.exportDiagram(action.toUpperCase() as 'PNG' | 'SVG' | 'PDF');
        break;
    }
  }

  async renameDiagram(): Promise<void> {
    const current = this.diagram.document();
    if (!current) {
      return;
    }
    const data: NameDialogData = {
      title: 'Document settings',
      submitLabel: 'Save',
      nameLabel: 'Document name',
      initialName: current.name,
      initialDescription: current.description,
    };
    const result = await firstValueFrom(
      this.dialog.open(NameDialog, { data, width: '420px' }).afterClosed(),
    ) as NameDialogResult | undefined;
    if (result) {
      this.diagram.updateMeta({ name: result.name, description: result.description });
      this.ui.notify('Document details updated');
    }
  }

  exportDsl(): void {
    const document = this.diagram.document();
    if (!document) {
      this.ui.notify('Open or create a diagram first');
      return;
    }
    const text = document.canvas.dslText ?? '';
    this.download(`${this.fileName(document.name)}.erd`, text, 'text/plain');
  }

  exportJson(): void {
    const document = this.diagram.document();
    if (!document) {
      this.ui.notify('Open or create a diagram first');
      return;
    }
    this.download(
      `${this.fileName(document.name)}.json`,
      JSON.stringify(document, null, 2),
      'application/json',
    );
  }

  openExportDialog(mode: ExportDialogMode): void {
    const document = this.diagram.document();
    if (!document) {
      this.ui.notify('Open or create a diagram first');
      return;
    }
    this.dialog.open(ExportDialog, {
      data: { document, mode },
      width: '1100px',
      maxWidth: '96vw',
      panelClass: 'export-dialog-panel',
    });
  }

  async exportDiagram(format: 'PNG' | 'SVG' | 'PDF'): Promise<void> {
    if (!this.canvas) {
      this.ui.notify('Switch to Canvas or Both mode to export the diagram');
      return;
    }
    try {
      await this.canvas.exportDiagram(format);
      this.ui.notify(`Diagram exported as ${format}`);
    } catch (error) {
      this.ui.notify(error instanceof Error ? error.message : `Could not export ${format}`);
    }
  }

  exportAllSql(): void {
    this.openExportDialog('SQL');
  }

  async share(): Promise<void> {
    try {
      await navigator.clipboard.writeText(globalThis.location.href);
      this.ui.notify('Workspace link copied to clipboard');
    } catch {
      this.ui.notify('Clipboard unavailable — copy the URL from the address bar');
    }
  }

  private fileName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'diagram';
  }

  private download(name: string, contents: string, type: string): void {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const anchor = globalThis.document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    this.diagram.clear();
    await this.router.navigateByUrl('/login');
  }

  newProject(): void {
    const data: NameDialogData = {
      title: 'New project',
      submitLabel: 'Create project',
      nameLabel: 'Project name',
    };
    this.dialog
      .open(NameDialog, { data, width: '420px' })
      .afterClosed()
      .subscribe((result: NameDialogResult | undefined) => {
        if (result) {
          void this.projects.createProject(result.name, result.description);
        }
      });
  }

  renameProject(project: ProjectDto): void {
    const data: NameDialogData = {
      title: 'Rename project',
      submitLabel: 'Save',
      nameLabel: 'Project name',
      initialName: project.name,
      initialDescription: project.description,
    };
    this.dialog
      .open(NameDialog, { data, width: '420px' })
      .afterClosed()
      .subscribe(async (result: NameDialogResult | undefined) => {
        if (!result) {
          return;
        }
        try {
          await firstValueFrom(
            this.service.updateProject(project.id, {
              name: result.name,
              description: result.description,
            }),
          );
          await this.projects.load();
          this.ui.notify('Project renamed');
        } catch {
          this.ui.notify('Could not rename the project');
        }
      });
  }

  newDiagram(): void {
    if (!this.projects.activeProjectId()) {
      this.ui.notify('Create or select a project first');
      return;
    }
    const data: NameDialogData = {
      title: 'New diagram',
      submitLabel: 'Create diagram',
      nameLabel: 'Diagram name',
      showDatabaseType: true,
    };
    this.dialog
      .open(NameDialog, { data, width: '420px' })
      .afterClosed()
      .subscribe((result: NameDialogResult | undefined) => {
        if (result) {
          void this.projects.createDiagram(
            result.name,
            result.description,
            result.databaseType ?? 'POSTGRESQL',
          );
        }
      });
  }

  async openDiagram(summary: DiagramSummaryDto): Promise<void> {
    if (this.diagram.dirty()) {
      const confirmed = await this.confirm({
        title: 'Unsaved changes',
        message: `Discard edits to "${this.diagram.document()?.name}" and open "${summary.name}"?`,
        confirmLabel: 'Discard and open',
      });
      if (!confirmed) {
        return;
      }
    }
    await this.projects.openDiagram(summary.id);
  }

  async save(): Promise<void> {
    if (!this.diagram.hasDocument()) {
      this.ui.notify('Open or create a diagram first');
      return;
    }
    const saved = await this.diagram.save();
    if (saved) {
      this.ui.notify('Diagram saved');
      const projectId = this.projects.activeProjectId();
      if (projectId) {
        await this.projects.loadDiagrams(projectId);
      }
    } else {
      this.ui.notify(this.diagram.error() ?? 'Save failed');
    }
  }

  undo(): void {
    this.diagram.undo();
  }

  redo(): void {
    this.diagram.redo();
  }

  async deleteDiagram(summary: DiagramSummaryDto): Promise<void> {
    const confirmed = await this.confirm({
      title: 'Delete diagram',
      message: `Delete "${summary.name}" and all of its tables and relationships?`,
      confirmLabel: 'Delete diagram',
    });
    if (confirmed) {
      await this.projects.deleteDiagram(summary.id);
      this.ui.notify('Diagram deleted');
    }
  }

  async deleteProject(project: ProjectDto): Promise<void> {
    const confirmed = await this.confirm({
      title: 'Delete project',
      message: `Delete "${project.name}" and all of its diagrams? This cannot be undone.`,
      confirmLabel: 'Delete project',
    });
    if (confirmed) {
      await this.projects.deleteProject(project.id);
      this.ui.notify('Project deleted');
    }
  }

  private async confirm(data: ConfirmDialogData): Promise<boolean> {
    const result = await firstValueFrom(
      this.dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
        data,
        width: '420px',
      }).afterClosed(),
    );
    return result === true;
  }
}
