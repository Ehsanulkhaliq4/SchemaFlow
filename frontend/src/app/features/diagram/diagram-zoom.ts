const MIN_CANVAS_ZOOM = 0.1;
const MAX_CANVAS_ZOOM = 3;
const CANVAS_ZOOM_STEP = 1.15;

export function nextCanvasZoom(current: number, direction: 'in' | 'out'): number {
  const factor = direction === 'in' ? CANVAS_ZOOM_STEP : 1 / CANVAS_ZOOM_STEP;
  return Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, current * factor));
}
