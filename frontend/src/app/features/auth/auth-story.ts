import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IconComponent, type IconName } from '../../shared/ui/icon';

interface StoryFeature {
  readonly icon: IconName;
  readonly title: string;
  readonly description: string;
}

/** Brand hero and ER-diagram illustration behind the auth dialog. */
@Component({
  selector: 'app-auth-story',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-story.html',
  styleUrl: './auth-story.scss',
})
export class AuthStory {
  readonly features: readonly StoryFeature[] = [
    {
      icon: 'workflow',
      title: 'Visual ER canvas',
      description: 'Drag, connect, and arrange tables.',
    },
    {
      icon: 'file-code-2',
      title: 'Two-way DSL sync',
      description: 'Canvas and code stay in step.',
    },
    {
      icon: 'shield-check',
      title: 'Smart validation',
      description: 'Catch broken keys before export.',
    },
    {
      icon: 'download',
      title: 'Export anywhere',
      description: 'SQL, JSON, XLSX, PNG, and PDF.',
    },
  ];
}
