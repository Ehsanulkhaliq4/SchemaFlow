import { inject, Injectable } from '@angular/core';
import {
  catchError,
  firstValueFrom,
  Observable,
  throwError,
  TimeoutError,
  timeout,
} from 'rxjs';
import { ApiClient } from '../../core/api/api.client';
import type {
  DiagramDocumentDto,
  ExcelPreviewResponse,
  ExportRequest,
  ExportValidationResponse,
  SqlPreviewResponse,
} from '../../core/api/api.models';

const EXPORT_REQUEST_TIMEOUT_MS = 60_000;
const EXCEL_PREVIEW_TIMEOUT_MS = 20_000;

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
    return this.request(
      this.api.post<ExportValidationResponse>('export/validate', this.requestBody(document, options)),
    );
  }

  previewExcel(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<ExcelPreviewResponse> {
    return this.request(
      this.api.post<ExcelPreviewResponse>(
        'export/excel/preview',
        this.requestBody(document, options),
      ),
      EXCEL_PREVIEW_TIMEOUT_MS,
    );
  }

  downloadExcel(
    document: DiagramDocumentDto,
    options: ExportOptions = {},
    fileName?: string,
  ): Promise<void> {
    return this.download(
      'export/excel',
      this.requestBody(document, options),
      this.withExtension(fileName, 'xlsx') || `${this.fileName(document.name)}.xlsx`,
    );
  }

  previewSql(document: DiagramDocumentDto, options: ExportOptions = {}): Promise<SqlPreviewResponse> {
    return this.request(
      this.api.post<SqlPreviewResponse>('export/sql/preview', this.requestBody(document, options)),
    );
  }

  downloadSql(document: DiagramDocumentDto, fileName: string, serviceId: string): Promise<void> {
    return this.download(
      'export/sql',
      this.requestBody(document, { serviceId }),
      fileName.endsWith('.sql') ? fileName : `${fileName}.sql`,
    );
  }

  downloadSqlZip(
    document: DiagramDocumentDto,
    options: ExportOptions = {},
    fileName?: string,
  ): Promise<void> {
    return this.download(
      'export/sql/zip',
      this.requestBody(document, options),
      this.withExtension(fileName, 'zip') || `${this.fileName(document.name)}-sql.zip`,
    );
  }

  private download(path: string, body: ExportRequest, fileName: string): Promise<void> {
    return this.request(this.api.postBlob(path, body)).then((blob) => {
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

  private requestBody(document: DiagramDocumentDto, options: ExportOptions): ExportRequest {
    return {
      document,
      serviceIds: options.serviceIds ?? [],
      tableIds: options.tableIds ?? [],
      sheetMappings: options.sheetMappings ?? {},
      serviceId: options.serviceId ?? null,
    };
  }

  private request<T>(
    observable: Observable<T>,
    timeoutMs = EXPORT_REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    return firstValueFrom(
      observable.pipe(
        timeout({ first: timeoutMs }),
        catchError((error: unknown) =>
          error instanceof TimeoutError
            ? throwError(() => new Error('Export request timed out. Please try again.'))
            : throwError(() => error),
        ),
      ),
    );
  }

  private fileName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'database-design';
  }

  /**
   * Normalizes a user-chosen download name: removes characters the OS rejects,
   * strips a duplicate export extension and appends the required one.
   */
  private withExtension(fileName: string | undefined, extension: string): string {
    const base = (fileName ?? '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.(xlsx|sql|zip)$/i, '')
      .replace(/[.\s]+$/g, '');
    return base ? `${base}.${extension}` : '';
  }
}
