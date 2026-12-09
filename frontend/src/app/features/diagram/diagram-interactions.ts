export interface ColumnConnection {
  sourceTableId: string;
  sourceColumnId: string;
  targetTableId: string;
  targetColumnId: string;
}

export function normalizePortConnection(
  sourceTableId: string | null | undefined,
  sourcePortId: string | null | undefined,
  targetTableId: string | null | undefined,
  targetPortId: string | null | undefined,
): ColumnConnection | null {
  if (!sourceTableId || !targetTableId || sourceTableId === targetTableId) {
    return null;
  }
  const source = /^(in|out)-(.+)$/.exec(sourcePortId ?? '');
  const target = /^(in|out)-(.+)$/.exec(targetPortId ?? '');
  if (!source || !target || source[1] === target[1]) {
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
    edgeMovable: !connectMode,
    edgeLabelMovable: false,
    arrowheadMovable: connectMode,
    vertexMovable: !connectMode,
    vertexAddable: !connectMode,
    vertexDeletable: !connectMode,
    magnetConnectable: connectMode,
  };
}
