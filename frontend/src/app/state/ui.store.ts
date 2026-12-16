import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { RelationshipVisibility } from '../core/api/api.models';

export type WorkspaceMode = 'DOCUMENT' | 'BOTH' | 'CANVAS';

export interface UiState {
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

const UI_STATE_STORAGE_KEY = 'schemaflow.ui.v1';

const DEFAULT_UI_STATE: UiState = {
  leftSidebarOpen: true,
  rightSidebarOpen: false,
  leftSidebarWidth: 264,
  rightSidebarWidth: 328,
  workspaceMode: 'BOTH',
  editorWidth: 520,
  showGrid: true,
  showMinimap: true,
  hiddenServiceIds: [],
  searchQuery: '',
  bottomPanelOpen: false,
  bottomPanelTab: 'sql',
  relationshipVisibility: 'ALL',
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Math.max(value, min), max)
    : fallback;
}

/** Below this width the side panels overlay the workspace, so only one may stay open. */
function isCompactViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 980px)').matches
  );
}

/** Restore persisted panel layout so reloads keep the user's workspace setup. */
function loadUiState(): UiState {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_UI_STATE;
  }
  try {
    const raw = localStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_UI_STATE;
    }
    const saved = JSON.parse(raw) as Partial<UiState>;
    const mode: WorkspaceMode =
      saved.workspaceMode === 'DOCUMENT' || saved.workspaceMode === 'BOTH' || saved.workspaceMode === 'CANVAS'
        ? saved.workspaceMode
        : DEFAULT_UI_STATE.workspaceMode;
    const visibility: RelationshipVisibility =
      saved.relationshipVisibility === 'DATABASE_ONLY' ||
      saved.relationshipVisibility === 'APPLICATION_ONLY' ||
      saved.relationshipVisibility === 'ALL'
        ? saved.relationshipVisibility
        : DEFAULT_UI_STATE.relationshipVisibility;
    return {
      ...DEFAULT_UI_STATE,
      leftSidebarOpen:
        typeof saved.leftSidebarOpen === 'boolean'
          ? saved.leftSidebarOpen
          : DEFAULT_UI_STATE.leftSidebarOpen,
      rightSidebarOpen:
        typeof saved.rightSidebarOpen === 'boolean'
          ? saved.rightSidebarOpen
          : DEFAULT_UI_STATE.rightSidebarOpen,
      leftSidebarWidth: clamp(saved.leftSidebarWidth, 200, 420, DEFAULT_UI_STATE.leftSidebarWidth),
      rightSidebarWidth: clamp(saved.rightSidebarWidth, 260, 480, DEFAULT_UI_STATE.rightSidebarWidth),
      editorWidth: clamp(saved.editorWidth, 320, 900, DEFAULT_UI_STATE.editorWidth),
      workspaceMode: mode,
      showGrid: typeof saved.showGrid === 'boolean' ? saved.showGrid : DEFAULT_UI_STATE.showGrid,
      showMinimap:
        typeof saved.showMinimap === 'boolean' ? saved.showMinimap : DEFAULT_UI_STATE.showMinimap,
      relationshipVisibility: visibility,
    };
  } catch {
    return DEFAULT_UI_STATE;
  }
}

export function persistUiState(state: Partial<UiState>): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(UI_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable in private mode; layout still works in memory.
  }
}

export const UiStore = signalStore(
  { providedIn: 'root' },
  withState<UiState>(loadUiState()),
  withMethods((store, snackBar = inject(MatSnackBar)) => ({
    toggleLeftSidebar(): void {
      const open = !store.leftSidebarOpen();
      patchState(store, {
        leftSidebarOpen: open,
        rightSidebarOpen: open && isCompactViewport() ? false : store.rightSidebarOpen(),
      });
    },
    toggleRightSidebar(): void {
      const open = !store.rightSidebarOpen();
      patchState(store, {
        rightSidebarOpen: open,
        leftSidebarOpen: open && isCompactViewport() ? false : store.leftSidebarOpen(),
      });
    },
    openRightSidebar(): void {
      patchState(store, {
        rightSidebarOpen: true,
        leftSidebarOpen: isCompactViewport() ? false : store.leftSidebarOpen(),
      });
    },
    /** Compact viewports show a single overlay panel; resolve restored state on load and resize. */
    enforceCompactLayout(): void {
      if (isCompactViewport() && store.leftSidebarOpen() && store.rightSidebarOpen()) {
        patchState(store, { leftSidebarOpen: false });
      }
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
      patchState(
        store,
        isCompactViewport()
          ? { leftSidebarOpen: true, rightSidebarOpen: false }
          : { leftSidebarOpen: true, rightSidebarOpen: true },
      );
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
