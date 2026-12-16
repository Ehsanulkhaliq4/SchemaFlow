import { DatePipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { HealthStore } from '../../state/health.store';
import { IconComponent } from '../../shared/ui/icon';

@Component({
  selector: 'app-health-panel',
  imports: [DatePipe, IconComponent, MatTooltipModule],
  templateUrl: './health-panel.html',
  styleUrl: './health-panel.scss',
})
export class HealthPanel implements OnInit {
  readonly store = inject(HealthStore);

  ngOnInit(): void {
    void this.store.refresh();
  }
}
