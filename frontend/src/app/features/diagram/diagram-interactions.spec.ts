import {
  canvasInteractions,
  normalizePortConnection,
  routeVerticesForDrag,
} from './diagram-interactions';
import {
  relationshipCardinalitySymbol,
  relationshipRoutingConfig,
} from './relationship-edges';
import {
  emptyDocument,
  moveService,
  moveTable,
  newRelationship,
  newTable,
  updateRelationship,
} from './diagram.commands';

describe('diagram relationship interactions', () => {
  it('keeps endpoint handles movable while disabling whole-edge body dragging', () => {
    expect(canvasInteractions(false)).toMatchObject({
      arrowheadMovable: true,
      edgeMovable: false,
      vertexMovable: true,
      vertexAddable: true,
      magnetConnectable: false,
    });
    expect(canvasInteractions(true)).toMatchObject({
      arrowheadMovable: true,
      edgeMovable: false,
      magnetConnectable: true,
    });
  });

  it('normalizes endpoints to valid out-to-in column connections only', () => {
    expect(normalizePortConnection('users', 'out-id', 'orders', 'in-user_id')).toEqual({
      sourceTableId: 'users',
      sourceColumnId: 'id',
      targetTableId: 'orders',
      targetColumnId: 'user_id',
    });
    expect(normalizePortConnection('users', 'out-parent_id', 'users', 'in-id')).toEqual({
      sourceTableId: 'users',
      sourceColumnId: 'parent_id',
      targetTableId: 'users',
      targetColumnId: 'id',
    });
    expect(normalizePortConnection('users', 'out-id', 'users', 'in-id')).toBeNull();
    expect(normalizePortConnection('users', 'out-id', 'orders', null)).toBeNull();
  });

  it('creates movable coordinates from an automatically routed connector path', () => {
    expect(
      routeVerticesForDrag([
        { x: 10, y: 20 },
        { x: 40, y: 20 },
        { x: 40, y: 80 },
        { x: 90, y: 80 },
      ]),
    ).toEqual([
      { x: 40, y: 20 },
      { x: 40, y: 80 },
    ]);
    expect(routeVerticesForDrag([{ x: 10, y: 20 }, { x: 90, y: 80 }])).toEqual([
      { x: 50, y: 50 },
    ]);
    expect(routeVerticesForDrag([{ x: 10, y: 20 }])).toEqual([]);
  });

  it('selects separate straight, orthogonal, and smart connector routes', () => {
    expect(relationshipRoutingConfig('straight')).toMatchObject({
      router: { name: 'normal' },
      connector: { name: 'normal' },
    });
    expect(relationshipRoutingConfig('orthogonal')).toMatchObject({
      router: { name: 'orth' },
      connector: { name: 'rounded' },
    });
    expect(relationshipRoutingConfig('smart')).toMatchObject({
      router: { name: 'erd-smart' },
      connector: { name: 'rounded' },
    });
  });

  it('labels each relationship cardinality in its source-to-target direction', () => {
    expect(relationshipCardinalitySymbol('ONE_TO_ONE')).toBe('1:1');
    expect(relationshipCardinalitySymbol('ONE_TO_MANY')).toBe('1:N');
    expect(relationshipCardinalitySymbol('MANY_TO_ONE')).toBe('N:1');
    expect(relationshipCardinalitySymbol('MANY_TO_MANY')).toBe('N:M');
  });

  it('reroutes attached relationships after a table moves without changing unrelated routes', () => {
    let document = emptyDocument('diagram', 'project', 'Diagram');
    const first = newTable(document, 0, 0);
    document = { ...document, tables: [first] };
    const second = newTable(document, 400, 0);
    document = { ...document, tables: [...document.tables, second] };
    const unrelatedSource = newTable(document, 0, 400);
    document = { ...document, tables: [...document.tables, unrelatedSource] };
    const unrelatedTarget = newTable(document, 400, 400);
    document = { ...document, tables: [...document.tables, unrelatedTarget] };

    const attached = newRelationship(
      first.id,
      first.columns[0].id,
      second.id,
      second.columns[0].id,
    );
    const unrelated = newRelationship(
      unrelatedSource.id,
      unrelatedSource.columns[0].id,
      unrelatedTarget.id,
      unrelatedTarget.columns[0].id,
    );
    document = {
      ...document,
      relationships: [attached, unrelated],
      canvas: {
        ...document.canvas,
        relationshipMeta: {
          [attached.id]: {
            joinCondition: '',
            sourceServiceId: null,
            targetServiceId: null,
            warning: null,
            metadata: {},
            routeVertices: [{ x: 200, y: 40 }],
          },
          [unrelated.id]: {
            joinCondition: '',
            sourceServiceId: null,
            targetServiceId: null,
            warning: null,
            metadata: {},
            routeVertices: [{ x: 200, y: 440 }],
          },
        },
      },
    };

    const moved = moveTable(document, first.id, 100, 100);

    expect(moved.canvas.relationshipMeta?.[attached.id].routeVertices).toBeUndefined();
    expect(moved.canvas.relationshipMeta?.[unrelated.id].routeVertices).toEqual([
      { x: 200, y: 440 },
    ]);
  });

  it('reroutes attached relationships when a service group moves its tables', () => {
    let document = emptyDocument('diagram', 'project', 'Diagram');
    const source = newTable(document, 0, 0);
    const target = newTable(document, 400, 0);
    document = {
      ...document,
      tables: [source, target],
      relationships: [
        newRelationship(source.id, source.columns[0].id, target.id, target.columns[0].id),
      ],
      canvas: {
        ...document.canvas,
        services: [{
          id: 'service',
          name: 'Service',
          color: '#2563eb',
          icon: null,
          x: 0,
          y: 0,
          width: 600,
          height: 320,
          collapsed: false,
          autoSize: false,
          metadata: {},
          tableIds: [source.id],
        }],
      },
    };
    const relationshipId = document.relationships[0].id;
    document = {
      ...document,
      canvas: {
        ...document.canvas,
        relationshipMeta: {
          [relationshipId]: {
            joinCondition: '',
            sourceServiceId: null,
            targetServiceId: null,
            warning: null,
            metadata: {},
            routeVertices: [{ x: 200, y: 40 }],
          },
        },
      },
    };

    const moved = moveService(document, 'service', 100, 100);

    expect(moved.tables.find((table) => table.id === source.id)).toMatchObject({
      x: 100,
      y: 100,
    });
    expect(moved.canvas.relationshipMeta?.[relationshipId].routeVertices).toBeUndefined();
  });

  it('recalculates the route when a relationship endpoint is reattached', () => {
    let document = emptyDocument('diagram', 'project', 'Diagram');
    const source = newTable(document, 0, 0);
    const firstTarget = newTable(document, 400, 0);
    const nextTarget = newTable(document, 800, 0);
    const relationship = newRelationship(
      source.id,
      source.columns[0].id,
      firstTarget.id,
      firstTarget.columns[0].id,
    );
    document = {
      ...document,
      tables: [source, firstTarget, nextTarget],
      relationships: [relationship],
      canvas: {
        ...document.canvas,
        relationshipMeta: {
          [relationship.id]: {
            joinCondition: '',
            sourceServiceId: null,
            targetServiceId: null,
            warning: null,
            metadata: {},
            routeVertices: [{ x: 200, y: 40 }],
          },
        },
      },
    };

    const reattached = updateRelationship(document, relationship.id, {
      targetTableId: nextTarget.id,
      targetColumnId: nextTarget.columns[0].id,
    });

    expect(reattached.canvas.relationshipMeta?.[relationship.id].routeVertices).toBeUndefined();
  });
});
