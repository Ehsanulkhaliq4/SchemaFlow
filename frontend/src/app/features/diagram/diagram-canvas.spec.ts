import { canvasInteractions } from './diagram-interactions';

describe('diagram canvas interactions', () => {
  it('only enables relationship ports and endpoint reconnection in Connect mode', () => {
    const selectMode = canvasInteractions(false);
    const connectMode = canvasInteractions(true);

    expect(selectMode.nodeMovable).toBe(true);
    expect(selectMode.magnetConnectable).toBe(false);
    expect(selectMode.arrowheadMovable).toBe(false);

    expect(connectMode.nodeMovable).toBe(true);
    expect(connectMode.magnetConnectable).toBe(true);
    expect(connectMode.arrowheadMovable).toBe(true);

    expect(selectMode.edgeMovable).toBe(false);
    expect(connectMode.edgeMovable).toBe(false);
    expect(selectMode.vertexMovable).toBe(false);
    expect(connectMode.vertexMovable).toBe(false);
  });
});
