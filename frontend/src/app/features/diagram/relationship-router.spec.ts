import { erdSmartRouter } from './relationship-router';

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function view(sourceAnchor: { x: number; y: number }, targetAnchor: { x: number; y: number }, boxes: Box[]) {
  return {
    graph: {
      getNodes: () =>
        boxes.map((box) => ({
          id: box.id,
          shape: 'erd-table',
          isVisible: () => true,
          getBBox: () => ({
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
          }),
        })),
    },
    sourceAnchor,
    targetAnchor,
  } as never;
}

function intersectsInterior(
  first: { x: number; y: number },
  second: { x: number; y: number },
  box: Box,
): boolean {
  const left = Math.min(first.x, second.x);
  const right = Math.max(first.x, second.x);
  const top = Math.min(first.y, second.y);
  const bottom = Math.max(first.y, second.y);
  if (first.y === second.y) {
    return (
      first.y > box.y &&
      first.y < box.y + box.height &&
      left < box.x + box.width &&
      right > box.x
    );
  }
  return (
    first.x > box.x &&
    first.x < box.x + box.width &&
    top < box.y + box.height &&
    bottom > box.y
  );
}

describe('erd smart relationship router', () => {
  it('routes around target and source cards when the target port faces away', () => {
    const source: Box = { id: 'orders', x: 420, y: 40, width: 260, height: 140 };
    const target: Box = { id: 'users', x: 60, y: 40, width: 260, height: 114 };
    const route = erdSmartRouter(
      [],
      { padding: 16, stub: 26, turnPenalty: 18 },
      view({ x: 680, y: 139 }, { x: 60, y: 87 }, [source, target]),
    );
    expect(route[0]).toEqual({ x: 680, y: 139 });
    expect(route[route.length - 1]).toEqual({ x: 60, y: 87 });
    for (let index = 0; index < route.length - 1; index += 1) {
      const first = route[index];
      const second = route[index + 1];
      expect(first.x === second.x || first.y === second.y).toBe(true);
      expect(intersectsInterior(first, second, source)).toBe(false);
      expect(intersectsInterior(first, second, target)).toBe(false);
    }
  });

  it('avoids a middle entity card on the direct path', () => {
    const source: Box = { id: 'left', x: 0, y: 100, width: 200, height: 120 };
    const middle: Box = { id: 'middle', x: 320, y: 80, width: 220, height: 160 };
    const target: Box = { id: 'right', x: 660, y: 100, width: 200, height: 120 };
    const route = erdSmartRouter(
      [],
      { padding: 16, stub: 26, turnPenalty: 18 },
      view({ x: 200, y: 160 }, { x: 660, y: 160 }, [source, middle, target]),
    );
    for (let index = 0; index < route.length - 1; index += 1) {
      expect(intersectsInterior(route[index], route[index + 1], middle)).toBe(false);
    }
    expect(route.some((point) => point.y < middle.y || point.y > middle.y + middle.height)).toBe(
      true,
    );
  });

  it('honours persisted user bend points as route waypoints', () => {
    const source: Box = { id: 'a', x: 0, y: 0, width: 200, height: 100 };
    const target: Box = { id: 'b', x: 500, y: 300, width: 200, height: 100 };
    const waypoint = { x: 350, y: 80 };
    const route = erdSmartRouter(
      [waypoint],
      { padding: 16, stub: 26, turnPenalty: 18 },
      view({ x: 200, y: 50 }, { x: 500, y: 350 }, [source, target]),
    );
    const waypointOnRoute = route.some((point, index) => {
      if (index === route.length - 1) {
        return false;
      }
      const next = route[index + 1];
      const onVertical =
        point.x === next.x &&
        waypoint.x === point.x &&
        waypoint.y >= Math.min(point.y, next.y) &&
        waypoint.y <= Math.max(point.y, next.y);
      const onHorizontal =
        point.y === next.y &&
        waypoint.y === point.y &&
        waypoint.x >= Math.min(point.x, next.x) &&
        waypoint.x <= Math.max(point.x, next.x);
      return onVertical || onHorizontal;
    });
    expect(waypointOnRoute).toBe(true);
  });
});
