import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api.client';
import type {
  DiagramDocumentDto,
  ExcelPreviewResponse,
  ExportRequest,
  ExportValidationResponse,
  SqlPreviewResponse,
} from '../../core/api/api.models';

export interface ExportOptions {
  serviceIds?: string[];
  tableIds?: string[];
  sheetMappings?: Record<string, string>;
  serviceId?: string | null;
}

/** Reusable client for the backend validation, preview and download endpoints. */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly api = inject(ApiClient);

  validate(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<ExportValidationResponse> {
    return firstValueFrom(this.api.post<ExportValidationResponse>('export/validate', this.request(document, options)));
  }

  previewExcel(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<ExcelPreviewResponse> {
    return firstValueFrom(
      this.api.post<ExcelPreviewResponse>('export/excel/preview', this.request(document, options)),
    );
  }

  downloadExcel(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<void> {
    return this.download('export/excel', this.request(document, options), `${this.fileName(document.name)}.xlsx`);
  }

  previewSql(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<SqlPreviewResponse> {
    return firstValueFrom(this.api.post<SqlPreviewResponse>('export/sql/preview', this.request(document, options)));
  }

  downloadSql(document: DiagramDocumentDto, fileName: string, serviceId: string): Promise<void> {
    return this.download(
      'export/sql',
      this.request(document, { serviceId }),
      fileName.endsWith('.sql') ? fileName : `${fileName}.sql`,
    );
  }

  downloadSqlZip(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<void> {
    return this.download('export/sql/zip', this.request(document, options), `${this.fileName(document.name)}-sql.zip`);
  }

  private download(path: string, body: ExportRequest, fileName: string): Promise<void> {
    return firstValueFrom(this.api.postBlob(path, body)).then((blob) => {
      const url = URL.createObjectURL(blob);
      const anchor = globalThis.document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      globalThis.document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  private request(document: DiagramDocumentDto, options: ExportOptions): ExportRequest {
    return {
      document,
      serviceIds: options.serviceIds ?? [],
      tableIds: options.tableIds ?? [],
      sheetMappings: options.sheetMappings ?? {},
      serviceId: options.serviceId ?? null,
    };
  }

  private fileName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'database-design';
  }
}
