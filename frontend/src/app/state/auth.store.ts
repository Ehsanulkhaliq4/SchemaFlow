import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../core/api/api.client';
import type { LoginRequest, RegisterRequest, UserDto } from '../core/api/api.models';
import { AuthService } from '../core/auth/auth.service';
import { TokenStorage } from '../core/auth/token.storage';

type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'error';

interface AuthState {
  user: UserDto | null;
  status: AuthStatus;
  error: string | null;
}

export const AuthStore = signalStore(
  { providedIn: 'root' },
  withState<AuthState>({ user: null, status: 'idle', error: null }),
  withComputed(({ user }) => ({
    isAuthenticated: computed(() => user() !== null),
  })),
  withMethods(
    (store, authService = inject(AuthService), tokens = inject(TokenStorage)) => ({
      async loadCurrentUser(): Promise<void> {
        if (!tokens.hasAccessToken) {
          patchState(store, { user: null, status: 'idle' });
          return;
        }
        patchState(store, { status: 'loading', error: null });
        try {
          const user = await firstValueFrom(authService.currentUser());
          patchState(store, { user, status: 'authenticated' });
        } catch (error) {
          tokens.clear();
          patchState(store, { user: null, status: 'error', error: apiError(error).message });
        }
      },
      async login(request: LoginRequest): Promise<void> {
        patchState(store, { status: 'loading', error: null });
        try {
          const response = await firstValueFrom(authService.login(request));
          patchState(store, { user: response.user, status: 'authenticated' });
        } catch (error) {
          patchState(store, { status: 'error', error: apiError(error).message });
        }
      },
      async register(request: RegisterRequest): Promise<void> {
        patchState(store, { status: 'loading', error: null });
        try {
          const response = await firstValueFrom(authService.register(request));
          patchState(store, { user: response.user, status: 'authenticated' });
        } catch (error) {
          patchState(store, { status: 'error', error: apiError(error).message });
        }
      },
      async logout(): Promise<void> {
        try {
          if (tokens.hasAccessToken) {
            await firstValueFrom(authService.logout());
          }
        } catch {
          // Local logout still succeeds even if the server session is gone.
          tokens.clear();
        }
        patchState(store, { user: null, status: 'idle', error: null });
      },
      clearError(): void {
        patchState(store, { error: null });
      },
    }),
  ),
);
