import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { ServiceMeta } from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';

/** Angular-rendered X6 node: a collapsible microservice boundary. */
@Component({
  selector: 'app-service-node',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="service"
      [class.selected]="selected()"
      [class.collapsed]="service().collapsed"
      [style.--service-color]="service().color"
    >
      <div class="service-header" (click)="select()">
        <span class="service-icon">{{ service().icon || 'hub' }}</span>
        <span class="service-name">{{ service().name }}</span>
        <span class="service-count">{{ service().tableIds.length }} tables</span>
        <button mat-icon-button (click)="toggle($event)" [matTooltip]="service().collapsed ? 'Expand group' : 'Collapse group'">
          <mat-icon>{{ service().collapsed ? 'expand_more' : 'expand_less' }}</mat-icon>
        </button>
      </div>
      @if (service().collapsed) {
        <div class="collapsed-note">Click to expand this service boundary</div>
      }
    </div>
  `,
  styles: `
    :host { display: block; width: 100%; height: 100%; }
    .service {
      width: 100%;
      height: 100%;
      border: 1.5px dashed var(--service-color, #60a5fa);
      border-radius: 14px;
      background: color-mix(in srgb, var(--service-color, #60a5fa) 7%, transparent);
      box-shadow: inset 0 0 0 1px rgb(255 255 255 / 3%);
      pointer-events: none;
    }
    .service.selected { border-style: solid; box-shadow: 0 0 0 2px color-mix(in srgb, var(--service-color) 45%, transparent); }
    .service.collapsed { background: color-mix(in srgb, var(--service-color, #60a5fa) 14%, #161b22); }
    .service-header {
      height: 38px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      color: #e6edf3;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      pointer-events: auto;
      cursor: pointer;
      border-bottom: 1px solid color-mix(in srgb, var(--service-color) 30%, transparent);
    }
    .service-icon {
      min-width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border-radius: 6px;
      background: var(--service-color);
      color: #0d1117;
      font-size: 10px;
      text-transform: uppercase;
    }
    .service-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .service-count { color: #8b949e; font-weight: 500; font-size: 10px; }
    .service-header button { pointer-events: auto; color: #c9d1d9; }
    .collapsed-note { padding: 10px 14px; color: #8b949e; font-size: 11px; pointer-events: none; }
  `,
})
export class ServiceNode {
  readonly service = input.required<ServiceMeta>();
  readonly selected = input(false);
  private readonly store = inject(DiagramStore);

  select(): void {
    this.store.select({ kind: 'service', id: this.service().id });
  }

  toggle(event: Event): void {
    event.stopPropagation();
    this.store.toggleServiceGroup(this.service().id);
  }
}
