import { Injectable } from '@angular/core';

const ACCESS_TOKEN_KEY = 'erd-studio.access-token';
const REFRESH_TOKEN_KEY = 'erd-studio.refresh-token';

/**
 * Token storage is intentionally separate from the AuthStore so the HTTP
 * interceptor can read tokens without creating a DI cycle.
 */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  get accessToken(): string | null {
    return this.read(ACCESS_TOKEN_KEY);
  }

  get refreshToken(): string | null {
    return this.read(REFRESH_TOKEN_KEY);
  }

  get hasAccessToken(): boolean {
    return this.accessToken !== null;
  }

  save(accessToken: string, refreshToken: string): void {
    this.write(ACCESS_TOKEN_KEY, accessToken);
    this.write(REFRESH_TOKEN_KEY, refreshToken);
  }

  updateAccessToken(accessToken: string): void {
    this.write(ACCESS_TOKEN_KEY, accessToken);
  }

  clear(): void {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }

  private read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage disabled (private browsing) — the user simply stays unauthenticated.
    }
  }
}
