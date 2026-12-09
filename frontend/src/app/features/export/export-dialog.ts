import { Component, computed, inject, signal, type OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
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
}

/** Preview and download dialog for Excel/SQL exports from the current document. */
@Component({
  selector: 'app-export-dialog',
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatDividerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
  ],
  template: `
    <h2 mat-dialog-title>
      <mat-icon>file_download</mat-icon>
      {{ data.mode === 'EXCEL' ? 'Export database design to Excel' : 'Export PostgreSQL schema' }}
    </h2>

    <mat-dialog-content class="dialog-body">
      @if (loading()) {
        <div class="loading"><mat-spinner diameter="30" /><span>Preparing export preview…</span></div>
      }

      @if (error(); as loadError) {
        <div class="issue error"><mat-icon>error</mat-icon><span>{{ loadError }}</span></div>
      }

      @if (validation(); as summary) {
        <div class="summary">
          <span><b>{{ summary.tableCount }}</b> tables</span>
          <span><b>{{ summary.columnCount }}</b> columns</span>
          <span><b>{{ summary.databaseRelationshipCount }}</b> DB FKs</span>
          <span><b>{{ summary.applicationRelationshipCount }}</b> app joins</span>
        </div>

        @for (issue of issues(); track issue.code + issue.message) {
          <div class="issue" [class.error]="issue.severity === 'ERROR'"
               [class.warning]="issue.severity === 'WARNING'">
            <mat-icon>{{ issue.severity === 'ERROR' ? 'error' : 'warning' }}</mat-icon>
            <span><b>{{ issue.code }}</b> — {{ issue.message }}</span>
          </div>
        }

        @if (issuesWithWarnings()) {
          <label class="acknowledge">
            <mat-checkbox [checked]="warningAccepted()"
                          (change)="warningAccepted.set($event.checked)"></mat-checkbox>
            I understand these warnings and want to continue the export.
          </label>
        }
      }

      @if (data.mode === 'EXCEL' && error()) {
        <button mat-button (click)="retryExcelPreview()">Retry preview</button>
      }

      @if (data.mode === 'EXCEL' && excelPreview(); as preview) {
        <mat-divider />
        <p class="hint">Template: <b>{{ preview.templateName }}</b></p>
        <div class="summary">
          <span><b>{{ preview.worksheetCount }}</b> worksheets</span>
          <span><b>{{ preview.serviceCount }}</b> services</span>
          <span><b>{{ preview.unassignedTableCount }}</b> unassigned tables</span>
        </div>
        <h3>Services to export</h3>
        <div class="service-list">
          @for (service of services(); track service.id) {
            <div class="service-row">
              <mat-checkbox [checked]="isServiceSelected(service.id)"
                            (change)="toggleService(service.id, $event.checked)"></mat-checkbox>
              <div class="service-info">
                <b>{{ service.name }}</b>
                <small>{{ service.tableCount }} tables</small>
              </div>
            </div>
          }
        </div>

        @if (selectedServices().size === 0) {
          <p class="hint">Select at least one service to preview its worksheets.</p>
        } @else {
          <div class="sheet-preview">
            @for (sheet of preview.sheets; track sheet.name) {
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

      @if (data.mode === 'SQL' && sqlPreview(); as sql) {
        <mat-divider />
        <h3>Service databases</h3>
        @if (sql.files.length === 0) {
          <p class="hint">No services or tables are available to export.</p>
        }
        <div class="sql-layout">
          <div class="file-list">
            @for (file of sql.files; track file.serviceId) {
              <div class="file-item" [class.active]="activeFileId() === file.serviceId">
                <mat-checkbox [checked]="isServiceSelected(file.serviceId)"
                              (change)="toggleService(file.serviceId, $event.checked)"></mat-checkbox>
                <button mat-button class="file-select" (click)="activeFileId.set(file.serviceId)">
                  <mat-icon>description</mat-icon>
                  <span>{{ file.serviceName }}</span>
                </button>
                <small>{{ file.tableCount }}t / {{ file.foreignKeyCount }}fk</small>
              </div>
            }
          </div>
          <div class="sql-preview">
            @if (activeFile(); as file) {
              <div class="preview-head">
                <b>{{ file.fileName }}</b>
                <span>{{ file.sql.length }} characters</span>
              </div>
              <pre>{{ file.sql }}</pre>
            } @else {
              <p class="hint">Select a service to preview its SQL.</p>
            }
          </div>
        </div>
      }

      <mat-divider />
      <div class="file-name-row">
        <mat-form-field appearance="outline" class="file-name-field" subscriptSizing="dynamic">
          <mat-label>Download file name</mat-label>
          <input matInput [value]="fileBaseName()" (input)="setFileBaseName($event)"
                 (change)="normalizeFileBaseName()"
                 maxlength="120" aria-label="Download file name" />
          <span matTextSuffix class="file-ext">.{{ fileExtension() }}</span>
        </mat-form-field>
      </div>
      @if (!fileNameValid()) {
        <div class="issue error"><mat-icon>error</mat-icon><span>Enter a file name.</span></div>
      }
      @if (data.mode === 'SQL') {
        <p class="hint">The ZIP archive saves as <b>{{ zipFileName() }}</b>.</p>
      }
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button (click)="dialog.close()">Cancel</button>
      @if (data.mode === 'EXCEL') {
        <button mat-flat-button color="primary" [disabled]="!canExportExcel()" (click)="downloadExcel()">
          <mat-icon>download</mat-icon> Download .xlsx
        </button>
      } @else {
        <button mat-button [disabled]="!activeFile()" (click)="copySql()">
          <mat-icon>content_copy</mat-icon> Copy SQL
        </button>
        <button mat-button [disabled]="!canDownloadActiveSql()" (click)="downloadSelectedSql()">
          <mat-icon>download</mat-icon> Download .sql
        </button>
        <button mat-flat-button color="primary" [disabled]="!canExport()" (click)="downloadSqlZip()">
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
    .file-name-row { display: flex; justify-content: flex-end; margin-top: 14px; }
    .file-name-field { width: min(380px, 100%); }
    .file-ext { color: #5d6d8f; padding-right: 4px; }
    h3 { font-size: 14px; margin: 18px 0 8px; color: #28385f; }
    .service-list { display: grid; gap: 8px; }
    .service-row { display: grid; grid-template-columns: 42px 1fr; align-items: center; gap: 8px;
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
      .sql-layout { grid-template-columns: 1fr; }
    }
  `,
})
export class ExportDialog implements OnInit {
  readonly data = inject<ExportDialogData>(MAT_DIALOG_DATA);
  readonly dialog = inject(MatDialogRef<ExportDialog>);
  private readonly exportService = inject(ExportService);
  private readonly snackBar = inject(MatSnackBar);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly validation = signal<ExportValidationResponse | null>(null);
  readonly excelPreview = signal<ExcelPreviewResponse | null>(null);
  readonly sqlPreview = signal<SqlPreviewResponse | null>(null);
  readonly warningAccepted = signal(false);
  readonly activeFileId = signal<string | null>(null);
  readonly selectedServices = signal<ReadonlySet<string>>(new Set<string>());
  readonly fileBaseName = signal(this.defaultFileBaseName());
  private excelPreviewRequest = 0;

