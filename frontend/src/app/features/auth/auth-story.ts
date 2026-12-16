import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { IconComponent, type IconName } from '../../shared/ui/icon';

interface StoryPoint {
  readonly icon: IconName;
  readonly label: string;
}

/** Brand story panel shared by sign in and account creation. */
@Component({
  selector: 'app-auth-story',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-story.html',
  styleUrl: './auth-story.scss',
})
export class AuthStory {
  readonly mode = input<'login' | 'register'>('login');

  readonly headline = computed(() =>
    this.mode() === 'register'
      ? 'Your schema workspace starts here.'
      : 'Design schemas at the speed of thought.',
  );

  readonly copy = computed(() =>
    this.mode() === 'register'
      ? 'Create an account to model tables, relationships, and service boundaries in a workspace where the canvas and the DSL never drift apart.'
      : 'Sign in to a workspace where tables, relationships, and service boundaries stay in sync between the visual canvas and a hand-editable DSL.',
  );

  readonly points = computed<StoryPoint[]>(() =>
    this.mode() === 'register'
      ? [
          { icon: 'workflow', label: 'Canvas + DSL in sync' },
          { icon: 'shield-check', label: 'JWT-secured workspace' },
          { icon: 'download', label: 'SQL, Excel & PNG export' },
        ]
      : [
          { icon: 'workflow', label: 'Canvas + DSL in sync' },
          { icon: 'database', label: 'PostgreSQL & MySQL' },
          { icon: 'download', label: 'SQL, Excel & PNG export' },
        ],
  );
}
