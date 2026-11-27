import { Component, inject, type OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { apiError } from '../../core/api/api.client';
import type {
  DiagramDocumentDto,
  ExcelPreviewResponse,
  ExportIssue,
  ExportValidationResponse,
  ServiceMeta,
  SqlFileDto,
  SqlPreviewResponse,
} from '../../core/api/api.models';
import { ExportService } from './export.service';

export type ExportDialogMode = 'EXCEL' | 'SQL';

export interface ExportDialogData {
  document: DiagramDocumentDto;
  mode: ExportDialogMode;
}

interface ExportServiceOption {
  id: string;
  name: string;
  tableCount: number;
  metadata: Record<string, string>;
}

/** Preview and download dialog for Excel/SQL exports from the current document. */
@Component({
  selector: 'app-export-dialog',
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatDividerModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  template: `
    <h2 mat-dialog-title>
      <mat-icon>file_download</mat-icon>
      {{ data.mode === 'EXCEL' ? 'Export database design to Excel' : 'Export PostgreSQL schema' }}
    </h2>

    <mat-dialog-content class="dialog-body">
      @if (loading) {
        <div class="loading"><mat-spinner diameter="30" /><span>Preparing export preview…</span></div>
      }

      @if (error) {
        <div class="issue error"><mat-icon>error</mat-icon><span>{{ error }}</span></div>
      }

      @if (validation) {
        <div class="summary">
          <span><b>{{ validation.tableCount }}</b> tables</span>
          <span><b>{{ validation.columnCount }}</b> columns</span>
          <span><b>{{ validation.databaseRelationshipCount }}</b> DB FKs</span>
          <span><b>{{ validation.applicationRelationshipCount }}</b> app joins</span>
        </div>

        @for (issue of issues; track issue.code + issue.message) {
          <div class="issue" [class.error]="issue.severity === 'ERROR'"
               [class.warning]="issue.severity === 'WARNING'">
            <mat-icon>{{ issue.severity === 'ERROR' ? 'error' : 'warning' }}</mat-icon>
            <span><b>{{ issue.code }}</b> — {{ issue.message }}</span>
          </div>
        }

        @if (issuesWithWarnings) {
          <label class="acknowledge">
            <mat-checkbox [checked]="warningAccepted"
                          (change)="warningAccepted = $event.checked"></mat-checkbox>
            I understand these warnings and want to continue the export.
          </label>
        }
      }

      @if (data.mode === 'EXCEL' && excelPreview) {
        <mat-divider />
        <h3>Worksheet mapping</h3>
        <p class="hint">Template: <b>{{ excelPreview.templateName }}</b>. All original worksheets are preserved.</p>
        <div class="service-list">
          @for (service of services; track service.id) {
            <div class="service-row">
              <mat-checkbox [checked]="isServiceSelected(service.id)"
                            (change)="toggleService(service.id, $event.checked)"></mat-checkbox>
              <div class="service-info">
                <b>{{ service.name }}</b>
                <small>{{ service.tableCount }} tables</small>
              </div>
              <mat-select [value]="mappingFor(service.id)" (selectionChange)="setMapping(service.id, $event.value)"
                          [disabled]="!isServiceSelected(service.id)" aria-label="Worksheet">
                @for (sheet of templateSheets; track sheet) {
                  <mat-option [value]="sheet">{{ sheet }}</mat-option>
                }
                <mat-option value="__NEW__">Create new worksheet</mat-option>
              </mat-select>
            </div>
          }
        </div>

        <div class="sheet-preview">
          @for (sheet of excelPreview.sheets; track sheet.name) {
            @if (sheet.entities.length > 0 || sheet.generated) {
              <div class="sheet-card">
                <div class="sheet-title">
                  <b>{{ sheet.name }}</b>
                  @if (sheet.generated) { <span class="pill">new</span> }
                </div>
                <small>{{ sheet.headers.join(' · ') }}</small>
                @for (entity of sheet.entities; track entity) {
                  <span class="entity-chip">{{ entity }}</span>
                }
              </div>
            }
          }
        </div>
      }

      @if (data.mode === 'SQL' && sqlPreview) {
        <mat-divider />
        <h3>Service databases</h3>
        @if (sqlPreview.files.length === 0) {
          <p class="hint">No services or tables are available to export.</p>
        }
        <div class="sql-layout">
          <div class="file-list">
            @for (file of sqlPreview.files; track file.serviceId) {
              <div class="file-item" [class.active]="activeFileId === file.serviceId">
                <mat-checkbox [checked]="isServiceSelected(file.serviceId)"
                              (change)="toggleService(file.serviceId, $event.checked)"></mat-checkbox>
                <button mat-button class="file-select" (click)="activeFileId = file.serviceId">
                  <mat-icon>description</mat-icon>
                  <span>{{ file.serviceName }}</span>
                </button>
                <small>{{ file.tableCount }}t / {{ file.foreignKeyCount }}fk</small>
              </div>
            }
          </div>
          <div class="sql-preview">
            @if (activeFile) {
              <div class="preview-head">
                <b>{{ activeFile.fileName }}</b>
                <span>{{ activeFile.sql.length }} characters</span>
              </div>
              <pre>{{ activeFile.sql }}</pre>
            } @else {
              <p class="hint">Select a service to preview its SQL.</p>
            }
          </div>
        </div>
      }
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button (click)="dialog.close()">Cancel</button>
      @if (data.mode === 'EXCEL') {
        <button mat-flat-button color="primary" [disabled]="!canExportExcel" (click)="downloadExcel()">
          <mat-icon>download</mat-icon> Download .xlsx
        </button>
      } @else {
        <button mat-button [disabled]="!activeFile" (click)="copySql()">
          <mat-icon>content_copy</mat-icon> Copy SQL
        </button>
        <button mat-button [disabled]="!canDownloadActiveSql" (click)="downloadSelectedSql()">
          <mat-icon>download</mat-icon> Download .sql
        </button>
        <button mat-flat-button color="primary" [disabled]="!canExport" (click)="downloadSqlZip()">
          <mat-icon>folder_zip</mat-icon> Download all as ZIP
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host { display: block; width: min(1100px, 94vw); }
    h2[mat-dialog-title] { display: flex; align-items: center; gap: 8px; }
    .dialog-body { min-height: 420px; max-height: 68vh; color: #c9d1d9; }
    .loading { display: flex; align-items: center; gap: 14px; padding: 40px; color: #8b949e; }
    .summary { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .summary span { background: #161b22; border: 1px solid #30363d; border-radius: 999px; padding: 5px 12px; font-size: 12px; }
    .summary b { color: #58a6ff; }
    .issue { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border-radius: 6px; margin: 6px 0; font-size: 12px; }
    .issue mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .issue.error { background: #3d1418; color: #ffb4b4; }
    .issue.warning { background: #3a2c10; color: #f0c674; }
    .acknowledge { display: flex; align-items: center; gap: 8px; padding: 8px 4px; font-size: 13px; }
    .hint { color: #8b949e; font-size: 12px; }
    h3 { font-size: 14px; margin: 18px 0 8px; color: #f0f6fc; }
    .service-list { display: grid; gap: 8px; }
    .service-row { display: grid; grid-template-columns: 42px 1fr 260px; align-items: center; gap: 8px;
      background: #161b22; border: 1px solid #30363d; border-radius: 6px; padding: 6px 10px; }
    .service-info { display: flex; flex-direction: column; font-size: 13px; }
    .service-info small { color: #8b949e; }
    .sheet-preview { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; margin-top: 14px; }
    .sheet-card { background: #0d1117; border: 1px solid #30363d; border-radius: 6px; padding: 10px; }
    .sheet-title { display: flex; align-items: center; gap: 8px; }
    .sheet-card small { display: block; color: #8b949e; margin: 4px 0 8px; }
    .pill { background: #1f6feb; color: white; border-radius: 999px; padding: 1px 7px; font-size: 10px; }
    .entity-chip { display: inline-block; background: #1c2128; border: 1px solid #30363d; border-radius: 4px;
      padding: 2px 7px; margin: 2px; font-size: 11px; font-family: monospace; }
    .sql-layout { display: grid; grid-template-columns: 260px 1fr; gap: 12px; }
    .file-list { display: grid; align-content: start; gap: 4px; }
    .file-item { display: flex; align-items: center; gap: 4px; width: 100%; border-radius: 6px; }
    .file-item.active { background: #1f6feb33; }
    .file-select { flex: 1; justify-content: flex-start !important; text-align: left; min-width: 0; }
    .file-item small { margin-left: auto; color: #8b949e; white-space: nowrap; }
    .sql-preview { background: #0d1117; border: 1px solid #30363d; border-radius: 6px; overflow: hidden; }
    .preview-head { display: flex; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid #30363d; font-size: 12px; }
    .sql-preview pre { margin: 0; padding: 12px; max-height: 340px; overflow: auto; font-size: 11px; line-height: 1.5; color: #a5d6ff; }
  `,
})
export class ExportDialog implements OnInit {
  readonly data = inject<ExportDialogData>(MAT_DIALOG_DATA);
  readonly dialog = inject(MatDialogRef<ExportDialog>);
  private readonly exportService = inject(ExportService);
  private readonly snackBar = inject(MatSnackBar);

  loading = true;
  error: string | null = null;
  validation: ExportValidationResponse | null = null;
  excelPreview: ExcelPreviewResponse | null = null;
  sqlPreview: SqlPreviewResponse | null = null;
  warningAccepted = false;
  activeFileId: string | null = null;
  selectedServices = new Set<string>();
  sheetMappings: Record<string, string> = {};

  async ngOnInit(): Promise<void> {
    try {
      this.validation = await this.exportService.validate(this.data.document);
      this.services.forEach((service) => this.selectedServices.add(service.id));
      const options = { serviceIds: [...this.selectedServices] };
      if (this.data.mode === 'EXCEL') {
        this.excelPreview = await this.exportService.previewExcel(this.data.document);
        this.services.forEach((service) => {
          this.sheetMappings[service.id] = this.mappingFor(service.id);
        });
      } else {
        this.sqlPreview = await this.exportService.previewSql(this.data.document, options);
        this.activeFileId = this.sqlPreview.files[0]?.serviceId ?? null;
      }
    } catch (error) {
      this.error = this.message(error);
    } finally {
      this.loading = false;
    }
  }

  get services(): ExportServiceOption[] {
    const canvasServices: ServiceMeta[] = this.data.document.canvas.services ?? [];
    const tableMeta = this.data.document.canvas.tableMeta ?? {};
    const known = new Set(canvasServices.map((service) => service.id));
    const options = canvasServices.map((service) => ({
      id: service.id,
      name: service.name,
      tableCount: (service.tableIds ?? []).length,
      metadata: service.metadata ?? {},
    }));
    const unassigned = this.data.document.tables.filter((table) => {
      const serviceId = tableMeta[table.id]?.serviceId;
      return !serviceId || !known.has(serviceId);
    }).length;
    if (unassigned > 0 || options.length === 0) {
      options.push({
        id: 'default',
        name: 'Default (unassigned)',
        tableCount: unassigned || this.data.document.tables.length,
        metadata: {},
      });
    }
    return options;
  }

  get templateSheets(): string[] {
    return (this.excelPreview?.sheets ?? [])
      .filter((sheet) => !sheet.generated)
      .map((sheet) => sheet.name);
  }

  get issues(): ExportIssue[] {
    return [...(this.validation?.errors ?? []), ...(this.validation?.warnings ?? [])];
  }

  get issuesWithWarnings(): boolean {
    return (this.validation?.warnings.length ?? 0) > 0;
  }

  get canExport(): boolean {
    return !!this.validation?.valid
      && !this.loading
      && (!this.issuesWithWarnings || this.warningAccepted)
      && this.selectedServices.size > 0;
  }

  get canExportExcel(): boolean {
    return this.canExport && !!this.excelPreview;
  }

  get activeFile(): SqlFileDto | null {
    return this.sqlPreview?.files.find((file) => file.serviceId === this.activeFileId) ?? null;
  }

  get canDownloadActiveSql(): boolean {
    return !!this.activeFile && this.canExport && this.isServiceSelected(this.activeFile.serviceId);
  }

  isServiceSelected(id: string): boolean {
    return this.selectedServices.has(id);
  }

  toggleService(id: string, checked: boolean): void {
    if (checked) {
      this.selectedServices.add(id);
    } else {
      this.selectedServices.delete(id);
    }
    if (this.data.mode === 'EXCEL') {
      void this.refreshExcelPreview();
    }
  }

  mappingFor(id: string): string {
    const service = this.services.find((item) => item.id === id);
    if (!service) {
      return '__NEW__';
    }
    const explicit = this.sheetMappings[id];
    if (explicit) {
      return explicit;
    }
    const fromMeta = service.metadata['sheet'] ?? service.metadata['worksheet'];
    if (fromMeta && this.templateSheets.includes(fromMeta)) {
      return fromMeta;
    }
    if (this.templateSheets.includes(service.name)) {
      return service.name;
    }
    return id === 'default' ? 'Ref Entities' : '__NEW__';
  }

  async setMapping(serviceId: string, sheetName: string): Promise<void> {
    this.sheetMappings = { ...this.sheetMappings, [serviceId]: sheetName };
    await this.refreshExcelPreview();
  }

  async downloadExcel(): Promise<void> {
    await this.run(async () => {
      await this.exportService.downloadExcel(this.data.document, this.options());
      this.snackBar.open('Excel workbook downloaded', 'OK', { duration: 3000 });
    });
  }

  async downloadSelectedSql(): Promise<void> {
    const file = this.activeFile;
    if (!file) {
      return;
    }
    await this.run(async () => {
      await this.exportService.downloadSql(this.data.document, file.fileName, file.serviceId);
      this.snackBar.open(`${file.fileName} downloaded`, 'OK', { duration: 3000 });
    });
  }

  async downloadSqlZip(): Promise<void> {
    await this.run(async () => {
      await this.exportService.downloadSqlZip(this.data.document, this.options());
      this.snackBar.open('SQL scripts ZIP downloaded', 'OK', { duration: 3000 });
    });
  }

  async copySql(): Promise<void> {
    const file = this.activeFile;
    if (!file) {
      return;
    }
    try {
      await navigator.clipboard.writeText(file.sql);
      this.snackBar.open('SQL copied to clipboard', 'OK', { duration: 2000 });
    } catch {
      this.error = 'Clipboard unavailable — select the preview text and copy manually';
    }
  }

  private options() {
    return {
      serviceIds: [...this.selectedServices],
      tableIds: [] as string[],
      sheetMappings: this.sheetMappings,
    };
  }

  private async refreshExcelPreview(): Promise<void> {
    try {
      this.excelPreview = await this.exportService.previewExcel(this.data.document, this.options());
      this.error = null;
    } catch (error) {
      this.error = this.message(error);
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.loading = true;
    try {
      await action();
    } catch (error) {
      this.error = this.message(error);
    } finally {
      this.loading = false;
    }
  }

  private message(error: unknown): string {
    const api = apiError(error);
    return api.message;
  }
}
