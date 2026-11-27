import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { firstValueFrom } from 'rxjs';
import { apiError, ApiClient } from '../core/api/api.client';
import type { HealthDto } from '../core/api/api.models';

interface HealthState {
  health: HealthDto | null;
  loading: boolean;
  error: string | null;
}

export const HealthStore = signalStore(
  { providedIn: 'root' },
  withState<HealthState>({ health: null, loading: false, error: null }),
  withMethods((store, api = inject(ApiClient)) => ({
    async refresh(): Promise<void> {
      patchState(store, { loading: true, error: null });
      try {
        const health = await firstValueFrom(api.get<HealthDto>('health'));
        patchState(store, { health, loading: false });
      } catch (error) {
        patchState(store, { loading: false, error: apiError(error).message });
      }
    },
  })),
);
