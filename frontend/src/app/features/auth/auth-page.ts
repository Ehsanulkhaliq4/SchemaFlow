import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStore } from '../../state/auth.store';
import { IconComponent } from '../../shared/ui/icon';
import { AuthCard, type AuthMode } from './auth-card';
import { AuthStory } from './auth-story';

interface ShowcaseItem {
  readonly image: string;
  readonly alt: string;
  readonly title: string;
  readonly description: string;
}

@Component({
  selector: 'app-auth-page',
  imports: [AuthCard, AuthStory, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-page.html',
  styleUrl: './auth-page.scss',
})
export class AuthPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(AuthStore);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('authDialog');

  readonly mode = signal<AuthMode>(this.initialMode());

  readonly showcase: readonly ShowcaseItem[] = [
    {
      image: '/images/auth-canvas.svg',
      alt: 'Illustration of connected database tables on an ER design canvas',
      title: 'Design visually',
      description: 'Sketch tables and relationships on a clean canvas.',
    },
    {
      image: '/images/auth-dsl.svg',
      alt: 'Illustration of a schema DSL editor linked to a database diagram',
      title: 'Or write it as DSL',
      description: 'Text mirrors your diagram in real time.',
    },
    {
      image: '/images/auth-export.svg',
      alt: 'Illustration of exporting a schema to SQL, spreadsheets, and documents',
      title: 'Export with confidence',
      description: 'Production-ready SQL and crisp diagrams.',
    },
  ];

  constructor() {
    afterNextRender(() => this.openDialog(this.mode()));
  }

  private initialMode(): AuthMode {
    const requested = this.route.snapshot.queryParamMap.get('mode');
    return requested === 'register' ? 'register' : 'login';
  }

  openDialog(mode: AuthMode): void {
    this.mode.set(mode);
    this.store.clearError();
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLInputElement>('.auth-card input')?.focus();
    }
  }

  closeDialog(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) {
      dialog.close();
    }
  }

  onModeChange(mode: AuthMode): void {
    this.mode.set(mode);
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.closeDialog();
    }
  }

  async onAuthenticated(): Promise<void> {
    this.closeDialog();
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/workspace';
    await this.router.navigateByUrl(returnUrl);
  }
}