  readonly services = computed<ExportServiceOption[]>(() => {
    const canvasServices: ServiceMeta[] = this.data.document.canvas.services ?? [];
    const tableMeta = this.data.document.canvas.tableMeta ?? {};
    const known = new Set(canvasServices.map((service) => service.id));
    const options = canvasServices.map((service) => ({
      id: service.id,
      name: service.name,
      tableCount: (service.tableIds ?? []).length,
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
      });
    }
    return options;
  });

  readonly issues = computed<ExportIssue[]>(() => {
    const all = [
      ...(this.validation()?.errors ?? []),
      ...(this.validation()?.warnings ?? []),
      ...(this.excelPreview()?.issues ?? []),
    ];
    return [...new Map(all.map((issue) => [`${issue.code}:${issue.message}`, issue])).values()];
  });

  readonly issuesWithWarnings = computed(() =>
    this.issues().some((issue) => issue.severity === 'WARNING'));

  readonly canExport = computed(() =>
    !!this.validation()?.valid
    && !this.loading()
    && (!this.issuesWithWarnings() || this.warningAccepted())
    && this.selectedServices().size > 0
    && this.fileNameValid());

  readonly canExportExcel = computed(() => this.canExport() && !!this.excelPreview());

  readonly activeFile = computed<SqlFileDto | null>(() =>
    this.sqlPreview()?.files.find((file) => file.serviceId === this.activeFileId()) ?? null);

  readonly canDownloadActiveSql = computed(() => {
    const file = this.activeFile();
    return !!file && this.canExport() && this.isServiceSelected(file.serviceId);
  });

  readonly fileExtension = computed(() => (this.data.mode === 'EXCEL' ? 'xlsx' : 'sql'));

  /** File name typed by the user with characters the OS rejects removed. */
  readonly sanitizedFileBaseName = computed(() => this.sanitizeFileName(this.fileBaseName()));

  readonly downloadFileName = computed(() =>
    `${this.sanitizedFileBaseName() || 'database-design'}.${this.fileExtension()}`);

  readonly zipFileName = computed(() =>
    `${this.sanitizedFileBaseName() || 'database-design'}.zip`);

  readonly fileNameValid = computed(() => this.sanitizedFileBaseName().length > 0);

