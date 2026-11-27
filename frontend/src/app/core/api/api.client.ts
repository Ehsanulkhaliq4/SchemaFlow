import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, map, throwError } from 'rxjs';
import { environment } from '../config/environment';
import { ApiError } from './api-error';
import type { ApiResponse } from './api.models';

/** Typed wrapper around the uniform API envelope. */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl;

  get<T>(path: string, params?: HttpParams): Observable<T> {
    return this.http
      .get<ApiResponse<T>>(this.url(path), { params })
      .pipe(map((response) => this.unwrap(response)));
  }

  post<T>(path: string, body?: unknown): Observable<T> {
    return this.http
      .post<ApiResponse<T>>(this.url(path), body ?? {})
      .pipe(map((response) => this.unwrap(response)));
  }

  /** For binary export endpoints that stream the file instead of an API envelope. */
  postBlob(path: string, body?: unknown): Observable<Blob> {
    return this.http.post(this.url(path), body ?? {}, { responseType: 'blob' });
  }

  /** For endpoints that intentionally return `data: null` (for example logout). */
  postVoid(path: string, body?: unknown): Observable<void> {
    return this.http
      .post<ApiResponse<unknown>>(this.url(path), body ?? {})
      .pipe(map((response) => this.ensureSuccess(response)));
  }

  put<T>(path: string, body: unknown): Observable<T> {
    return this.http
      .put<ApiResponse<T>>(this.url(path), body)
      .pipe(map((response) => this.unwrap(response)));
  }

  patch<T>(path: string, body: unknown): Observable<T> {
    return this.http
      .patch<ApiResponse<T>>(this.url(path), body)
      .pipe(map((response) => this.unwrap(response)));
  }

  delete<T>(path: string): Observable<T> {
    return this.http
      .delete<ApiResponse<T>>(this.url(path))
      .pipe(map((response) => this.unwrap(response)));
  }

  /** For DELETE endpoints that intentionally return `data: null`. */
  deleteVoid(path: string): Observable<void> {
    return this.http
      .delete<ApiResponse<unknown>>(this.url(path))
      .pipe(map((response) => this.ensureSuccess(response)));
  }

  private url(path: string): string {
    return `${this.baseUrl}/${path.replace(/^\//, '')}`;
  }

  private unwrap<T>(response: ApiResponse<T>): T {
    this.ensureSuccess(response);
    if (response.data === null) {
      throw new ApiError('EMPTY_RESPONSE', 'The API returned an empty response');
    }
    return response.data;
  }

  private ensureSuccess<T>(response: ApiResponse<T>): void {
    if (!response.success) {
      throw new ApiError(
        response.error?.code ?? 'UNKNOWN_ERROR',
        response.error?.message ?? 'The API request failed',
      );
    }
  }

  static fromHttpError(error: HttpErrorResponse): ApiError {
    const envelope = error.error as ApiResponse<unknown> | null;
    return new ApiError(
      envelope?.error?.code ?? 'HTTP_ERROR',
      envelope?.error?.message ?? error.message,
      error.status,
    );
  }
}

/** Convenience for callers that prefer promises (stores and guards). */
export function apiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof HttpErrorResponse) {
    return ApiClient.fromHttpError(error);
  }
  return new ApiError('UNKNOWN_ERROR', error instanceof Error ? error.message : 'Unknown error');
}
