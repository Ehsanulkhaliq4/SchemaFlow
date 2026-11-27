import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { apiErrorInterceptor } from '../api/api-error.interceptor';
import type { ApiResponse, AuthResponse, UserDto } from '../api/api.models';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { TokenStorage } from './token.storage';

describe('AuthService', () => {
  let service: AuthService;
  let tokens: TokenStorage;
  let httpMock: HttpTestingController;

  const user: UserDto = {
    id: '11111111-1111-1111-1111-111111111111',
    email: 'user@example.com',
    displayName: 'Test User',
    createdAt: '2026-11-27T10:00:00Z',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor, apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthService);
    tokens = TestBed.inject(TokenStorage);
    httpMock = TestBed.inject(HttpTestingController);
    tokens.clear();
  });

  afterEach(() => {
    httpMock.verify();
    tokens.clear();
  });

  it('logs in, saves tokens and attaches the bearer token to protected calls', async () => {
    const authResponse: AuthResponse = {
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      tokenType: 'Bearer',
      expiresInSeconds: 900,
      user,
    };
    const envelope: ApiResponse<AuthResponse> = {
      success: true,
      data: authResponse,
      error: null,
      timestamp: '2026-11-27T10:00:00Z',
    };

    const loginResult = firstValueFrom(
      service.login({ email: user.email, password: 'SecurePass123!' }),
    );
    const loginRequest = httpMock.expectOne('/api/v1/auth/login');
    expect(loginRequest.request.method).toBe('POST');
    loginRequest.flush(envelope);
    await expect(loginResult).resolves.toEqual(authResponse);
    expect(tokens.accessToken).toBe('access-token');
    expect(tokens.refreshToken).toBe('refresh-token');

    const meResult = firstValueFrom(service.currentUser());
    const meRequest = httpMock.expectOne('/api/v1/auth/me');
    expect(meRequest.request.headers.get('Authorization')).toBe('Bearer access-token');
    meRequest.flush({ success: true, data: user, error: null, timestamp: '' });
    await expect(meResult).resolves.toEqual(user);
  });

  it('clears tokens after logout', async () => {
    tokens.save('access-token', 'refresh-token');

    const logoutResult = firstValueFrom(service.logout());
    const request = httpMock.expectOne('/api/v1/auth/logout');
    expect(request.request.body).toEqual({ refreshToken: 'refresh-token' });
    request.flush({ success: true, data: null, error: null, timestamp: '' });
    await logoutResult;

    expect(tokens.accessToken).toBeNull();
    expect(tokens.refreshToken).toBeNull();
  });
});
