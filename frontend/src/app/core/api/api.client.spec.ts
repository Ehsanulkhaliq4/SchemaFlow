import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ApiError } from './api-error';
import { apiErrorInterceptor } from './api-error.interceptor';
import { ApiClient } from './api.client';
import type { ApiResponse, HealthDto } from './api.models';

describe('ApiClient', () => {
  let api: ApiClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    api = TestBed.inject(ApiClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('unwraps successful API envelopes', async () => {
    const health: HealthDto = {
      status: 'UP',
      database: 'UP',
      application: 'erd-studio',
      version: '0.1.0',
      checkedAt: '2026-11-27T10:00:00Z',
    };
    const response: ApiResponse<HealthDto> = {
      success: true,
      data: health,
      error: null,
      timestamp: '2026-11-27T10:00:00Z',
    };

    const result = firstValueFrom(api.get<HealthDto>('health'));
    const request = httpMock.expectOne('/api/v1/health');
    expect(request.request.method).toBe('GET');
    request.flush(response);

    await expect(result).resolves.toEqual(health);
  });

  it('converts API errors into ApiError', async () => {
    const response: ApiResponse<never> = {
      success: false,
      data: null,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid registration payload' },
      timestamp: '2026-11-27T10:00:00Z',
    };

    const result = firstValueFrom(api.post('auth/register', { email: 'bad' }));
    httpMock.expectOne('/api/v1/auth/register').flush(response, {
      status: 400,
      statusText: 'Bad Request',
    });

    await expect(result).rejects.toMatchObject({
      name: 'ApiError',
      code: 'VALIDATION_ERROR',
      message: 'Invalid registration payload',
      status: 400,
    });
    await expect(result).rejects.toBeInstanceOf(ApiError);
  });
});
