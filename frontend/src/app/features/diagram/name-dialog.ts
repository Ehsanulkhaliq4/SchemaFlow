import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { DatabaseType } from '../../core/api/api.models';

export interface NameDialogData {
  title: string;
  submitLabel: string;
  nameLabel: string;
  initialName?: string;
  initialDescription?: string | null;
  showDatabaseType?: boolean;
  initialDatabaseType?: DatabaseType;
}

export interface NameDialogResult {
  name: string;
  description: string | null;
  databaseType?: DatabaseType;
}

/** Shared Material dialog for creating/renaming projects and creating diagrams. */
@Component({
  selector: 'app-name-dialog',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ReactiveFormsModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" id="name-dialog-form" (ngSubmit)="submit()">
        <mat-form-field appearance="outline">
          <mat-label>{{ data.nameLabel }}</mat-label>
          <input matInput formControlName="name" maxlength="150" autofocus />
          @if (form.controls.name.hasError('required')) {
            <mat-error>A name is required</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Description</mat-label>
          <input matInput formControlName="description" maxlength="500" />
        </mat-form-field>
        @if (data.showDatabaseType) {
          <mat-form-field appearance="outline">
            <mat-label>Database type</mat-label>
            <mat-select formControlName="databaseType">
              <mat-option value="POSTGRESQL">PostgreSQL</mat-option>
              <mat-option value="MYSQL">MySQL</mat-option>
            </mat-select>
          </mat-form-field>
        }
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="dialog.close()">Cancel</button>
      <button mat-flat-button color="primary" type="submit" form="name-dialog-form">
        {{ data.submitLabel }}
      </button>
    </mat-dialog-actions>
  `,
})
export class NameDialog {
  readonly data = inject<NameDialogData>(MAT_DIALOG_DATA);
  readonly dialog = inject<MatDialogRef<NameDialog, NameDialogResult>>(MatDialogRef);
  private readonly formBuilder = inject(FormBuilder);

  readonly form = this.formBuilder.nonNullable.group({
    name: [this.data.initialName ?? '', [Validators.required, Validators.maxLength(150)]],
    description: [this.data.initialDescription ?? ''],
    databaseType: [this.data.initialDatabaseType ?? ('POSTGRESQL' as DatabaseType)],
  });

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const result: NameDialogResult = {
      name: raw.name.trim(),
      description: raw.description.trim() || null,
    };
    if (this.data.showDatabaseType) {
      result.databaseType = raw.databaseType;
    }
    this.dialog.close(result);
  }
}
