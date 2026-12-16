import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthStore } from '../../state/auth.store';
import { IconComponent } from '../../shared/ui/icon';
import { AuthNavbar } from './auth-navbar';
import { AuthStory } from './auth-story';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    AuthNavbar,
    AuthStory,
    IconComponent,
  ],
  templateUrl: './login.html',
  styleUrl: './auth.scss',
})
export class Login {
  private readonly formBuilder = inject(FormBuilder);
  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });
  readonly error = this.store.error;
  readonly loading = computed(() => this.store.status() === 'loading');
  readonly passwordVisible = signal(false);

  togglePasswordVisibility(): void {
    this.passwordVisible.update((visible) => !visible);
  }

  async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    await this.store.login(this.form.getRawValue());
    if (this.store.isAuthenticated()) {
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/workspace';
      await this.router.navigateByUrl(returnUrl);
    }
  }
}
