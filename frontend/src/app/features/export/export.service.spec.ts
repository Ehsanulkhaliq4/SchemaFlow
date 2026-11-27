import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ApiClient } from '../../core/api/api.client';
import type { DiagramDocumentDto } from '../../core/api/api.models';
import { ExportService } from './export.service';

const document = {
  id: 'd1',
  projectId: 'p1',
  name: 'Microservice Design',
  description: null,
  databaseType: 'POSTGRESQL',
  revision: 1,
  canvas: { viewport: { x: 0, y: 0, zoom: 1 }, selection: [], services: [], tableMeta: {} },
  tables: [],
  relationships: [],
} as unknown as DiagramDocumentDto;

describe('ExportService', () => {
  let api: { post: ReturnType<typeof vi.fn>; postBlob: ReturnType<typeof vi.fn> };
  let service: ExportService;

  beforeEach(() => {
    api = {
      post: vi.fn(() => of({ data: {}, success: true })),
      postBlob: vi.fn(() => of(new Blob(['sql']))),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [ExportService, { provide: ApiClient, useValue: api }],
    });
    service = TestBed.inject(ExportService);
  });

  it('sends the current document and selected services to validation', async () => {
    await service.validate(document, { serviceIds: ['svc-1'], sheetMappings: { 'svc-1': 'App Login' } });
    expect(api.post).toHaveBeenCalledWith('export/validate', {
      document,
      serviceIds: ['svc-1'],
      tableIds: [],
      sheetMappings: { 'svc-1': 'App Login' },
      serviceId: null,
    });
  });

  it('requests Excel and SQL previews from the dedicated endpoints', async () => {
    await service.previewExcel(document);
    await service.previewSql(document, { serviceIds: ['svc-1'] });
    expect(api.post.mock.calls[0][0]).toBe('export/excel/preview');
    expect(api.post.mock.calls[1][0]).toBe('export/sql/preview');
    expect(api.post.mock.calls[1][1].serviceIds).toEqual(['svc-1']);
  });

  it('downloads a workbook blob with a sanitized filename', async () => {
    const click = vi.fn();
    const anchor = { click, remove: vi.fn(), download: '', href: '' } as unknown as HTMLAnchorElement;
    const createElement = vi.spyOn(globalThis.document, 'createElement').mockReturnValue(anchor);
    vi.stubGlobal('URL', { ...globalThis.URL, createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() });

    await service.downloadExcel(document, { serviceIds: ['svc-1'] });

    expect(api.postBlob).toHaveBeenCalledWith('export/excel', expect.objectContaining({ serviceIds: ['svc-1'] }));
    expect(click).toHaveBeenCalledOnce();
    expect(createElement).toHaveBeenCalledWith('a');
    expect(anchor.download).toBe('microservice-design.xlsx');
    vi.unstubAllGlobals();
    createElement.mockRestore();
  });

  it('downloads a single SQL script and the ZIP archive', async () => {
    const click = vi.fn();
    vi.spyOn(globalThis.document, 'createElement').mockReturnValue({
      click,
      remove: vi.fn(),
      download: '',
      href: '',
    } as unknown as HTMLElement);
    vi.stubGlobal('URL', { ...globalThis.URL, createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() });

    await service.downloadSql(document, 'user-service.sql', 'svc-1');
    await service.downloadSqlZip(document, { serviceIds: ['svc-1'] });

    expect(api.postBlob.mock.calls[0][0]).toBe('export/sql');
    expect(api.postBlob.mock.calls[0][1].serviceId).toBe('svc-1');
    expect(api.postBlob.mock.calls[1][0]).toBe('export/sql/zip');
    expect(click).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
