import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { UiStore } from './ui.store';

describe('UiStore layout controls', () => {
  let store: InstanceType<typeof UiStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: MatSnackBar, useValue: { open: vi.fn() } }],
    });
    store = TestBed.inject(UiStore);
  });

  it('clamps sidebar widths to usable ranges', () => {
    store.setLeftSidebarWidth(999);
    store.setRightSidebarWidth(-50);

    expect(store.leftSidebarWidth()).toBe(420);
    expect(store.rightSidebarWidth()).toBe(220);
  });

  it('maximizes the canvas and restores both panels', () => {
    store.focusCanvas();
    expect(store.leftSidebarOpen()).toBe(false);
    expect(store.rightSidebarOpen()).toBe(false);

    store.restorePanels();
    expect(store.leftSidebarOpen()).toBe(true);
    expect(store.rightSidebarOpen()).toBe(true);
  });

  it('toggles the properties panel independently so it can be reopened', () => {
    const initial = store.rightSidebarOpen();

    store.toggleRightSidebar();
    expect(store.rightSidebarOpen()).toBe(!initial);

    store.toggleRightSidebar();
    expect(store.rightSidebarOpen()).toBe(initial);
  });
});
