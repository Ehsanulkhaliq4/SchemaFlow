import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { IconComponent, type IconName } from './icon';

/**
 * Reusable collapsible panel section with animated height, count badge and a
 * projected action slot. Used across the explorer and inspector.
 */
@Component({
  selector: 'app-collapsible-section',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="section" [class.open]="open()" [class.flush]="flush()">
      <header class="section-header">
        <button
          type="button"
          class="section-toggle"
          [attr.aria-expanded]="open()"
          (click)="toggle()"
        >
          <app-icon
            class="chevron"
            name="chevron-right"
            [size]="14"
            [strokeWidth]="2"
          />
          @if (icon(); as sectionIcon) {
            <app-icon class="section-icon" [name]="sectionIcon" [size]="15" />
          }
          <span class="section-title">{{ title() }}</span>
          @if (count() !== null) {
            <span class="section-count">{{ count() }}</span>
          }
        </button>
        <div class="section-actions">
          <ng-content select="[section-actions]" />
        </div>
      </header>
      <div class="section-body">
        <div class="section-inner">
          <div class="section-content">
            <ng-content />
          </div>
        </div>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .section {
      border-bottom: 1px solid var(--sf-border);
    }
    .section:last-child {
      border-bottom: 0;
    }
    .section-header {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 36px;
      padding: 0 6px 0 4px;
    }
    .section-toggle {
      display: flex;
      flex: 1 1 auto;
      align-items: center;
      gap: 6px;
      min-width: 0;
      height: 30px;
      padding: 0 6px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--sf-text-secondary);
      font: inherit;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.055em;
      text-transform: uppercase;
      cursor: pointer;
      transition: background 140ms ease, color 140ms ease;
    }
    .section-toggle:hover {
      background: var(--sf-surface-hover);
      color: var(--sf-text);
    }
    .section-toggle:focus-visible {
      outline: 2px solid var(--sf-blue);
      outline-offset: 1px;
    }
    .chevron {
      color: var(--sf-text-subtle);
      transition: transform 180ms ease;
    }
    .section.open .chevron {
      transform: rotate(90deg);
    }
    .section-icon {
      color: var(--sf-text-muted);
    }
    .section-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .section-count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 19px;
      height: 18px;
      padding: 0 5px;
      border-radius: 999px;
      background: var(--sf-surface-muted);
      color: var(--sf-text-muted);
      font-family: var(--sf-font-mono);
      font-size: 9.5px;
      font-weight: 600;
      letter-spacing: 0;
    }
    .section-actions {
      display: flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 2px;
    }
    .section-body {
      display: grid;
      grid-template-rows: 0fr;
      opacity: 0;
      transition: grid-template-rows 200ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 140ms ease;
    }
    .section.open .section-body {
      grid-template-rows: 1fr;
      opacity: 1;
    }
    .section-inner {
      min-height: 0;
      overflow: hidden;
    }
    .section-content {
      padding: 2px 12px 14px;
    }
    .section.flush .section-content {
      padding: 0 0 12px;
    }
  `,
})
export class CollapsibleSection {
  readonly title = input.required<string>();
  readonly icon = input<IconName | null>(null);
  readonly count = input<number | null>(null);
  readonly defaultOpen = input(true);
  readonly flush = input(false);

  private readonly localOpen = signal<boolean | null>(null);
  readonly open = computed(() => this.localOpen() ?? this.defaultOpen());

  toggle(): void {
    this.localOpen.set(!this.open());
  }
}
