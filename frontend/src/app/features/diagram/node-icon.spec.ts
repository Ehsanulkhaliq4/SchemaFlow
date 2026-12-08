import { TestBed } from '@angular/core/testing';
import type { ServiceMeta, TableDto, TableVisualMeta } from '../../core/api/api.models';
import { DiagramStore } from '../../state/diagram.store';
import { ServiceNode } from './service-node';
import { TableNode } from './table-node';

describe('diagram node icon rendering', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ServiceNode, TableNode],
      providers: [{ provide: DiagramStore, useValue: { document: () => null } }],
    }).compileComponents();
  });

  it('renders configured table icon names as Material icon ligatures', () => {
    const fixture = TestBed.createComponent(TableNode);
    const table: TableDto = {
      id: 'table-1',
      name: 'users',
      description: null,
      x: 0,
      y: 0,
      width: 260,
      height: null,
      fillColor: null,
      columns: [],
    };
    const meta: TableVisualMeta = {
      serviceId: null,
      icon: 'account_tree',
      color: null,
      collapsed: false,
      metadata: {},
      comment: null,
    };

    fixture.componentRef.setInput('table', table);
    fixture.componentRef.setInput('meta', meta);
    fixture.detectChanges();

    const icon = fixture.nativeElement.querySelector('.table-icon');
    expect(icon?.tagName).toBe('MAT-ICON');
    expect(icon?.textContent.trim()).toBe('account_tree');
  });

  it('renders configured service icon names as Material icon ligatures', () => {
    const fixture = TestBed.createComponent(ServiceNode);
    const service: ServiceMeta = {
      id: 'service-1',
      name: 'Users',
      color: '#60a5fa',
      icon: 'cloud',
      x: 0,
      y: 0,
      width: 600,
      height: 320,
      collapsed: false,
      metadata: {},
      tableIds: [],
    };

    fixture.componentRef.setInput('service', service);
    fixture.detectChanges();

    const icon = fixture.nativeElement.querySelector('.service-icon');
    expect(icon?.tagName).toBe('MAT-ICON');
    expect(icon?.textContent.trim()).toBe('cloud');
  });
});
