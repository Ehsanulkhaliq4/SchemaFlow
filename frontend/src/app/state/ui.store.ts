import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { RelationshipVisibility } from '../core/api/api.models';

export type WorkspaceMode = 'DOCUMENT' | 'BOTH' | 'CANVAS';

interface UiState {
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  leftSidebarWidth: number;
  rightSidebarWidth: number;
  workspaceMode: WorkspaceMode;
  editorWidth: number;
  showGrid: boolean;
  showMinimap: boolean;
  hiddenServiceIds: string[];
  searchQuery: string;
  bottomPanelOpen: boolean;
  bottomPanelTab: 'sql' | 'schema' | 'logs' | 'sync';
  relationshipVisibility: RelationshipVisibility;
}

export const UiStore = signalStore(
  { providedIn: 'root' },
  withState<UiState>({
    leftSidebarOpen: true,
    rightSidebarOpen: false,
    leftSidebarWidth: 210,
    rightSidebarWidth: 280,
    workspaceMode: 'BOTH',
    editorWidth: 520,
    showGrid: true,
    showMinimap: true,
    hiddenServiceIds: [],
    searchQuery: '',
    bottomPanelOpen: false,
    bottomPanelTab: 'sql',
    relationshipVisibility: 'ALL',
  }),
  withMethods((store, snackBar = inject(MatSnackBar)) => ({
    toggleLeftSidebar(): void {
      patchState(store, { leftSidebarOpen: !store.leftSidebarOpen() });
    },
    toggleRightSidebar(): void {
      patchState(store, { rightSidebarOpen: !store.rightSidebarOpen() });
    },
    openRightSidebar(): void {
      patchState(store, { rightSidebarOpen: true });
    },
    setLeftSidebarWidth(width: number): void {
      patchState(store, { leftSidebarWidth: Math.min(Math.max(width, 180), 420) });
    },
    setRightSidebarWidth(width: number): void {
      patchState(store, { rightSidebarWidth: Math.min(Math.max(width, 220), 480) });
    },
    setEditorWidth(width: number): void {
      patchState(store, { editorWidth: Math.min(Math.max(width, 320), 900) });
    },
    setWorkspaceMode(mode: WorkspaceMode): void {
      patchState(store, {
        workspaceMode: mode,
        bottomPanelOpen: false,
        leftSidebarOpen: mode !== 'DOCUMENT' && store.leftSidebarOpen(),
      });
    },
    toggleGrid(): void {
      patchState(store, { showGrid: !store.showGrid() });
    },
    toggleMinimap(): void {
      patchState(store, { showMinimap: !store.showMinimap() });
    },
    toggleServiceVisibility(id: string): void {
      const hidden = store.hiddenServiceIds();
      patchState(store, {
        hiddenServiceIds: hidden.includes(id)
          ? hidden.filter((serviceId) => serviceId !== id)
          : [...hidden, id],
      });
    },
    clearServiceVisibility(): void {
      patchState(store, { hiddenServiceIds: [] });
    },
    setSearchQuery(query: string): void {
      patchState(store, { searchQuery: query.trim().toLowerCase() });
    },
    focusCanvas(): void {
      patchState(store, { leftSidebarOpen: false, rightSidebarOpen: false });
    },
    restorePanels(): void {
      patchState(store, { leftSidebarOpen: true, rightSidebarOpen: true });
    },
    toggleBottomPanel(): void {
      patchState(store, { bottomPanelOpen: !store.bottomPanelOpen() });
    },
    selectBottomPanelTab(tab: UiState['bottomPanelTab']): void {
      patchState(store, { bottomPanelTab: tab, bottomPanelOpen: true });
    },
    setRelationshipVisibility(visibility: RelationshipVisibility): void {
      patchState(store, { relationshipVisibility: visibility });
      snackBar.open(`Relationship view: ${visibility.replaceAll('_', ' ').toLowerCase()}`, 'OK', {
        duration: 2000,
      });
    },
    notify(message: string): void {
      snackBar.open(message, 'OK', { duration: 3000 });
    },
  })),
);
