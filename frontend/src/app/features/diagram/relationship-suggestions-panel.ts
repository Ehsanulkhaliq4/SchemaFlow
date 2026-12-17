import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { IconComponent } from '../../shared/ui/icon';
import { relationshipCardinalitySymbol } from './relationship-edges';
import {
  suggestionConfidenceLabel,
  type RelationshipSuggestion,
} from './relationship-suggestions';

@Component({
  selector: 'app-relationship-suggestions-panel',
  imports: [IconComponent, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="suggestions-panel" role="dialog" aria-label="Relationship suggestions">
      <header class="panel-header">
        <span class="panel-icon"><app-icon name="sparkles" [size]="16" /></span>
        <div class="panel-titles">
          <h2>Suggest Relationships</h2>
          <p>
            @if (suggestions().length) {
              {{ suggestions().length }} suggestion{{ suggestions().length === 1 ? '' : 's' }}
              from names, types, keys and existing links
            } @else {
              Schema analysis complete
            }
          </p>
        </div>
        <button
          type="button"
          class="close-button"
          aria-label="Close relationship suggestions"
          (click)="dismiss.emit()"
        >
          <app-icon name="x" [size]="16" />
        </button>
      </header>

      <div class="panel-body">
        @if (suggestions().length === 0) {
          <div class="panel-empty">
            <span class="empty-icon"><app-icon name="circle-check" [size]="20" /></span>
            <strong>No new relationships suggested</strong>
            <p>
              Existing links, duplicate column pairs, and relationships that cannot be
              inferred confidently are skipped. Add columns or connect tables manually.
            </p>
          </div>
        }
        @for (suggestion of suggestions(); track suggestion.id) {
          <article
            class="suggestion-card"
            [class.previewed]="previewId() === suggestion.id"
            [class.many-to-many]="suggestion.manyToMany"
            [attr.data-confidence]="suggestion.confidenceLevel"
            [attr.data-suggestion-id]="suggestion.id"
          >
            <div class="card-top">
              <div class="card-title">
                <span class="title-line">
                  {{ suggestion.sourceTableName }}
                  <app-icon
                    [name]="suggestion.manyToMany ? 'git-branch' : 'arrow-right'"
                    [size]="12"
                  />
                  {{ suggestion.targetTableName }}
                </span>
                <span class="title-sub">{{ suggestion.summary }}</span>
              </div>
              <span
                class="sf-badge confidence-badge"
                [class.green]="suggestion.confidenceLevel === 'high'"
                [class.amber]="suggestion.confidenceLevel === 'medium'"
                [class.red]="suggestion.confidenceLevel === 'low'"
                [matTooltip]="confidenceTooltip(suggestion)"
                matTooltipPosition="left"
              >
                {{ suggestion.confidence }}%
              </span>
            </div>

            <div class="endpoint-grid">
              <div class="endpoint">
                <span class="endpoint-label">Source</span>
                <code>{{ suggestion.sourceTableName }}.{{ suggestion.sourceColumnName }}</code>
              </div>
              <span class="endpoint-arrow">
                <app-icon
                  [name]="suggestion.manyToMany ? 'git-branch' : 'arrow-right'"
                  [size]="14"
                />
              </span>
              <div class="endpoint">
                <span class="endpoint-label">Destination</span>
                <code>{{ suggestion.targetTableName }}.{{ suggestion.targetColumnName }}</code>
              </div>
            </div>

            <div class="badge-row">
              <span class="sf-badge mono blue">
                {{ cardinalitySymbol(suggestion) }}
              </span>
              <span class="sf-badge slate">{{ cardinalityLabel(suggestion) }}</span>
              <span class="sf-badge slate">
                {{ suggestion.kind === 'DATABASE' ? 'FK constraint' : 'App join' }}
              </span>
              @if (suggestion.selfReference) {
                <span class="sf-badge violet">Self-reference</span>
              }
              @if (suggestion.manyToMany) {
                <span class="sf-badge violet">Many-to-many</span>
              }
              <span class="sf-badge" [class.green]="suggestion.optional" [class.slate]="!suggestion.optional">
                {{ suggestion.optional ? 'Optional' : 'Mandatory' }}
              </span>
              @if (suggestion.identifying) {
                <span class="sf-badge amber">Identifying</span>
              }
            </div>

            <ul class="reason-list">
              @for (reason of suggestion.reasons; track $index) {
                <li>{{ reason }}</li>
              }
            </ul>

            <div class="card-actions">
              <button
                type="button"
                class="sf-btn sm preview-action"
                [class.active]="previewId() === suggestion.id"
                [attr.aria-pressed]="previewId() === suggestion.id"
                (click)="preview.emit(suggestion.id)"
              >
                <app-icon [name]="previewId() === suggestion.id ? 'eye-off' : 'eye'" [size]="13" />
                {{ previewId() === suggestion.id ? 'Hide preview' : 'Preview' }}
              </button>
              <button
                type="button"
                class="sf-btn sm primary"
                (click)="accept.emit(suggestion.id)"
              >
                <app-icon name="check" [size]="13" /> Accept
              </button>
              <button
                type="button"
                class="sf-btn sm ghost reject-action"
                (click)="reject.emit(suggestion.id)"
              >
                <app-icon name="x" [size]="13" /> Reject
              </button>
            </div>
          </article>
        }
      </div>

      <footer class="panel-footer">
        <button type="button" class="sf-btn ghost" (click)="dismiss.emit()">Close</button>
        <button
          type="button"
          class="sf-btn primary"
          [disabled]="suggestions().length === 0"
          (click)="acceptAll.emit()"
        >
          <app-icon name="check" [size]="13" /> Accept All
        </button>
      </footer>
    </aside>
  `,
  styles: `
    :host {
      position: absolute;
      top: 54px;
      right: 12px;
      bottom: 12px;
      z-index: 20;
      display: flex;
      width: min(392px, calc(100% - 24px));
      max-width: calc(100% - 24px);
      min-height: 0;
      pointer-events: none;
    }
    .suggestions-panel {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      border: 1px solid var(--sf-border);
      border-radius: 14px;
      background: var(--sf-surface);
      box-shadow:
        0 18px 44px rgb(15 23 42 / 16%),
        0 2px 6px rgb(15 23 42 / 6%);
      color: var(--sf-text-secondary);
      font-family: var(--sf-font-sans);
      pointer-events: auto;
    }
    .panel-header {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 13px 12px 12px 14px;
      border-bottom: 1px solid var(--sf-border);
      background: linear-gradient(180deg, #ffffff, #f8fbff);
    }
    .panel-icon {
      display: grid;
      flex: 0 0 32px;
      width: 32px;
      height: 32px;
      place-items: center;
      border: 1px solid color-mix(in srgb, var(--sf-blue) 22%, transparent);
      border-radius: 9px;
      background: linear-gradient(145deg, var(--sf-blue-soft), var(--sf-violet-soft));
      color: var(--sf-blue-hover);
    }
    .panel-titles {
      flex: 1 1 auto;
      min-width: 0;
    }
    .panel-titles h2 {
      margin: 0;
      color: var(--sf-text);
      font-size: 14px;
      font-weight: 700;
      letter-spacing: -0.015em;
      line-height: 1.25;
    }
    .panel-titles p {
      margin: 2px 0 0;
      color: var(--sf-text-muted);
      font-size: 10.5px;
      line-height: 1.4;
    }
    .close-button {
      display: grid;
      flex: 0 0 28px;
      width: 28px;
      height: 28px;
      place-items: center;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--sf-text-muted);
      cursor: pointer;
      transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
    }
    .close-button:hover {
      border-color: var(--sf-border);
      background: var(--sf-surface-hover);
      color: var(--sf-text);
    }
    .panel-body {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 10px;
      min-height: 0;
      padding: 12px;
      overflow-y: auto;
      background: var(--sf-surface-subtle);
    }
    .panel-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      margin: auto 0;
      padding: 28px 20px;
      border: 1px dashed var(--sf-border-strong);
      border-radius: 12px;
      background: var(--sf-surface);
      text-align: center;
    }
    .empty-icon {
      display: grid;
      width: 38px;
      height: 38px;
      place-items: center;
      border-radius: 10px;
      background: var(--sf-success-soft);
      color: #15803d;
    }
    .panel-empty strong {
      color: var(--sf-text);
      font-size: 12.5px;
      font-weight: 700;
    }
    .panel-empty p {
      margin: 0;
      color: var(--sf-text-muted);
      font-size: 11px;
      line-height: 1.55;
    }
    .suggestion-card {
      display: flex;
      flex-direction: column;
      gap: 9px;
      padding: 11px;
      border: 1px solid var(--sf-border);
      border-radius: 11px;
      background: var(--sf-surface);
      box-shadow: 0 1px 2px rgb(15 23 42 / 4%);
      transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
    }
    .suggestion-card:hover {
      border-color: color-mix(in srgb, var(--sf-blue) 28%, var(--sf-border));
      box-shadow: 0 4px 12px rgb(15 23 42 / 7%);
    }
    .suggestion-card.previewed {
      border-color: color-mix(in srgb, var(--sf-blue) 48%, var(--sf-border));
      background: linear-gradient(180deg, #ffffff, #f5f9ff);
      box-shadow: 0 0 0 2px rgb(37 99 235 / 10%), 0 6px 16px rgb(15 23 42 / 8%);
    }
    .suggestion-card.many-to-many.previewed {
      border-color: color-mix(in srgb, #7c3aed 42%, var(--sf-border));
      background: linear-gradient(180deg, #ffffff, #f8f5ff);
      box-shadow: 0 0 0 2px rgb(124 58 237 / 10%), 0 6px 16px rgb(15 23 42 / 8%);
    }
    .suggestion-card[data-confidence='medium'].previewed {
      border-color: color-mix(in srgb, var(--sf-warning) 48%, var(--sf-border));
      background: linear-gradient(180deg, #ffffff, #fffdf5);
      box-shadow: 0 0 0 2px rgb(245 158 11 / 12%), 0 6px 16px rgb(15 23 42 / 8%);
    }
    .card-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .card-title {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }
    .title-line {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--sf-text);
      font-size: 12px;
      font-weight: 700;
      line-height: 1.25;
    }
    .title-line app-icon {
      color: var(--sf-text-subtle);
    }
    .title-sub {
      color: var(--sf-text-muted);
      font-size: 10.5px;
      line-height: 1.45;
    }
    .confidence-badge {
      flex: 0 0 auto;
    }
    .endpoint-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: 6px;
      padding: 8px;
      border: 1px solid var(--sf-border);
      border-radius: 8px;
      background: var(--sf-canvas);
    }
    .endpoint {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .endpoint:last-child {
      text-align: right;
    }
    .endpoint-label {
      color: var(--sf-text-subtle);
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .endpoint code {
      overflow: hidden;
      color: var(--sf-text);
      font-family: var(--sf-font-mono);
      font-size: 10.5px;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .endpoint-arrow {
      display: inline-flex;
      color: var(--sf-blue-hover);
    }
    .badge-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .reason-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      margin: 0;
      padding: 0 0 0 15px;
      color: var(--sf-text-muted);
      font-size: 10.5px;
      line-height: 1.45;
    }
    .reason-list li::marker {
      color: var(--sf-blue);
    }
    .card-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      padding-top: 2px;
    }
    .card-actions .primary {
      margin-left: auto;
    }
    .preview-action.active {
      border-color: color-mix(in srgb, var(--sf-blue) 35%, var(--sf-border));
      background: var(--sf-blue-soft);
      color: var(--sf-blue-hover);
    }
    .reject-action:hover:not(:disabled) {
      color: #b91c1c;
      background: var(--sf-danger-soft);
    }
    .panel-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-top: 1px solid var(--sf-border);
      background: var(--sf-surface);
    }
    @media (max-width: 640px) {
      :host {
        top: 50px;
        right: 8px;
        bottom: 8px;
        width: calc(100% - 16px);
        max-width: calc(100% - 16px);
      }
    }
  `,
})
export class RelationshipSuggestionsPanel {
  readonly suggestions = input<RelationshipSuggestion[]>([]);
  readonly previewId = input<string | null>(null);
  readonly preview = output<string>();
  readonly accept = output<string>();
  readonly reject = output<string>();
  readonly acceptAll = output<void>();
  readonly dismiss = output<void>();

  cardinalitySymbol(suggestion: RelationshipSuggestion): string {
    return relationshipCardinalitySymbol(suggestion.cardinality);
  }

  cardinalityLabel(suggestion: RelationshipSuggestion): string {
    switch (suggestion.cardinality) {
      case 'ONE_TO_ONE':
        return 'One-to-one';
      case 'ONE_TO_MANY':
        return 'One-to-many';
      case 'MANY_TO_MANY':
        return 'Many-to-many';
      default:
        return 'Many-to-one';
    }
  }

  confidenceTooltip(suggestion: RelationshipSuggestion): string {
    return `${suggestionConfidenceLabel(suggestion.confidenceLevel)} · ${suggestion.confidence}%`;
  }
}
