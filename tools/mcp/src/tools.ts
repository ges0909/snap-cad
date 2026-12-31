/**
 * MCP tool definitions for ScattoCAD commands.
 * Each tool maps to a command method that is relayed to the PWA.
 */

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  /** The method name to send to the PWA. */
  method: string;
}

const pointSchema = {
  type: 'object',
  properties: {
    x: { type: 'number', description: 'X coordinate in document units' },
    y: { type: 'number', description: 'Y coordinate in document units' },
  },
  required: ['x', 'y'],
};

const anchorSchema = {
  type: 'object',
  properties: {
    entityId: { type: 'string', description: 'Target entity ID' },
    anchorType: {
      type: 'string',
      enum: [
        'endpoint_start',
        'endpoint_end',
        'midpoint',
        'center',
        'quadrant',
        'corner',
        'vertex',
        'line_parameter',
      ],
      description: 'Anchor type on the entity',
    },
    cornerIndex: {
      type: 'integer',
      description: 'Corner index (0-3) for rectangles',
    },
    vertexIndex: { type: 'integer', description: 'Vertex index for polylines' },
    segmentIndex: {
      type: 'integer',
      description: 'Segment index for midpoints',
    },
    quadrantIndex: { type: 'integer', description: 'Quadrant index (0-3)' },
    lineParameter: {
      type: 'number',
      description: 'Normalized line position (0 = start, 1 = end)',
      minimum: 0,
      maximum: 1,
    },
    fallbackPoint: pointSchema,
  },
  required: ['entityId', 'anchorType', 'fallbackPoint'],
};

const propertyRefSchema = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['entity', 'dimension', 'hatch'],
      description: 'Which document array the id lives in',
    },
    id: { type: 'string', description: 'Entity, dimension or hatch ID' },
  },
  required: ['kind', 'id'],
};

