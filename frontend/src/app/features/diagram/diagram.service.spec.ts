import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import type { ApiResponse } from '../../core/api/api.models';
import { DiagramService } from './diagram.service';

function envelope<T>(data: T): ApiResponse<T> {
  return { success: true, data, error: null, timestamp: '2026-01-01T00:00:00Z' };
}

describe('DiagramService', () => {
  let service: DiagramService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(DiagramService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists, creates, renames and deletes projects with the envelope contract', async () => {
    const list = firstValueFrom(service.listProjects());
    http.expectOne('/api/v1/projects').flush(envelope([]));
    expect(await list).toEqual([]);

    const created = firstValueFrom(service.createProject({ name: 'Demo', description: null }));
    const createRequest = http.expectOne('/api/v1/projects');
    expect(createRequest.request.method).toBe('POST');
    createRequest.flush(envelope({ id: 'p1', name: 'Demo' }));
    expect((await created).id).toBe('p1');

    const renamed = firstValueFrom(
      service.updateProject('p1', { name: 'Renamed', description: 'info' }),
    );
    const patchRequest = http.expectOne('/api/v1/projects/p1');
    expect(patchRequest.request.method).toBe('PATCH');
    patchRequest.flush(envelope({ id: 'p1', name: 'Renamed' }));
    expect((await renamed).name).toBe('Renamed');

    const deleted = firstValueFrom(service.deleteProject('p1'));
    http.expectOne('/api/v1/projects/p1').flush(envelope(null));
    await expect(deleted).resolves.toBeUndefined();
  });

  it('lists and creates diagrams under a project', async () => {
    const list = firstValueFrom(service.listDiagrams('p1'));
    http.expectOne('/api/v1/projects/p1/diagrams').flush(envelope([]));
    expect(await list).toEqual([]);

    const created = firstValueFrom(
      service.createDiagram('p1', {
        name: 'Schema',
        description: null,
        databaseType: 'POSTGRESQL',
      }),
    );
    const request = http.expectOne('/api/v1/projects/p1/diagrams');
    expect(request.request.method).toBe('POST');
    request.flush(envelope({ id: 'd1', name: 'Schema' }));
    expect((await created).id).toBe('d1');
  });

  it('gets, replaces and deletes a diagram document', async () => {
    const get = firstValueFrom(service.getDiagram('d1'));
    http.expectOne('/api/v1/diagrams/d1').flush(envelope({ id: 'd1', revision: 1 }));
    expect((await get).revision).toBe(1);

    const put = firstValueFrom(
      service.updateDiagram('d1', {
        name: 'Schema',
        description: null,
        databaseType: 'POSTGRESQL',
        revision: 1,
        canvas: { viewport: { x: 0, y: 0, zoom: 1 }, selection: [] },
        tables: [],
        relationships: [],
      }),
    );
    const request = http.expectOne('/api/v1/diagrams/d1');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body.revision).toBe(1);
    request.flush(envelope({ id: 'd1', revision: 2 }));
    expect((await put).revision).toBe(2);

    const deleted = firstValueFrom(service.deleteDiagram('d1'));
    http.expectOne('/api/v1/diagrams/d1').flush(envelope(null));
    await expect(deleted).resolves.toBeUndefined();
  });
});
