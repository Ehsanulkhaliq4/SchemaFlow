import { inject, Injectable } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { ApiClient } from '../api/api.client';
import type { AuthResponse, LoginRequest, RegisterRequest, UserDto } from '../api/api.models';
import { TokenStorage } from './token.storage';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiClient);
  private readonly tokens = inject(TokenStorage);

  register(request: RegisterRequest): Observable<AuthResponse> {
    return this.api.post<AuthResponse>('auth/register', request).pipe(
      tap((response) => this.store(response)),
    );
  }

  login(request: LoginRequest): Observable<AuthResponse> {
    return this.api.post<AuthResponse>('auth/login', request).pipe(
      tap((response) => this.store(response)),
    );
  }

  refresh(): Observable<AuthResponse> {
    const refreshToken = this.tokens.refreshToken ?? '';
    return this.api.post<AuthResponse>('auth/refresh', { refreshToken }).pipe(
      tap((response) => this.store(response)),
    );
  }

  logout(): Observable<void> {
    const refreshToken = this.tokens.refreshToken ?? '';
    return this.api.postVoid('auth/logout', { refreshToken }).pipe(
      tap(() => this.tokens.clear()),
    );
  }

  currentUser(): Observable<UserDto> {
    return this.api.get<UserDto>('auth/me');
  }

  private store(response: AuthResponse): void {
    this.tokens.save(response.accessToken, response.refreshToken);
  }
}