export const TOOLS: ToolDefinition[] = [
  // -------------------------------------------------------------------------
  // Session
  // -------------------------------------------------------------------------
  {
    name: 'agent_begin_session',
    description:
      'Begin an agent drawing session. Locks the document against user edits.',
    inputSchema: { type: 'object', properties: {} },
    method: 'agent.beginSession',
  },
  {
    name: 'agent_end_session',
    description:
      'End the agent session. If a proposal exists, the lock stays until accepted or rejected.',
    inputSchema: { type: 'object', properties: {} },
    method: 'agent.endSession',
  },
  {
    name: 'agent_stop_session',
    description:
      'Stop the agent session immediately. Proposal remains for review.',
    inputSchema: { type: 'object', properties: {} },
    method: 'agent.stopSession',
  },

  // -------------------------------------------------------------------------
  // Create
  // -------------------------------------------------------------------------
  {
    name: 'add_line',
    description: 'Add a line entity to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        start: pointSchema,
        end: pointSchema,
        layerId: {
          type: 'string',
          description: 'Target layer ID (optional, defaults to active layer)',
        },
        infiniteConstruction: {
          type: 'boolean',
          description:
            'Stamp the infinite construction line marker (legacy feature; rendering/hit-test span the viewport)',
        },
      },
      required: ['start', 'end'],
    },
    method: 'entity.addLine',
  },
  {
    name: 'add_polyline',
    description: 'Add a polyline entity to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        vertices: {
          type: 'array',
          items: pointSchema,
          minItems: 2,
          description: 'Polyline vertices',
        },
        closed: {
          type: 'boolean',
          description: 'Whether the polyline is closed',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['vertices', 'closed'],
    },
    method: 'entity.addPolyline',
  },
  {
    name: 'add_rectangle',
    description: 'Add a rectangle entity to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        origin: pointSchema,
        width: {
          type: 'number',
          description: 'Rectangle width (must be positive)',
        },
        height: {
          type: 'number',
          description: 'Rectangle height (must be positive)',
        },
        rotation: {
          type: 'number',
          description: 'Rotation in radians (optional)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['origin', 'width', 'height'],
    },
    method: 'entity.addRectangle',
  },
  {
    name: 'add_circle',
    description: 'Add a circle entity to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        center: pointSchema,
        radius: {
          type: 'number',
          description: 'Circle radius (must be positive)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['center', 'radius'],
    },
    method: 'entity.addCircle',
  },
  {
    name: 'add_ellipse',
    description: 'Add an ellipse entity to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        center: pointSchema,
        radiusX: {
          type: 'number',
          description: 'Horizontal axis radius (must be positive)',
        },
        radiusY: {
          type: 'number',
          description: 'Vertical axis radius (must be positive)',
        },
        rotation: {
          type: 'number',
          description: 'Rotation of the X axis in radians (optional)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['center', 'radiusX', 'radiusY'],
    },
    method: 'entity.addEllipse',
  },
  {
    name: 'add_arc',
    description: 'Add an arc entity to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        center: pointSchema,
        radius: {
          type: 'number',
          description: 'Arc radius (must be positive)',
        },
        startAngle: { type: 'number', description: 'Start angle in radians' },
        endAngle: { type: 'number', description: 'End angle in radians' },
        counterClockwise: {
          type: 'boolean',
          description: 'Draw counterclockwise (optional)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['center', 'radius', 'startAngle', 'endAngle'],
    },
    method: 'entity.addArc',
  },
  {
    name: 'add_layer',
    description: 'Add a new layer to the drawing.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Layer name' },
        color: { type: 'string', description: 'Layer color (hex, optional)' },
        lineWidth: { type: 'number', description: 'Line width (optional)' },
        lineStyle: {
          type: 'string',
          enum: ['solid', 'dashed', 'center', 'hidden'],
          description: 'Line style (optional)',
        },
      },
      required: ['name'],
    },
    method: 'layer.add',
  },

  // -------------------------------------------------------------------------
  // Edit
  // -------------------------------------------------------------------------
  {
    name: 'move_entities',
    description: 'Move entities by a delta.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to move',
        },
        delta: pointSchema,
      },
      required: ['entityIds', 'delta'],
    },
    method: 'entity.move',
  },
  {
    name: 'copy_entities',
    description: 'Copy entities by a delta (creates new entities).',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to copy',
        },
        delta: pointSchema,
      },
      required: ['entityIds', 'delta'],
    },
    method: 'entity.copy',
  },
  {
    name: 'rotate_entities',
    description: 'Rotate entities around a base point.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        basePoint: pointSchema,
        angleRadians: {
          type: 'number',
          description: 'Rotation angle in radians',
        },
      },
      required: ['entityIds', 'basePoint', 'angleRadians'],
    },
    method: 'entity.rotate',
  },
  {
    name: 'mirror_entities',
    description: 'Mirror entities across an axis defined by two points.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        axisPoint1: pointSchema,
        axisPoint2: pointSchema,
      },
      required: ['entityIds', 'axisPoint1', 'axisPoint2'],
    },
    method: 'entity.mirror',
  },
  {
    name: 'scale_entities',
    description: 'Scale entities around an anchor point.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        anchorPoint: pointSchema,
        factor: {
          type: 'number',
          description: 'Scale factor (must be positive)',
        },
      },
      required: ['entityIds', 'anchorPoint', 'factor'],
    },
    method: 'entity.scale',
  },
  {
    name: 'offset_entities',
    description: 'Offset entities perpendicular/outward by a distance.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        distance: { type: 'number', description: 'Offset distance' },
      },
      required: ['entityIds', 'distance'],
    },
    method: 'entity.offset',
  },
  {
    name: 'delete_entities',
    description: 'Delete entities, dimensions and/or hatches.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to delete',
        },
        dimensionIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Dimension IDs to delete',
        },
        hatchIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Hatch IDs to delete',
        },
      },
    },
    method: 'entity.delete',
  },
  {
    name: 'set_entity_layer',
    description:
      'Move entities, dimensions and/or hatches to a different layer.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to move; use [] for hatch-only changes',
        },
        dimensionIds: { type: 'array', items: { type: 'string' } },
        hatchIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Hatch IDs to move',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['entityIds', 'layerId'],
    },
    method: 'entity.setLayer',
  },
  {
    name: 'linear_duplicate',
    description: 'Create grid copies of entities.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        countX: {
          type: 'integer',
          description: 'Number of copies in X direction',
        },
        countY: {
          type: 'integer',
          description: 'Number of copies in Y direction',
        },
        stepX: { type: 'number', description: 'Step in X direction' },
        stepY: { type: 'number', description: 'Step in Y direction' },
      },
      required: ['entityIds', 'countX', 'countY', 'stepX', 'stepY'],
    },
    method: 'entity.linearDuplicate',
  },
  {
    name: 'polar_duplicate',
    description: 'Create circular copies of entities around a center.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        center: pointSchema,
        count: {
          type: 'integer',
          description: 'Total count including original (minimum 2)',
        },
        totalAngleRadians: {
          type: 'number',
          description: 'Total angle in radians',
        },
        rotateObjects: { type: 'boolean', description: 'Rotate each copy' },
      },
      required: [
        'entityIds',
        'center',
        'count',
        'totalAngleRadians',
        'rotateObjects',
      ],
    },
    method: 'entity.polarDuplicate',
  },

  // -------------------------------------------------------------------------
  // Dimensions
  // -------------------------------------------------------------------------
  {
    name: 'add_dimension_linear',
    description: 'Add a linear (horizontal/vertical) dimension.',
    inputSchema: {
      type: 'object',
      properties: {
        anchor1: anchorSchema,
        anchor2: anchorSchema,
        orientation: { type: 'string', enum: ['horizontal', 'vertical'] },
        offsetDistance: {
          type: 'number',
          description: 'Offset distance from measured geometry',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['anchor1', 'anchor2', 'orientation', 'offsetDistance'],
    },
    method: 'dimension.addLinear',
  },
  {
    name: 'add_dimension_aligned',
    description: 'Add an aligned dimension between two anchors.',
    inputSchema: {
      type: 'object',
      properties: {
        anchor1: anchorSchema,
        anchor2: anchorSchema,
        offsetDistance: { type: 'number' },
        layerId: { type: 'string' },
      },
      required: ['anchor1', 'anchor2', 'offsetDistance'],
    },
    method: 'dimension.addAligned',
  },
  {
    name: 'add_dimension_radial',
    description:
      'Add a radial dimension (radius or diameter) to a circle or arc.',
    inputSchema: {
      type: 'object',
      properties: {
        targetEntityId: {
          type: 'string',
          description: 'Circle or arc entity ID',
        },
        mode: { type: 'string', enum: ['radius', 'diameter'] },
        leaderAngle: { type: 'number', description: 'Leader angle in radians' },
        leaderLength: { type: 'number', description: 'Leader length' },
        layerId: { type: 'string' },
      },
      required: ['targetEntityId', 'mode', 'leaderAngle', 'leaderLength'],
    },
    method: 'dimension.addRadial',
  },
  {
    name: 'add_dimension_angular',
    description: 'Add an angular dimension between two lines.',
    inputSchema: {
      type: 'object',
      properties: {
        line1EntityId: { type: 'string', description: 'First line entity ID' },
        line2EntityId: { type: 'string', description: 'Second line entity ID' },
        arcRadius: {
          type: 'number',
          description: 'Arc radius for the dimension',
        },
        layerId: { type: 'string' },
      },
      required: ['line1EntityId', 'line2EntityId', 'arcRadius'],
    },
    method: 'dimension.addAngular',
  },
  {
    name: 'add_dimension_auto',
    description:
      'Add a dimension chosen automatically from the entity type: line -> aligned length, circle/arc -> radial, two lines (with secondEntityId) -> angular. Rectangle/polyline are rejected as ambiguous.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: { type: 'string', description: 'Entity to dimension' },
        secondEntityId: {
          type: 'string',
          description: 'Second line entity for angular dimension',
        },
        offsetDistance: {
          type: 'number',
          description: 'Offset for aligned line dimension (default 10)',
        },
        mode: {
          type: 'string',
          enum: ['radius', 'diameter'],
          description: 'Radial mode (default radius)',
        },
        leaderAngle: {
          type: 'number',
          description: 'Leader angle in radians (default 0)',
        },
        leaderLength: {
          type: 'number',
          description: 'Leader length (default 2x radius)',
        },
        arcRadius: {
          type: 'number',
          description: 'Arc radius for angular dimension (default 10)',
        },
        layerId: { type: 'string' },
      },
      required: ['entityId'],
    },
    method: 'dimension.addAuto',
  },
  {
    name: 'set_dimension_text',
    description: 'Set or clear the text override on a dimension.',
    inputSchema: {
      type: 'object',
      properties: {
        dimensionId: { type: 'string' },
        textOverride: {
          type: 'string',
          description: 'Custom text (omit to clear)',
        },
      },
      required: ['dimensionId'],
    },
    method: 'dimension.setText',
  },
  {
    name: 'set_dimension_tolerance',
    description: 'Set upper and/or lower tolerance on a dimension.',
    inputSchema: {
      type: 'object',
      properties: {
        dimensionId: { type: 'string' },
        toleranceUpper: { type: 'number', description: 'Upper tolerance' },
        toleranceLower: { type: 'number', description: 'Lower tolerance' },
      },
      required: ['dimensionId'],
    },
    method: 'dimension.setTolerance',
  },

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------
  {
    name: 'list_entities',
    description: 'List entities, optionally filtered by layer or type.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Filter by layer ID' },
        type: {
          type: 'string',
          enum: ['line', 'circle', 'arc', 'rectangle', 'polyline', 'ellipse'],
          description: 'Filter by entity type',
        },
      },
    },
    method: 'query.listEntities',
  },
  {
    name: 'get_entity',
    description: 'Get a single entity by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: { type: 'string' },
      },
      required: ['entityId'],
    },
    method: 'query.getEntity',
  },
  {
    name: 'get_bounds',
    description: 'Get the bounding box of entities (all if no IDs provided).',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs (optional)',
        },
      },
    },
    method: 'query.getBounds',
  },
  {
    name: 'get_anchors',
    description: 'Get available anchor points on an entity.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: { type: 'string' },
      },
      required: ['entityId'],
    },
    method: 'query.getAnchors',
  },
  {
    name: 'measure_distance',
    description: 'Measure distance and angle between two points.',
    inputSchema: {
      type: 'object',
      properties: {
        point1: pointSchema,
        point2: pointSchema,
      },
      required: ['point1', 'point2'],
    },
    method: 'query.measure',
  },
  {
    name: 'get_intersections',
    description: 'Get intersection points between line entities.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to check (optional)',
        },
      },
    },
    method: 'query.intersections',
  },
  {
    name: 'get_snap_points',
    description: 'Get snap points near a given position.',
    inputSchema: {
      type: 'object',
      properties: {
        near: pointSchema,
        radius: {
          type: 'number',
          description: 'Search radius in document units',
        },
      },
      required: ['near', 'radius'],
    },
    method: 'query.snapPoints',
  },
  {
    name: 'get_document_info',
    description:
      'Get document summary: units, precision, entity counts, layers, bounds.',
    inputSchema: { type: 'object', properties: {} },
    method: 'query.getDocumentInfo',
  },

  // -------------------------------------------------------------------------
  // Validation
  // -------------------------------------------------------------------------
  {
    name: 'validate_document',
    description:
      'Validate the document: open contours, duplicates, dangling references, etc.',
    inputSchema: { type: 'object', properties: {} },
    method: 'query.validate',
  },

  // -------------------------------------------------------------------------
  // Render (Phase 5)
  // -------------------------------------------------------------------------
  {
    name: 'render_png',
    description:
      'Render the current canvas view as a PNG image (returned as MCP image content). Requires the running PWA.',
    inputSchema: { type: 'object', properties: {} },
    method: 'render.png',
  },

  // -------------------------------------------------------------------------
  // Annotations (text, hatch)
  // -------------------------------------------------------------------------
  {
    name: 'set_entity_lock',
    description:
      'Lock or unlock entities, dimensions, hatches and/or texts atomically. Smart walls reject individual locks.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        dimensionIds: { type: 'array', items: { type: 'string' } },
        hatchIds: { type: 'array', items: { type: 'string' } },
        textIds: { type: 'array', items: { type: 'string' } },
        locked: {
          type: 'boolean',
          description: 'True to lock, false to unlock',
        },
      },
      required: ['locked'],
    },
    method: 'entity.setLock',
  },
  {
    name: 'add_text',
    description:
      'Add a single-line text annotation (room names, labels, notes) at a left-baseline position.',
    inputSchema: {
      type: 'object',
      properties: {
        position: pointSchema,
        text: { type: 'string', description: 'Annotation text (non-empty)' },
        height: {
          type: 'number',
          description: 'Font height in document units (must be positive)',
        },
        rotation: {
          type: 'number',
          description: 'Rotation in radians (optional)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['position', 'text', 'height'],
    },
    method: 'text.add',
  },
  {
    name: 'edit_text',
    description:
      'Edit the text, height and/or rotation of an existing text annotation. Position moves via move_entities.',
    inputSchema: {
      type: 'object',
      properties: {
        textId: { type: 'string', description: 'Text annotation ID' },
        text: { type: 'string', description: 'New text (non-empty)' },
        height: { type: 'number', description: 'New height (positive)' },
        rotation: { type: 'number', description: 'New rotation in radians' },
      },
      required: ['textId'],
    },
    method: 'text.edit',
  },
  {
    name: 'create_hatch',
    description:
      'Create a hatch or solid fill bounded by existing entities that assemble into closed loops.',
    inputSchema: {
      type: 'object',
      properties: {
        boundaryIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Boundary entity IDs (must assemble into closed loops)',
        },
        kind: {
          type: 'string',
          enum: ['pattern', 'solid'],
          description: 'Pattern fill or solid fill (default pattern)',
        },
        patternId: {
          type: 'string',
          enum: ['lines-0', 'lines-45', 'lines-90', 'cross-45'],
          description: 'Hatch pattern (default lines-45)',
        },
        spacing: {
          type: 'number',
          description:
            'Pattern spacing in document units (default: pattern value; solid ignores this)',
        },
        angle: {
          type: 'number',
          description:
            'Pattern angle in radians (default: pattern value; solid ignores this)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['boundaryIds'],
    },
    method: 'hatch.create',
  },
  {
    name: 'fill_hatch',
    description: 'Convert an existing pattern hatch to a solid fill.',
    inputSchema: {
      type: 'object',
      properties: {
        hatchId: { type: 'string', description: 'Hatch ID' },
      },
      required: ['hatchId'],
    },
    method: 'hatch.fill',
  },

  // -------------------------------------------------------------------------
  // Tools (divide, flooring, draw order, properties, smart wall)
  // -------------------------------------------------------------------------
  {
    name: 'divide_entities',
    description:
      'Split each selected entity into N equal fragments (line, polyline, arc, rectangle, circle). One undo step; invalid members reject atomically.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to divide',
        },
        count: {
          type: 'integer',
          description: 'Number of fragments per entity (minimum 2)',
        },
      },
      required: ['entityIds', 'count'],
    },
    method: 'entity.divide',
  },
  {
    name: 'flooring_grid',
    description:
      'Create a flooring/tile grid of independent rectangles inside a parent rectangle (joints stay empty, alternate rows stagger).',
    inputSchema: {
      type: 'object',
      properties: {
        rectangleId: {
          type: 'string',
          description: 'Parent rectangle entity ID',
        },
        tileWidth: {
          type: 'number',
          description: 'Tile width in document units',
        },
        tileHeight: {
          type: 'number',
          description: 'Tile height in document units',
        },
        joint: {
          type: 'number',
          description: 'Joint gap in document units (>= 0)',
        },
        stagger: {
          type: 'number',
          description: 'Alternate-row offset in document units (>= 0)',
        },
      },
      required: ['rectangleId', 'tileWidth', 'tileHeight', 'joint', 'stagger'],
    },
    method: 'entity.flooringGrid',
  },
  {
    name: 'measure_area',
    description:
      'Measure area and perimeter of one closed entity or several entities that assemble into closed loops. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to measure',
        },
      },
      required: ['entityIds'],
    },
    method: 'query.areaPerimeter',
  },
  {
    name: 'set_draw_order',
    description:
      'Reorder selected entities and/or dimensions within their document arrays: front/back move the selection to an end, forward/backward swap one step.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: { type: 'array', items: { type: 'string' } },
        dimensionIds: { type: 'array', items: { type: 'string' } },
        operation: {
          type: 'string',
          enum: ['front', 'back', 'forward', 'backward'],
          description: 'Draw order operation',
        },
      },
      required: ['operation'],
    },
    method: 'entity.drawOrder',
  },
  {
    name: 'copy_properties',
    description:
      'Eye dropper: copy resolved color, line width, line style and layer from a source to target entities/dimensions/hatches. Geometry stays unchanged.',
    inputSchema: {
      type: 'object',
      properties: {
        source: propertyRefSchema,
        targets: {
          type: 'array',
          items: propertyRefSchema,
          description: 'Target references (kind + id)',
        },
      },
      required: ['source', 'targets'],
    },
    method: 'entity.copyProperties',
  },
  {
    name: 'add_smart_wall',
    description:
      'Draw a double-line smart wall along an axis. Resolves against same-layer walls: the new wall yields (trims flush), collinear touching walls merge, crossed walls split.',
    inputSchema: {
      type: 'object',
      properties: {
        axisStart: pointSchema,
        axisEnd: pointSchema,
        thickness: {
          type: 'number',
          description: 'Wall thickness in document units (must be positive)',
        },
        flip: {
          type: 'boolean',
          description:
            'Put the wall on the other side of the axis (like Shift in the UI)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['axisStart', 'axisEnd', 'thickness'],
    },
    method: 'entity.addSmartWall',
  },

  // -------------------------------------------------------------------------
  // Gesture tools (trim, split, extend, corner trim, fillet, chamfer)
  // -------------------------------------------------------------------------
  {
    name: 'trim_entity',
    description:
      'Trim an entity at a pick point to its cutting intersections (line, polyline, rectangle, arc, circle). Mode relimit keeps only the picked interval.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: { type: 'string', description: 'Target entity ID' },
        point: pointSchema,
        mode: {
          type: 'string',
          enum: ['trim', 'relimit'],
          description: 'Trim mode (default trim)',
        },
        boundaryIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Cutter entity IDs (boundary mode); default: all visible, unlocked, non-hidden entities',
        },
        tolerance: {
          type: 'number',
          description: 'Pick tolerance in document units (default 1e-6)',
        },
      },
      required: ['entityId', 'point'],
    },
    method: 'entity.trim',
  },
  {
    name: 'split_entity',
    description:
      'Split an entity at a pick point, or at all intersections with boundary entities (Segment tool boundary mode).',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: { type: 'string', description: 'Target entity ID' },
        point: pointSchema,
        boundaryIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Boundary entity IDs; splits at all intersections with them',
        },
        currentPen: {
          type: 'boolean',
          description:
            'Give fragments the current pen (active layer, no style overrides), like Ctrl/Alt+click in the UI',
        },
        tolerance: {
          type: 'number',
          description: 'Pick tolerance in document units (default 1e-6)',
        },
      },
      required: ['entityId'],
    },
    method: 'entity.split',
  },
  {
    name: 'extend_entity',
    description:
      'Extend an open line/arc/polyline end to the nearest boundary in its forward path, or theoretically to the supporting line of a reference line.',
    inputSchema: {
      type: 'object',
      properties: {
        entityId: { type: 'string', description: 'Target entity ID' },
        point: pointSchema,
        referenceEntityId: {
          type: 'string',
          description:
            'Reference line ID for the theoretical extend (target must be a line)',
        },
        tolerance: {
          type: 'number',
          description: 'Pick tolerance in document units (default 1e-6)',
        },
      },
      required: ['entityId', 'point'],
    },
    method: 'entity.extend',
  },
  {
    name: 'corner_trim',
    description:
      'Create a corner from two independent lines by moving the picked endpoints to their supporting-line intersection.',
    inputSchema: {
      type: 'object',
      properties: {
        line1Id: { type: 'string' },
        pick1: pointSchema,
        line2Id: { type: 'string' },
        pick2: pointSchema,
        noTrim: {
          type: 'boolean',
          description:
            'No Trim modifier: intersections inside a finite line leave it unchanged',
        },
      },
      required: ['line1Id', 'pick1', 'line2Id', 'pick2'],
    },
    method: 'entity.cornerTrim',
  },
  {
    name: 'fillet_entities',
    description:
      'Fillet two picks (lines, rectangle edges or polyline segments) with a tangent arc. Rectangle sides dissolve into edge lines; previous corner treatments are replaced.',
    inputSchema: {
      type: 'object',
      properties: {
        firstId: { type: 'string', description: 'First target entity ID' },
        firstPick: pointSchema,
        secondId: { type: 'string', description: 'Second target entity ID' },
        secondPick: pointSchema,
        radius: {
          type: 'number',
          description: 'Fillet radius (must be positive)',
        },
        noTrim: {
          type: 'boolean',
          description: 'No Trim modifier: picked lines keep their full length',
        },
        layerId: {
          type: 'string',
          description: 'Layer for the fillet arc (default: active layer)',
        },
        tolerance: {
          type: 'number',
          description: 'Pick tolerance in document units (default 1e-6)',
        },
      },
      required: ['firstId', 'firstPick', 'secondId', 'secondPick', 'radius'],
    },
    method: 'entity.fillet',
  },
  {
    name: 'chamfer_entities',
    description:
      'Chamfer two picks (lines, rectangle edges or polyline segments) with a straight line. Rectangle sides dissolve into edge lines; previous corner treatments are replaced.',
    inputSchema: {
      type: 'object',
      properties: {
        firstId: { type: 'string', description: 'First target entity ID' },
        firstPick: pointSchema,
        secondId: { type: 'string', description: 'Second target entity ID' },
        secondPick: pointSchema,
        distance: {
          type: 'number',
          description: 'Chamfer distance (must be positive)',
        },
        noTrim: {
          type: 'boolean',
          description: 'No Trim modifier: picked lines keep their full length',
        },
        layerId: {
          type: 'string',
          description: 'Layer for the chamfer line (default: active layer)',
        },
        tolerance: {
          type: 'number',
          description: 'Pick tolerance in document units (default 1e-6)',
        },
      },
      required: ['firstId', 'firstPick', 'secondId', 'secondPick', 'distance'],
    },
    method: 'entity.chamfer',
  },
  {
    name: 'chamfer_angular',
    description:
      'Angular chamfer between two lines: distance runs from the corner along the SECOND line, angle is between the chamfer and the second line (pick order is significant).',
    inputSchema: {
      type: 'object',
      properties: {
        line1Id: { type: 'string' },
        pick1: pointSchema,
        line2Id: { type: 'string' },
        pick2: pointSchema,
        distance: {
          type: 'number',
          description:
            'Distance from the corner to the chamfer point on the second line',
        },
        angleDegrees: {
          type: 'number',
          description:
            'Angle between chamfer and second line in degrees (default 45)',
        },
        noTrim: {
          type: 'boolean',
          description: 'No Trim modifier: both lines keep their full length',
        },
        layerId: {
          type: 'string',
          description: 'Layer for the chamfer line (default: active layer)',
        },
      },
      required: ['line1Id', 'pick1', 'line2Id', 'pick2', 'distance'],
    },
    method: 'entity.chamferAngular',
  },

  // -------------------------------------------------------------------------
  // Additional dimensions
  // -------------------------------------------------------------------------
  {
    name: 'add_dimension_arc_length',
    description:
      'Add an arc length dimension to an arc entity: full arc, or a sub-arc when startAngle/midAngle/endAngle are given.',
    inputSchema: {
      type: 'object',
      properties: {
        targetEntityId: { type: 'string', description: 'Arc entity ID' },
        arcOffset: {
          type: 'number',
          description:
            'Radial distance of the dimension arc outside the measured arc (>= 0)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
        startAngle: {
          type: 'number',
          description:
            'Sub-arc start as absolute world angle in radians (all three angles or none; each must lie on the arc sweep)',
        },
        midAngle: {
          type: 'number',
          description:
            'Sub-arc mid as absolute world angle in radians; picks the measured direction',
        },
        endAngle: {
          type: 'number',
          description: 'Sub-arc end as absolute world angle in radians',
        },
      },
      required: ['targetEntityId', 'arcOffset'],
    },
    method: 'dimension.addArcLength',
  },
  {
    name: 'add_dimension_center_line',
    description: 'Add a center-line cross on a circle or arc.',
    inputSchema: {
      type: 'object',
      properties: {
        targetEntityId: {
          type: 'string',
          description: 'Circle or arc entity ID',
        },
        overlap: {
          type: 'number',
          description:
            'Arm overlap past the outline (default: 3 mm in document units)',
        },
        threadSymbol: {
          type: 'boolean',
          description: 'ISO thread symbol (circle targets only)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['targetEntityId'],
    },
    method: 'dimension.addCenterLine',
  },
  {
    name: 'add_dimension_balloon',
    description:
      'Attach a labeled balloon frame to an associative anchor point.',
    inputSchema: {
      type: 'object',
      properties: {
        anchor: anchorSchema,
        point: pointSchema,
        text: { type: 'string', description: 'Label text (default 1)' },
        width: {
          type: 'number',
          description: 'Frame diameter (default: 10 mm in document units)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['anchor', 'point'],
    },
    method: 'dimension.addBalloon',
  },
  {
    name: 'add_dimension_perpendicular_baseline',
    description:
      'Dimension the perpendicular distance from a target to an independent baseline line. With an explicit offsetDistance this also covers the perpendicular ordinate variant.',
    inputSchema: {
      type: 'object',
      properties: {
        baselineEntityId: {
          type: 'string',
          description: 'Baseline line entity ID',
        },
        basePoint: pointSchema,
        targetAnchor: anchorSchema,
        offsetDistance: {
          type: 'number',
          description:
            'Signed offset along the baseline (default: computed 10 mm stacking offset)',
        },
        stackIndex: {
          type: 'integer',
          description: 'Stacking index for the default offset (default 0)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['baselineEntityId', 'basePoint', 'targetAnchor'],
    },
    method: 'dimension.addPerpendicularBaseline',
  },
  {
    name: 'add_dimension_perpendicular_chain',
    description:
      'One segment of a perpendicular chain dimension against a baseline line. anchor1 of later segments is the previous segment anchor2; chainSegmentIndex 0 requires a line_parameter anchor1 on the baseline.',
    inputSchema: {
      type: 'object',
      properties: {
        baselineEntityId: {
          type: 'string',
          description: 'Baseline line entity ID',
        },
        anchor1: anchorSchema,
        anchor2: anchorSchema,
        chainSegmentIndex: {
          type: 'integer',
          description:
            '0 for the baseline-anchored first segment, > 0 for later segments',
        },
        offsetDistance: {
          type: 'number',
          description:
            'Signed offset (default: computed 10 mm offset with fixed sign)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['baselineEntityId', 'anchor1', 'anchor2', 'chainSegmentIndex'],
    },
    method: 'dimension.addPerpendicularChain',
  },

  // -------------------------------------------------------------------------
  // Additional drawing tools
  // -------------------------------------------------------------------------
  {
    name: 'add_polygon',
    description:
      'Add a regular polygon as a closed polyline. Inscribed: vertices on the circle. Circumscribed: side midpoints on the circle.',
    inputSchema: {
      type: 'object',
      properties: {
        center: pointSchema,
        radius: {
          type: 'number',
          description:
            'Inscribed: circumcircle radius. Circumscribed: side-midpoint distance (must be positive)',
        },
        sides: {
          type: 'integer',
          description: 'Number of sides (3..1000)',
        },
        inscribed: {
          type: 'boolean',
          description:
            'Inscribed in the circle (default true) or circumscribed',
        },
        baseAngle: {
          type: 'number',
          description:
            'Rotation of the first vertex/side midpoint in radians (default 0)',
        },
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['center', 'radius', 'sides'],
    },
    method: 'entity.addPolygon',
  },
  {
    name: 'add_parallelogram',
    description:
      'Add a parallelogram as a closed polyline from three corners; the fourth is computed as A + C - B.',
    inputSchema: {
      type: 'object',
      properties: {
        a: pointSchema,
        b: pointSchema,
        c: pointSchema,
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['a', 'b', 'c'],
    },
    method: 'entity.addParallelogram',
  },
  {
    name: 'add_midpoint_line',
    description:
      'Add a line mirrored symmetrically around a center point (mid-point line tool).',
    inputSchema: {
      type: 'object',
      properties: {
        center: pointSchema,
        end: pointSchema,
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['center', 'end'],
    },
    method: 'entity.addMidpointLine',
  },
  {
    name: 'add_parallel_line',
    description:
      'Add a line parallel to a source line; the click point sets side and distance via perpendicular projection.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string', description: 'Source line entity ID' },
        point: pointSchema,
        layerId: { type: 'string', description: 'Target layer ID' },
      },
      required: ['sourceId', 'point'],
    },
    method: 'entity.addParallelLine',
  },

  // -------------------------------------------------------------------------
  // Hatch edit and layer management
  // -------------------------------------------------------------------------
  {
    name: 'edit_hatch',
    description:
      'Edit pattern, spacing and angle of an existing hatch. A solid fill stays solid only while its pattern is unchanged; any other pattern converts it to a pattern fill.',
    inputSchema: {
      type: 'object',
      properties: {
        hatchId: { type: 'string', description: 'Hatch ID' },
        patternId: {
          type: 'string',
          enum: ['lines-0', 'lines-45', 'lines-90', 'cross-45'],
          description: 'Hatch pattern (default: current pattern)',
        },
        spacing: {
          type: 'number',
          description:
            'Pattern spacing in document units (default: current value)',
        },
        angle: {
          type: 'number',
          description: 'Pattern angle in radians (default: current value)',
        },
      },
      required: ['hatchId'],
    },
    method: 'hatch.edit',
  },
  {
    name: 'update_layer',
    description:
      'Update layer properties (name, color, line width, line style, visibility, lock). A locked or hidden active layer moves to the first visible unlocked layer.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer ID' },
        name: { type: 'string', description: 'New layer name' },
        color: { type: 'string', description: 'Layer color (hex)' },
        lineWidth: {
          type: 'number',
          description: 'Line width (must be positive)',
        },
        lineStyle: {
          type: 'string',
          enum: ['solid', 'dashed', 'center', 'hidden'],
          description: 'Line style',
        },
        visible: { type: 'boolean', description: 'Layer visibility' },
        locked: { type: 'boolean', description: 'Layer lock' },
      },
      required: ['layerId'],
    },
    method: 'layer.update',
  },
  {
    name: 'delete_layer',
    description:
      'Delete a layer; its entities, dimensions, hatches and texts are reassigned to the geometry layer or first remaining layer. The geometry layer and the last layer cannot be deleted; layers holding locked objects are rejected.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer ID' },
      },
      required: ['layerId'],
    },
    method: 'layer.delete',
  },
  {
    name: 'set_active_layer',
    description: 'Set the active layer (must exist, be visible and unlocked).',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer ID' },
      },
      required: ['layerId'],
    },
    method: 'layer.setActive',
  },
  {
    name: 'reorder_layer',
    description: 'Move a layer up or down in the layer list by an offset.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer ID' },
        offset: {
          type: 'integer',
          description: 'Positions to move (positive = down the list, non-zero)',
        },
      },
      required: ['layerId', 'offset'],
    },
    method: 'layer.reorder',
  },

  // -------------------------------------------------------------------------
  // Edit Objects
  // -------------------------------------------------------------------------
  {
    name: 'edit_entities',
    description:
      'Edit Objects: update style (layer, color, line width, line style, lock), arrowheads (lines/arcs) and geometry (line endpoints, polyline first/last vertex, circle center+radius, arc center+radius+angles in degrees, ellipse center+radii+rotation in degrees) atomically. Omitted fields stay unchanged; smart walls are rejected.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to edit',
        },
        style: {
          type: 'object',
          properties: {
            layerId: { type: 'string', description: 'Target layer ID' },
            color: { type: 'string', description: 'Color override (hex)' },
            lineWidth: { type: 'number', description: 'Line width (positive)' },
            lineStyle: {
              type: 'string',
              enum: ['solid', 'dashed', 'center', 'hidden'],
            },
            locked: { type: 'boolean', description: 'Entity lock' },
          },
        },
        arrowheads: {
          type: 'object',
          properties: {
            arrowStart: { type: 'boolean', description: 'Arrow at start' },
            arrowEnd: { type: 'boolean', description: 'Arrow at end' },
            arrowWidth: {
              type: 'number',
              description: 'Arrowhead width (positive)',
            },
          },
          description: 'Lines and arcs only',
        },
        geometry: {
          type: 'object',
          properties: {
            startX: { type: 'number' },
            startY: { type: 'number' },
            endX: { type: 'number' },
            endY: { type: 'number' },
            centerX: { type: 'number' },
            centerY: { type: 'number' },
            radius: { type: 'number' },
            startAngleDeg: {
              type: 'number',
              description: 'Arc start angle in degrees',
            },
            endAngleDeg: {
              type: 'number',
              description: 'Arc end angle in degrees',
            },
            radiusX: { type: 'number' },
            radiusY: { type: 'number' },
            rotationDeg: {
              type: 'number',
              description: 'Ellipse rotation in degrees',
            },
          },
          description:
            'Lines, polylines (first/last vertex), circles, arcs, ellipses; omitted fields stay unchanged',
        },
      },
      required: ['entityIds'],
    },
    method: 'entity.edit',
  },
  {
    name: 'copy_to_clipboard',
    description:
      'Copy a selection into the scattocad-clipboard JSON envelope (returned as data). Referenced geometry travels with dimensions and hatches. Read-only; paste it back with paste_entities, also across documents.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to copy',
        },
        dimensionIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Dimension IDs to copy',
        },
        hatchIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Hatch IDs to copy',
        },
        textIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Text annotation IDs to copy',
        },
      },
    },
    method: 'clipboard.copy',
  },
  {
    name: 'paste_entities',
    description:
      'Paste a scattocad-clipboard JSON envelope (from copy_to_clipboard) centered on a world point. Fresh ids, group remap, source-unit conversion and layer fallback like the UI Paste command.',
    inputSchema: {
      type: 'object',
      properties: {
        data: {
          type: 'string',
          description: 'Serialized scattocad-clipboard envelope JSON',
        },
        center: {
          ...pointSchema,
          description: 'World point the pasted bounds are centered on',
        },
      },
      required: ['data', 'center'],
    },
    method: 'clipboard.paste',
  },
  {
    name: 'group_entities',
    description:
      'Group entities under one fresh group id (UI Ctrl+G). Requires at least two entities; locked entities stay groupable.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          description: 'Entity IDs to group',
        },
      },
      required: ['entityIds'],
    },
    method: 'entity.group',
  },
  {
    name: 'ungroup_entities',
    description:
      'Clear the group id of entities (UI Ctrl+Shift+G). Entities without a group are untouched.',
    inputSchema: {
      type: 'object',
      properties: {
        entityIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Entity IDs to ungroup',
        },
      },
      required: ['entityIds'],
    },
    method: 'entity.ungroup',
  },
  {
    name: 'set_units',
    description:
      'Change document units (mm/cm/m/inch). All lengths scale so real-world sizes stay constant, like the UI Drawing Settings dialog.',
    inputSchema: {
      type: 'object',
      properties: {
        units: {
          type: 'string',
          enum: ['mm', 'cm', 'm', 'inch'],
          description: 'Target unit system',
        },
      },
      required: ['units'],
    },
    method: 'document.setUnits',
  },
  {
    name: 'set_drawing_settings',
    description:
      'Merge partial drawing settings (grid, nudge, hit radius, dimension number format, snap filter, angles) and optionally the document precision (integer 0-12). Invalid values reject like serializeDocument.',
    inputSchema: {
      type: 'object',
      properties: {
        settings: {
          type: 'object',
          description:
            'Partial DrawingSettings merge; omitted fields stay unchanged',
          properties: {
            gridSpacing: { type: 'number' },
            gridColor: {
              type: 'string',
              description: 'Hex color #rrggbb; omit to follow the theme',
            },
            gridSubdivisions: { type: 'integer', minimum: 1 },
            nudgeDistance: { type: 'number' },
            hitRadiusPx: { type: 'integer', minimum: 0, maximum: 100 },
            dimensionLeadingZeros: { type: 'boolean' },
            dimensionTrailingZeros: { type: 'boolean' },
            dimensionFractionDenominator: {
              type: 'integer',
              minimum: 1,
              maximum: 256,
            },
            percentPoint: { type: 'number', minimum: 1, maximum: 99 },
            baseAngles: { type: 'string' },
            additionalAngles: { type: 'string' },
            snapFilter: { type: 'object' },
            defaultLayerStyle: { type: 'object' },
          },
        },
        precision: {
          type: 'integer',
          minimum: 0,
          maximum: 12,
          description: 'Document precision (decimal places)',
        },
      },
    },
    method: 'document.setDrawingSettings',
  },
];
