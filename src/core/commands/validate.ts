import type { ScattoCadDocument } from '../storage/DocumentSchema';
import type { ValidateResult, ValidationIssue } from './types';

export function validate(document: ScattoCadDocument): ValidateResult {
  const issues: ValidationIssue[] = [];
  const entityIds = new Set<string>();
  const layerMap = new Map(document.layers.map((l) => [l.id, l]));

  // Check for duplicate entity IDs
  for (const entity of document.entities) {
    if (entityIds.has(entity.id)) {
      issues.push({
        type: 'duplicate_entity',
        entityId: entity.id,
        message: `Duplicate entity ID: ${entity.id}`,
      });
    }
    entityIds.add(entity.id);
  }

  // Check entities on locked/hidden layers
  for (const entity of document.entities) {
    const layer = layerMap.get(entity.layerId);
    if (layer?.locked) {
      issues.push({
        type: 'entity_on_locked_layer',
        entityId: entity.id,
        message: `Entity on locked layer: ${layer.name}`,
      });
    }
    if (layer && !layer.visible) {
      issues.push({
        type: 'entity_on_hidden_layer',
        entityId: entity.id,
        message: `Entity on hidden layer: ${layer.name}`,
      });
    }
  }

  // Check dangling dimension references
  for (const dim of document.dimensions) {
    if (dim.type === 'dimension_linear' || dim.type === 'dimension_aligned') {
      if (!entityIds.has(dim.anchor1.entityId)) {
        issues.push({
          type: 'dangling_dimension_reference',
          dimensionId: dim.id,
          message: `Dimension ${dim.id} references missing entity: ${dim.anchor1.entityId}`,
        });
      }
      if (!entityIds.has(dim.anchor2.entityId)) {
        issues.push({
          type: 'dangling_dimension_reference',
          dimensionId: dim.id,
          message: `Dimension ${dim.id} references missing entity: ${dim.anchor2.entityId}`,
        });
      }
    } else if (
      dim.type === 'dimension_perpendicularBaseline' ||
      dim.type === 'dimension_perpendicularChain'
    ) {
      for (const id of [
        dim.baselineEntityId,
        dim.anchor1.entityId,
        dim.anchor2.entityId,
      ]) {
        if (id && !entityIds.has(id)) {
          issues.push({
            type: 'dangling_dimension_reference',
            dimensionId: dim.id,
            message: `Dimension ${dim.id} references missing entity: ${id}`,
          });
        }
      }
    } else if (dim.type === 'dimension_radial') {
      if (!entityIds.has(dim.targetEntityId)) {
        issues.push({
          type: 'dangling_dimension_reference',
          dimensionId: dim.id,
          message: `Dimension ${dim.id} references missing entity: ${dim.targetEntityId}`,
        });
      }
    } else if (dim.type === 'dimension_angular') {
      if (!entityIds.has(dim.line1EntityId)) {
        issues.push({
          type: 'dangling_dimension_reference',
          dimensionId: dim.id,
          message: `Dimension ${dim.id} references missing line: ${dim.line1EntityId}`,
        });
      }
      if (!entityIds.has(dim.line2EntityId)) {
        issues.push({
          type: 'dangling_dimension_reference',
          dimensionId: dim.id,
          message: `Dimension ${dim.id} references missing line: ${dim.line2EntityId}`,
        });
      }
    }
  }

  // Check for open contours (simplified: open polylines with 2+ vertices)
  for (const entity of document.entities) {
    if (
      entity.type === 'polyline' &&
      !entity.closed &&
      entity.vertices.length >= 2
    ) {
      issues.push({
        type: 'open_contour',
        entityId: entity.id,
        message: `Open polyline contour: ${entity.id}`,
      });
    }
  }

  // Check for undimensioned closed contours (simplified)
  const dimensionedEntityIds = new Set<string>();
  for (const dim of document.dimensions) {
    if (dim.type === 'dimension_linear' || dim.type === 'dimension_aligned') {
      dimensionedEntityIds.add(dim.anchor1.entityId);
      dimensionedEntityIds.add(dim.anchor2.entityId);
    } else if (
      dim.type === 'dimension_perpendicularBaseline' ||
      dim.type === 'dimension_perpendicularChain'
    ) {
      dimensionedEntityIds.add(dim.baselineEntityId);
      dimensionedEntityIds.add(dim.anchor1.entityId);
      dimensionedEntityIds.add(dim.anchor2.entityId);
    } else if (dim.type === 'dimension_radial') {
      dimensionedEntityIds.add(dim.targetEntityId);
    } else if (dim.type === 'dimension_angular') {
      dimensionedEntityIds.add(dim.line1EntityId);
      dimensionedEntityIds.add(dim.line2EntityId);
    }
  }
  for (const entity of document.entities) {
    const isClosedContour =
      (entity.type === 'polyline' && entity.closed) ||
      entity.type === 'rectangle' ||
      entity.type === 'circle';
    if (isClosedContour && !dimensionedEntityIds.has(entity.id)) {
      issues.push({
        type: 'undimensioned_contour',
        entityId: entity.id,
        message: `Undimensioned closed contour: ${entity.id}`,
      });
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}
