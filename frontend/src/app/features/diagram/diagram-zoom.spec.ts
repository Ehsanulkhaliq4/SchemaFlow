import { nextCanvasZoom } from './diagram-zoom';

describe('canvas zoom', () => {
  it('increases and decreases zoom by reciprocal steps', () => {
    const zoomedIn = nextCanvasZoom(1, 'in');

    expect(zoomedIn).toBeCloseTo(1.15);
    expect(nextCanvasZoom(zoomedIn, 'out')).toBeCloseTo(1);
  });

  it('clamps zoom to its supported range', () => {
    expect(nextCanvasZoom(2.8, 'in')).toBe(3);
    expect(nextCanvasZoom(0.11, 'out')).toBe(0.1);
  });
});
