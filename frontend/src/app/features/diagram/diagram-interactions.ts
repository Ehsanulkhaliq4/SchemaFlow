export interface ColumnConnection {
  sourceTableId: string;
  sourceColumnId: string;
  targetTableId: string;
  targetColumnId: string;
}

export function routeVerticesForDrag(
  routePoints: ReadonlyArray<{ x: number; y: number }>,
): Array<{ x: number; y: number }> {
  const intermediate = routePoints.slice(1, -1).map(({ x, y }) => ({ x, y }));
  if (intermediate.length === 0 && routePoints.length > 1) {
    const start = routePoints[0];
    const end = routePoints[routePoints.length - 1];
    intermediate.push({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
  }
  return intermediate;
}

export function normalizePortConnection(
  sourceTableId: string | null | undefined,
  sourcePortId: string | null | undefined,
  targetTableId: string | null | undefined,
  targetPortId: string | null | undefined,
): ColumnConnection | null {
  if (!sourceTableId || !targetTableId) {
    return null;
  }
  const source = /^(in|out)-(.+)$/.exec(sourcePortId ?? '');
  const target = /^(in|out)-(.+)$/.exec(targetPortId ?? '');
  if (!source || !target || source[1] === target[1]) {
    return null;
  }
  // Self-referencing relationships are valid (employees.manager_id → employees.id)
  // as long as the two endpoints use different column ports.
  if (sourceTableId === targetTableId && source[2] === target[2]) {
    return null;
  }
  return source[1] === 'out'
    ? {
        sourceTableId,
        sourceColumnId: source[2],
        targetTableId,
        targetColumnId: target[2],
      }
    : {
        sourceTableId: targetTableId,
        sourceColumnId: target[2],
        targetTableId: sourceTableId,
        targetColumnId: source[2],
      };
}

export function canvasInteractions(connectMode: boolean) {
  return {
    nodeMovable: true,
    // Moving the whole edge translates its path and detaches the route from the
    // entities. Endpoint handles and bend handles are the supported way to edit
    // a relationship, so edge-body dragging stays disabled.
    edgeMovable: false,
    edgeLabelMovable: false,
    arrowheadMovable: true,
    vertexMovable: !connectMode,
    vertexAddable: !connectMode,
    vertexDeletable: !connectMode,
    magnetConnectable: connectMode,
  };
}
