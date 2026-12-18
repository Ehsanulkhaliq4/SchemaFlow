import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { AuthStore } from '../../state/auth.store';
import { IconComponent } from '../../shared/ui/icon';

export type AuthMode = 'login' | 'register';

@Component({
  selector: 'app-auth-card',
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-card.html',
  styleUrl: './auth-card.scss',
})
export class AuthCard {
  private readonly formBuilder = inject(FormBuilder);
  private readonly store = inject(AuthStore);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly mode = input.required<AuthMode>();
  readonly modeChange = output<AuthMode>();
  readonly close = output<void>();
  readonly authenticated = output<void>();

  readonly loginForm = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  readonly registerForm = this.formBuilder.nonNullable.group({
    displayName: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  readonly error = this.store.error;
  readonly loading = computed(() => this.store.status() === 'loading');
  readonly passwordVisible = signal(false);

  isInvalid(control: AbstractControl): boolean {
    return control.invalid && (control.dirty || control.touched);
  }

  togglePasswordVisibility(): void {
    this.passwordVisible.update((visible) => !visible);
  }

  switchMode(): void {
    this.passwordVisible.set(false);
    this.store.clearError();
    this.modeChange.emit(this.mode() === 'login' ? 'register' : 'login');
    setTimeout(() => {
      const root = this.host.nativeElement as HTMLElement;
      root.querySelector('input')?.focus();
    });
  }

  async submitLogin(): Promise<void> {
    if (this.loginForm.invalid || this.loading()) {
      this.loginForm.markAllAsTouched();
      return;
    }
    await this.store.login(this.loginForm.getRawValue());
    if (this.store.isAuthenticated()) {
      this.authenticated.emit();
    }
  }

  async submitRegister(): Promise<void> {
    if (this.registerForm.invalid || this.loading()) {
      this.registerForm.markAllAsTouched();
      return;
    }
    await this.store.register(this.registerForm.getRawValue());
    if (this.store.isAuthenticated()) {
      this.authenticated.emit();
    }
  }
}
