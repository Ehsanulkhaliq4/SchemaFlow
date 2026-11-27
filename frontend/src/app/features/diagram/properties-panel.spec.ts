import { TestBed } from '@angular/core/testing';
import { DiagramStore } from '../../state/diagram.store';
import { PropertiesPanel } from './properties-panel';

describe('PropertiesPanel data type', () => {
  let panel: PropertiesPanel;
  let updateColumn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    updateColumn = vi.fn();
    TestBed.configureTestingModule({
      imports: [PropertiesPanel],
      providers: [
        PropertiesPanel,
        {
          provide: DiagramStore,
          useValue: {
            selection: () => ({ kind: 'column', id: 'col-1', tableId: 'table-1' }),
            updateColumn,
          },
        },
      ],
    });
    panel = TestBed.inject(PropertiesPanel);
  });

  it('persists the data type chosen from the autocomplete dropdown', () => {
    panel.onDataTypeSelected('UUID');
    expect(updateColumn).toHaveBeenCalledWith('table-1', 'col-1', { dataType: 'UUID' });
  });

  it('ignores blank data type selections', () => {
    panel.onDataTypeSelected('');
    expect(updateColumn).not.toHaveBeenCalled();
  });
});
