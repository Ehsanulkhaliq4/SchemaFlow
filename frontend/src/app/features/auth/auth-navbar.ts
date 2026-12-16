import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../shared/ui/icon';

/** Shared brand navigation for the sign-in and account-creation pages. */
@Component({
  selector: 'app-auth-navbar',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-navbar.html',
  styleUrl: './auth-navbar.scss',
})
export class AuthNavbar {
  readonly active = input<'login' | 'register'>('login');
}
