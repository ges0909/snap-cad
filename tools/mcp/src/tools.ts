/**
 * MCP tool definitions for SnapCAD commands.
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
          enum: ['line', 'circle', 'arc', 'rectangle', 'polyline'],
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
];
