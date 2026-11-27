import { Component, HostListener, inject, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { DiagramSummaryDto, ProjectDto } from '../../core/api/api.models';
import { AuthStore } from '../../state/auth.store';
import { DiagramStore } from '../../state/diagram.store';
import { ProjectStore } from '../../state/project.store';
import { UiStore } from '../../state/ui.store';
import {
  ConfirmDialog,
  type ConfirmDialogData,
} from '../diagram/confirm-dialog';
import { DiagramCanvas } from '../diagram/diagram-canvas';
import { DiagramService } from '../diagram/diagram.service';
import { NameDialog, type NameDialogData, type NameDialogResult } from '../diagram/name-dialog';
import { PropertiesPanel } from '../diagram/properties-panel';
import { HealthPanel } from '../health/health-panel';

@Component({
  selector: 'app-workspace',
  imports: [
    DiagramCanvas,
    HealthPanel,
    PropertiesPanel,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatToolbarModule,
    MatTooltipModule,
  ],
  templateUrl: './workspace.html',
  styleUrl: './workspace.scss',
})
export class Workspace implements OnInit {
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly service = inject(DiagramService);
  readonly auth = inject(AuthStore);
  readonly ui = inject(UiStore);
  readonly projects = inject(ProjectStore);
  readonly diagram = inject(DiagramStore);

  private resizing: 'left' | 'right' | null = null;

  ngOnInit(): void {
    void this.auth.loadCurrentUser();
    void this.projects.load();
  }

  startResize(event: MouseEvent, side: 'left' | 'right'): void {
    event.preventDefault();
    this.resizing = side;
  }

  @HostListener('document:mousemove', ['$event'])
  onResizeMove(event: MouseEvent): void {
    if (this.resizing === 'left') {
      this.ui.setLeftSidebarWidth(event.clientX);
    } else if (this.resizing === 'right') {
      this.ui.setRightSidebarWidth(window.innerWidth - event.clientX);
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

  toggleFocusCanvas(): void {
    if (this.ui.leftSidebarOpen() || this.ui.rightSidebarOpen()) {
      this.ui.focusCanvas();
    } else {
      this.ui.restorePanels();
    }
  }

  get canvasFocused(): boolean {
    return !this.ui.leftSidebarOpen() && !this.ui.rightSidebarOpen();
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
