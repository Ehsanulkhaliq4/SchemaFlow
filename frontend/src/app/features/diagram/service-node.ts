import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { ServiceMeta } from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';
import { databaseIdForService, serviceDatabaseGroups } from './diagram.commands';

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
        <span class="database-badge" [matTooltip]="databaseTooltip()">{{ databaseLabel() }}</span>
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
      border: 2px dashed color-mix(in srgb, var(--service-color, #60a5fa) 75%, var(--app-primary));
      border-radius: 14px;
      background: color-mix(in srgb, var(--service-color, #60a5fa) 6%, #ffffff);
      box-shadow: inset 0 0 0 1px rgb(64 88 181 / 5%);
      pointer-events: none;
    }
    .service.selected { border-style: solid; box-shadow: 0 0 0 2px color-mix(in srgb, var(--service-color) 28%, var(--app-primary)); }
    .service.collapsed { background: color-mix(in srgb, var(--service-color, #60a5fa) 12%, #f3f7ff); }
    .service-header {
      height: 38px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      color: var(--app-ink);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      pointer-events: auto;
      cursor: pointer;
      border-bottom: 1px solid color-mix(in srgb, var(--service-color) 35%, var(--app-border));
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
    .database-badge {
      flex: 0 0 auto;
      max-width: 150px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 2px 6px;
      border: 1px solid #b7c3d6;
      border-radius: 999px;
      background: #ffffff;
      color: #48566c;
      font-size: 9px;
      font-weight: 600;
      letter-spacing: 0;
    }
    .service-count { color: #5f6f89; font-weight: 500; font-size: 10px; }
    .service-header button { pointer-events: auto; color: var(--app-primary); }
    .collapsed-note { padding: 10px 14px; color: var(--app-muted); font-size: 11px; pointer-events: none; }
  `,
})
export class ServiceNode {
  readonly service = input.required<ServiceMeta>();
  readonly selected = input(false);
  private readonly store = inject(DiagramStore);

  select(): void {
    this.store.select({ kind: 'service', id: this.service().id });
  }

  databaseLabel(): string {
    const document = this.store.document();
    if (!document) {
      return 'Database';
    }
    const databaseId = databaseIdForService(document, this.service().id);
    const group = serviceDatabaseGroups(document).find((item) => item.id === databaseId);
    return group && group.serviceIds.length > 1
      ? `Shared DB · ${group.serviceIds.length}`
      : 'Own DB';
  }

  databaseTooltip(): string {
    const document = this.store.document();
    if (!document) {
      return 'Database assignment';
    }
    const databaseId = databaseIdForService(document, this.service().id);
    const group = serviceDatabaseGroups(document).find((item) => item.id === databaseId);
    return group && group.serviceIds.length > 1
      ? `Shared database: ${group.serviceNames.join(', ')}`
      : `${this.service().name} has its own database`;
  }

  toggle(event: Event): void {
    event.stopPropagation();
    this.store.toggleServiceGroup(this.service().id);
  }
}
