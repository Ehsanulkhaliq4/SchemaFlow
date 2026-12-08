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
        <mat-icon class="service-icon" aria-hidden="true">{{ service().icon || 'hub' }}</mat-icon>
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
      border: 2px dashed color-mix(in srgb, var(--service-color, #60a5fa) 75%, #3f51b5);
      border-radius: 14px;
      background: color-mix(in srgb, var(--service-color, #60a5fa) 6%, #ffffff);
      box-shadow: inset 0 0 0 1px rgb(63 81 181 / 5%);
      pointer-events: none;
    }
    .service.selected { border-style: solid; box-shadow: 0 0 0 2px color-mix(in srgb, var(--service-color) 28%, #3f51b5); }
    .service.collapsed { background: color-mix(in srgb, var(--service-color, #60a5fa) 12%, #f3f7ff); }
    .service-header {
      height: 38px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      color: #1f2a44;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      pointer-events: auto;
      cursor: pointer;
      border-bottom: 1px solid color-mix(in srgb, var(--service-color) 35%, #d7e1f0);
      background: color-mix(in srgb, var(--service-color, #60a5fa) 10%, #ffffff);
      border-radius: 12px 12px 0 0;
    }
    .service-icon {
      flex: 0 0 22px;
      width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border-radius: 6px;
      background: var(--service-color);
      color: #ffffff;
      font-size: 16px;
    }
    .service-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .service-count { color: #5f6f89; font-weight: 500; font-size: 10px; }
    .service-header button { pointer-events: auto; color: #3f51b5; }
    .collapsed-note { padding: 10px 14px; color: #5f6f89; font-size: 11px; pointer-events: none; }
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
