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

        @if (selectedServices.size === 0) {
          <p class="hint">Select at least one service to preview its worksheets.</p>
        } @else {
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
    h2[mat-dialog-title] { display: flex; align-items: center; gap: 9px; color: #24345c; }
    h2[mat-dialog-title] mat-icon { color: #465db6; }
    .dialog-body { min-height: 420px; max-height: 68vh; color: #435371; }
    .loading { display: flex; align-items: center; gap: 14px; padding: 28px; color: #6b7891; }
    .summary { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .summary span { background: #f5f7fc; border: 1px solid #e1e7f2; border-radius: 999px; padding: 5px 12px; font-size: 12px; }
    .summary b { color: #3f51b5; }
    .issue { display: flex; gap: 8px; align-items: flex-start; padding: 9px 11px; border: 1px solid transparent; border-radius: 10px; margin: 6px 0; font-size: 12px; }
    .issue mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .issue.error { background: #fff1f1; border-color: #f5d2d2; color: #a52c3b; }
    .issue.warning { background: #fff8e9; border-color: #f0dfb8; color: #805600; }
    .acknowledge { display: flex; align-items: center; gap: 8px; padding: 8px 4px; font-size: 13px; }
    .hint { color: #73809a; font-size: 12px; }
    h3 { font-size: 14px; margin: 18px 0 8px; color: #28385f; }
    .service-list { display: grid; gap: 8px; }
    .service-row { display: grid; grid-template-columns: 42px 1fr 260px; align-items: center; gap: 8px;
      background: #fff; border: 1px solid #e1e7f2; border-radius: 11px; padding: 7px 10px; }
    .service-info { display: flex; flex-direction: column; font-size: 13px; }
    .service-info small { color: #7d89a0; }
    .sheet-preview { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; margin-top: 14px; }
    .sheet-card { background: #f8faff; border: 1px solid #e1e7f2; border-radius: 11px; padding: 11px; }
    .sheet-title { display: flex; align-items: center; gap: 8px; }
    .sheet-card small { display: block; color: #73809a; margin: 4px 0 8px; }
    .pill { background: #e7ecff; color: #3f51b5; border-radius: 999px; padding: 2px 8px; font-size: 10px; font-weight: 700; }
    .entity-chip { display: inline-block; background: #fff; border: 1px solid #dfe6f2; border-radius: 6px;
      padding: 3px 8px; margin: 2px; color: #40516f; font-size: 11px; font-family: monospace; }
    .sql-layout { display: grid; grid-template-columns: 260px 1fr; gap: 12px; }
    .file-list { display: grid; align-content: start; gap: 4px; }
    .file-item { display: flex; align-items: center; gap: 4px; width: 100%; border-radius: 6px; }
    .file-item.active { background: #eef2ff; }
    .file-select { flex: 1; justify-content: flex-start !important; text-align: left; min-width: 0; }
    .file-item small { margin-left: auto; color: #73809a; white-space: nowrap; }
    .sql-preview { background: #f8faff; border: 1px solid #e1e7f2; border-radius: 10px; overflow: hidden; }
    .preview-head { display: flex; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid #e1e7f2; font-size: 12px; }
    .sql-preview pre { margin: 0; padding: 12px; max-height: 340px; overflow: auto; font-size: 11px; line-height: 1.5; color: #315a82; }
    @media (max-width: 680px) {
      .dialog-body { min-height: 0; }
      .service-row { grid-template-columns: 36px minmax(0, 1fr); }
      .service-row mat-select { grid-column: 2; }
      .sql-layout { grid-template-columns: 1fr; }
    }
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
  private excelPreviewRequest = 0;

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
      if (this.selectedServices.size === 0) {
        this.excelPreviewRequest++;
        this.loading = false;
        this.error = null;
        return;
      }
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
    const requestId = ++this.excelPreviewRequest;
    this.loading = true;
    try {
      const preview = await this.exportService.previewExcel(this.data.document, this.options());
      if (requestId === this.excelPreviewRequest) {
        this.excelPreview = preview;
        this.error = null;
      }
    } catch (error) {
      if (requestId === this.excelPreviewRequest) {
        this.excelPreview = null;
        this.error = this.message(error);
      }
    } finally {
      if (requestId === this.excelPreviewRequest) {
        this.loading = false;
      }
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