  async ngOnInit(): Promise<void> {
    this.selectedServices.set(new Set(this.services().map((service) => service.id)));
    if (this.data.mode === 'EXCEL') {
      await this.refreshExcelPreview();
      return;
    }

    try {
      this.validation.set(await this.exportService.validate(this.data.document));
      const options = { serviceIds: [...this.selectedServices()] };
      this.sqlPreview.set(await this.exportService.previewSql(this.data.document, options));
      this.activeFileId.set(this.sqlPreview()?.files[0]?.serviceId ?? null);
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.loading.set(false);
    }
  }

  isServiceSelected(id: string): boolean {
    return this.selectedServices().has(id);
  }

  setFileBaseName(event: Event): void {
    this.fileBaseName.set((event.target as HTMLInputElement).value);
  }

  /** On blur, collapse the typed value to the effective base name (no extension). */
  normalizeFileBaseName(): void {
    this.fileBaseName.set(this.sanitizedFileBaseName());
  }

  private defaultFileBaseName(): string {
    return this.data.document.name?.trim() || 'database-design';
  }

  /** Strips path separators, reserved characters and a redundant export extension. */
  private sanitizeFileName(value: string): string {
    return value
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.(xlsx|sql|zip)$/i, '')
      .replace(/[.\s]+$/g, '');
  }

  toggleService(id: string, checked: boolean): void {
    this.warningAccepted.set(false);
    const next = new Set(this.selectedServices());
    if (checked) {
      next.add(id);
    } else {
      next.delete(id);
    }
    this.selectedServices.set(next);
    if (this.data.mode === 'EXCEL') {
      if (next.size === 0) {
        this.excelPreviewRequest++;
        this.loading.set(false);
        this.error.set(null);
        return;
      }
      void this.refreshExcelPreview();
    }
  }

  retryExcelPreview(): void {
    this.error.set(null);
    void this.refreshExcelPreview();
  }

  async downloadExcel(): Promise<void> {
    await this.run(async () => {
      await this.exportService.downloadExcel(
        this.data.document,
        this.options(),
        this.downloadFileName(),
      );
      this.snackBar.open(`${this.downloadFileName()} downloaded`, 'OK', { duration: 3000 });
    });
  }

  async downloadSelectedSql(): Promise<void> {
    const file = this.activeFile();
    if (!file) {
      return;
    }
    await this.run(async () => {
      await this.exportService.downloadSql(
        this.data.document,
        this.downloadFileName(),
        file.serviceId,
      );
      this.snackBar.open(`${this.downloadFileName()} downloaded`, 'OK', { duration: 3000 });
    });
  }

  async downloadSqlZip(): Promise<void> {
    await this.run(async () => {
      await this.exportService.downloadSqlZip(
        this.data.document,
        this.options(),
        this.zipFileName(),
      );
      this.snackBar.open(`${this.zipFileName()} downloaded`, 'OK', { duration: 3000 });
    });
  }

  async copySql(): Promise<void> {
    const file = this.activeFile();
    if (!file) {
      return;
    }
    try {
      await navigator.clipboard.writeText(file.sql);
      this.snackBar.open('SQL copied to clipboard', 'OK', { duration: 2000 });
    } catch {
      this.error.set('Clipboard unavailable — select the preview text and copy manually');
    }
  }

  private options() {
    return {
      serviceIds: [...this.selectedServices()],
      tableIds: [] as string[],
    };
  }

  private async refreshExcelPreview(): Promise<void> {
    const requestId = ++this.excelPreviewRequest;
    this.loading.set(true);
    try {
      const preview = await this.exportService.previewExcel(
        this.data.document,
        this.options(),
      );
      if (requestId === this.excelPreviewRequest) {
        this.excelPreview.set(preview);
        this.setExcelValidation(preview);
        this.error.set(null);
      }
    } catch (error) {
      if (requestId === this.excelPreviewRequest) {
        this.excelPreview.set(null);
        this.validation.set(null);
        this.error.set(this.message(error));
      }
    } finally {
      if (requestId === this.excelPreviewRequest) {
        this.loading.set(false);
      }
    }
  }

  private setExcelValidation(preview: ExcelPreviewResponse): void {
    const relationships = this.data.document.relationships;
    this.validation.set({
      valid: true,
      errors: [],
      warnings: preview.issues.filter((issue) => issue.severity === 'WARNING'),
      tableCount: preview.mappedTables,
      columnCount: preview.mappedColumns,
      databaseRelationshipCount: relationships.filter((item) => item.kind === 'DATABASE').length,
      applicationRelationshipCount: relationships.filter((item) => item.kind !== 'DATABASE').length,
      services: this.services()
        .filter((service) => this.selectedServices().has(service.id))
        .map((service) => service.name),
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.loading.set(true);
    try {
      await action();
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.loading.set(false);
    }
  }

  private message(error: unknown): string {
    const api = apiError(error);
    return api.message;
  }
}
