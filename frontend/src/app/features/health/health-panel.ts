import { DatePipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { HealthStore } from '../../state/health.store';

@Component({
  selector: 'app-health-panel',
  imports: [DatePipe, MatButtonModule, MatProgressSpinnerModule],
  templateUrl: './health-panel.html',
  styleUrl: './health-panel.scss',
})
export class HealthPanel implements OnInit {
  readonly store = inject(HealthStore);

  ngOnInit(): void {
    void this.store.refresh();
  }
}
