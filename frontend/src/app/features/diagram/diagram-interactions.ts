export function canvasInteractions(connectMode: boolean) {
  return {
    nodeMovable: true,
    edgeMovable: false,
    edgeLabelMovable: false,
    arrowheadMovable: connectMode,
    vertexMovable: false,
    vertexAddable: false,
    vertexDeletable: false,
    magnetConnectable: connectMode,
  };
}
