import { canvasInteractions, normalizePortConnection } from './diagram-interactions';

describe('diagram canvas interactions', () => {
  it('accepts relationship drags from either side and normalizes them to output-to-input', () => {
    expect(normalizePortConnection('users', 'out-id', 'products', 'in-user_id')).toEqual({
      sourceTableId: 'users',
      sourceColumnId: 'id',
      targetTableId: 'products',
      targetColumnId: 'user_id',
    });
    expect(normalizePortConnection('products', 'in-user_id', 'users', 'out-id')).toEqual({
      sourceTableId: 'users',
      sourceColumnId: 'id',
      targetTableId: 'products',
      targetColumnId: 'user_id',
    });
  });

  it('rejects invalid relationship port pairs and same-table connections', () => {
    expect(normalizePortConnection('users', 'out-id', 'products', 'out-id')).toBeNull();
    expect(normalizePortConnection('users', 'in-id', 'users', 'out-id')).toBeNull();
    expect(normalizePortConnection('users', 'column-id', 'products', 'in-user_id')).toBeNull();
  });

  it('only enables relationship ports and endpoint reconnection in Connect mode', () => {
    const selectMode = canvasInteractions(false);
    const connectMode = canvasInteractions(true);

    expect(selectMode.nodeMovable).toBe(true);
    expect(selectMode.magnetConnectable).toBe(false);
    expect(selectMode.arrowheadMovable).toBe(false);

    expect(connectMode.nodeMovable).toBe(true);
    expect(connectMode.magnetConnectable).toBe(true);
    expect(connectMode.arrowheadMovable).toBe(true);

    expect(selectMode.edgeMovable).toBe(true);
    expect(connectMode.edgeMovable).toBe(false);
    expect(selectMode.vertexMovable).toBe(true);
    expect(selectMode.vertexAddable).toBe(true);
    expect(selectMode.vertexDeletable).toBe(true);
    expect(connectMode.vertexMovable).toBe(false);
  });
});
