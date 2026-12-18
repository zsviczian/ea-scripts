/**
 * @file layoutMetrics.js
 * @overview Fold-aware subtree dimensions and stable node ordering.
 * Context accessors retain live per-invocation state; no plugin/view singleton is introduced.
 */

/** Creates this subsystem against the invocation-owned context. */
export function createLayoutMetrics(runtimeContext) {
  const getMindmapOrder = (node) => {
    const o = node?.customData?.mindmapOrder;
    return typeof o === "number" && Number.isFinite(o) ? o : 0;
  };

  let layoutFootprints = null;

  const hasBranchArrowConnection = (el, allElements) =>
    Boolean(
      el &&
        allElements?.some(
          (a) =>
            a.type === "arrow" &&
            a.customData?.isBranch &&
            (a.startBinding?.elementId === el.id || a.endBinding?.elementId === el.id),
        ),
    );

  // A mindmapOrder label without any branch arrow is not part of this tree
  // (e.g. an orphan label grouped as annotation); treat it like decoration
  // instead of letting it claim group ownership.
  const isConnectedMindmapNode = (el, allElements) =>
    Boolean(
      el &&
        (el.customData?.growthMode ||
          (typeof el.customData?.mindmapOrder !== "undefined" &&
            hasBranchArrowConnection(el, allElements))),
    );

  const isMindmapStructuralElement = (el, allElements) =>
    Boolean(
      el?.customData?.isBranch ||
        el?.customData?.growthMode ||
        el?.customData?.isBoundary ||
        isConnectedMindmapNode(el, allElements),
    );

  // A node's layout footprint includes only the node itself and non-mindmap
  // elements grouped with it (handwriting, loose text, images, shapes, etc.).
  // Branch arrows, boundaries, fold indicators, and other mindmap nodes are
  // structural scene elements and must never inflate the footprint.
  const isFootprintDecoration = (el, node, allElements) => {
    if (!el || el.id === node.id || el.isDeleted) return false;
    if (isMindmapStructuralElement(el, allElements)) return false;
    if (node.customData?.foldIndicatorId && el.id === node.customData.foldIndicatorId) return false;
    return true;
  };

  // Only single-node groups describe a node's own attachments. Outer groups
  // that span a whole branch (multiple mindmap nodes) are structural: sharing
  // their bounding box with every member would make each nested subtree grow
  // on every layout pass until the map explodes.
  const getFootprintElements = (node, allElements) => {
    const collected = new Map([[node.id, node]]);
    if (!node.groupIds || node.groupIds.length === 0) return [node];
    node.groupIds.forEach((groupId) => {
      const members = allElements.filter(
        (el) =>
          el &&
          !el.isDeleted &&
          (el.id === node.id || el.groupIds?.some((gid) => gid === groupId)),
      );
      const structuralCount = members.filter(
        (el) => el.id === node.id || isConnectedMindmapNode(el, allElements),
      ).length;
      if (structuralCount !== 1) return;
      members.forEach((el) => {
        if (el.id === node.id || isFootprintDecoration(el, node, allElements)) {
          collected.set(el.id, el);
        }
      });
    });
    return Array.from(collected.values());
  };

  const getNodeBox = (node, allElements) => {
    if (node.groupIds && node.groupIds.length > 0) {
      const footprintElements = getFootprintElements(node, allElements);
      if (footprintElements.length > 1) {
        const box = ExcalidrawLib.getCommonBoundingBox(footprintElements);
        return {
          ...box,
          elements: footprintElements,
          isGroup: true,
        };
      }
    }
    return {
      minX: node.x,
      minY: node.y,
      width: node.width,
      height: node.height,
      elements: [node],
      isGroup: false,
    };
  };

  const getFrameAnchors = (node, elements) => {
    const anchors = { left: false, right: false, up: false, down: false };
    const centerX = node.x + node.width / 2;
    const centerY = node.y + node.height / 2;
    const nodeRight = node.x + node.width;
    const nodeBottom = node.y + node.height;
    const MIN_OVERHANG = 1;
    for (const el of elements ?? []) {
      if (!el || el.id === node.id || el.isDeleted) continue;
      const elRight = el.x + el.width;
      const elBottom = el.y + el.height;
      const crossesY = el.y <= centerY && elBottom >= centerY;
      const crossesX = el.x <= centerX && elRight >= centerX;
      // Only route the outgoing line to the footprint edge when an attachment
      // actually sits in the path of the node's centreline and extends past
      // the node in that direction. Notes placed below or to one side do not
      // drag the anchor away from the real text/shape.
      if (crossesY && elRight > nodeRight + MIN_OVERHANG) anchors.right = true;
      if (crossesY && el.x < node.x - MIN_OVERHANG) anchors.left = true;
      if (crossesX && elBottom > nodeBottom + MIN_OVERHANG) anchors.down = true;
      if (crossesX && el.y < node.y - MIN_OVERHANG) anchors.up = true;
    }
    return anchors;
  };

  const makeFootprint = (node, box) => {
    const boxMaxX = box.minX + box.width;
    const boxMaxY = box.minY + box.height;
    const padLeft = Math.max(0, node.x - box.minX);
    const padTop = Math.max(0, node.y - box.minY);
    const padRight = Math.max(0, boxMaxX - (node.x + node.width));
    const padBottom = Math.max(0, boxMaxY - (node.y + node.height));
    return {
      padLeft,
      padTop,
      padRight,
      padBottom,
      width: padLeft + node.width + padRight,
      height: padTop + node.height + padBottom,
      elements: box.elements,
      isGroup: box.isGroup,
      frameAnchors: getFrameAnchors(node, box.elements),
    };
  };

  // Layout runs move nodes one by one while grouped decorations are translated
  // at the end. Snapshot footprints before moving so virtual boxes stay rigidly
  // attached to their node throughout the pass.
  const captureNodeFootprints = (allElements) => {
    const snapshot = new Map();
    allElements.forEach((el) => {
      if (!el || el.isDeleted || el.type === "arrow") return;
      if (el.customData?.isBranch || el.customData?.isBoundary) return;
      snapshot.set(el.id, makeFootprint(el, getNodeBox(el, allElements)));
    });
    layoutFootprints = snapshot;
  };

  const releaseNodeFootprints = () => {
    layoutFootprints = null;
  };

  const getNodeFootprint = (node, allElements) => {
    if (layoutFootprints?.has(node.id)) return layoutFootprints.get(node.id);
    return makeFootprint(node, getNodeBox(node, allElements));
  };

  const shouldAnchorToFrame = (node, direction, allElements) =>
    Boolean(getNodeFootprint(node, allElements).frameAnchors?.[direction]);

  const getNodeLayoutBox = (node, allElements) => {
    const footprint = getNodeFootprint(node, allElements);
    const minX = node.x - footprint.padLeft;
    const minY = node.y - footprint.padTop;
    return {
      minX,
      minY,
      maxX: minX + footprint.width,
      maxY: minY + footprint.height,
      width: footprint.width,
      height: footprint.height,
      elements: footprint.elements,
      isGroup: footprint.isGroup,
    };
  };

  const sortChildrenStable = (children, allElements) => {
    children.sort((a, b) => {
      const ao = getMindmapOrder(a),
        bo = getMindmapOrder(b);
      if (ao !== bo) return ao - bo;
      // Fallback sort by Y position (visual order)
      const ya = allElements ? getNodeLayoutBox(a, allElements).minY : a.y;
      const yb = allElements ? getNodeLayoutBox(b, allElements).minY : b.y;
      const dy = ya - yb;
      if (dy !== 0) return dy;
      return String(a.id).localeCompare(String(b.id));
    });
  };

  const getSubtreeHeight = (nodeId, allElements, childrenByParent, heightCache, elementById) => {
    if (heightCache?.has(nodeId)) return heightCache.get(nodeId);
    const node = elementById?.get(nodeId) ?? allElements.find((el) => el.id === nodeId);
    if (!node) return 0;
    const nodeBox = getNodeLayoutBox(node, allElements);
    if (node.customData?.isFolded) {
      const foldedHeight = nodeBox.height;
      if (heightCache) heightCache.set(nodeId, foldedHeight);
      return foldedHeight;
    }
    // Bypass calculation and use the true visual bounding box for manual submaps
    if (node.customData?.isAdditionalRoot && node.customData?.autoLayoutDisabled) {
      const branchIds = runtimeContext.getBranchElementIds(nodeId, allElements);
      const branchElements = allElements.filter(
        (el) => branchIds.includes(el.id) && el.opacity > 0 && !el.isDeleted,
      );
      const bbox = runtimeContext.ea.getBoundingBox(branchElements);
      const height = bbox.height;
      if (heightCache) heightCache.set(nodeId, height);
      return height;
    }
    const children =
      childrenByParent?.get(nodeId) ?? runtimeContext.getChildrenNodes(nodeId, allElements);
    const unpinnedChildren = children.filter((child) => !child.customData?.isPinned);
    let totalHeight = 0;
    if (unpinnedChildren.length === 0) {
      totalHeight = nodeBox.height;
    } else {
      let childrenHeight = 0;
      unpinnedChildren.forEach((child, index) => {
        childrenHeight += getSubtreeHeight(
          child.id,
          allElements,
          childrenByParent,
          heightCache,
          elementById,
        );
        if (index < unpinnedChildren.length - 1) {
          const childNode =
            elementById?.get(child.id) ?? allElements.find((el) => el.id === child.id);
          // Check if child behaves as a leaf (ignoring pinned descendants)
          const grandChildren =
            childrenByParent?.get(child.id) ??
            runtimeContext.getChildrenNodes(child.id, allElements);
          const hasUnpinnedGrandChildren = grandChildren.some((gc) => !gc.customData?.isPinned);
          const fontSize = childNode.fontSize ?? 20;
          const gap = !hasUnpinnedGrandChildren
            ? Math.round(fontSize * runtimeContext.layoutSettings.GAP_MULTIPLIER)
            : runtimeContext.layoutSettings.GAP_Y;
          childrenHeight += gap;
        }
      });
      totalHeight = Math.max(nodeBox.height, childrenHeight);
    }
    // Feature: Boundary Spacing
    // If the node has a visual boundary, add padding to the total subtree height
    // The boundary adds 15px padding on all sides (see updateNodeBoundary), so we add 2*15=30px
    if (node.customData?.boundaryId) {
      totalHeight += 30;
    }
    if (heightCache) heightCache.set(nodeId, totalHeight);
    return totalHeight;
  };

  const getSubtreeWidth = (nodeId, allElements, childrenByParent, widthCache, elementById) => {
    if (widthCache?.has(nodeId)) return widthCache.get(nodeId);
    const node = elementById?.get(nodeId) ?? allElements.find((el) => el.id === nodeId);
    if (!node) return 0;
    const nodeBox = getNodeLayoutBox(node, allElements);
    if (node.customData?.isFolded) {
      const foldedWidth = nodeBox.width;
      if (widthCache) widthCache.set(nodeId, foldedWidth);
      return foldedWidth;
    }
    const children =
      childrenByParent?.get(nodeId) ?? runtimeContext.getChildrenNodes(nodeId, allElements);
    const unpinnedChildren = children.filter((child) => !child.customData?.isPinned);
    let totalWidth = 0;
    if (unpinnedChildren.length === 0) {
      totalWidth = nodeBox.width;
    } else {
      let childrenWidth = 0;
      unpinnedChildren.forEach((child, index) => {
        childrenWidth += getSubtreeWidth(
          child.id,
          allElements,
          childrenByParent,
          widthCache,
          elementById,
        );
        if (index < unpinnedChildren.length - 1) {
          const childNode =
            elementById?.get(child.id) ?? allElements.find((el) => el.id === child.id);
          // Check if child behaves as a leaf (ignoring pinned descendants)
          const grandChildren =
            childrenByParent?.get(child.id) ??
            runtimeContext.getChildrenNodes(child.id, allElements);
          const hasUnpinnedGrandChildren = grandChildren.some((gc) => !gc.customData?.isPinned);
          const fontSize = childNode.fontSize ?? 20;
          // For vertical layouts, we reuse GAP_Y as the horizontal sibling gap to maintain proportion
          const gap = !hasUnpinnedGrandChildren
            ? Math.round(fontSize * runtimeContext.layoutSettings.GAP_MULTIPLIER)
            : runtimeContext.layoutSettings.GAP_Y;
          childrenWidth += gap;
        }
      });
      totalWidth = Math.max(nodeBox.width, childrenWidth);
    }
    // Feature: Boundary Spacing
    // If the node has a visual boundary, add padding to the total subtree height
    // The boundary adds 15px padding on all sides (see updateNodeBoundary), so we add 2*15=30px
    if (node.customData?.boundaryId) {
      totalWidth += 30;
    }
    if (widthCache) widthCache.set(nodeId, totalWidth);
    return totalWidth;
  };

  const getVerticalPlacementWidth = (
    nodeId,
    allElements,
    childrenByParent,
    widthCache,
    elementById,
    placementWidthCache = null,
  ) => {
    if (placementWidthCache?.has(nodeId)) return placementWidthCache.get(nodeId);
    const node = elementById?.get(nodeId) ?? allElements.find((el) => el.id === nodeId);
    if (!node) return 0;
    const baseWidth = getSubtreeWidth(
      nodeId,
      allElements,
      childrenByParent,
      widthCache,
      elementById,
    );
    // Short-circuit if this is a manual submap
    if (
      node.customData?.isAdditionalRoot !== true ||
      node.customData?.autoLayoutDisabled === true
    ) {
      if (placementWidthCache) placementWidthCache.set(nodeId, baseWidth);
      return baseWidth;
    }
    const mode = node.customData?.growthMode;
    if (!["Right-facing", "Left-facing", "Right-Left"].includes(mode)) {
      if (placementWidthCache) placementWidthCache.set(nodeId, baseWidth);
      return baseWidth;
    }
    const children =
      childrenByParent?.get(nodeId) ?? runtimeContext.getChildrenNodes(nodeId, allElements);
    const unpinnedChildren = children.filter((child) => !child.customData?.isPinned);
    if (unpinnedChildren.length === 0) {
      if (placementWidthCache) placementWidthCache.set(nodeId, baseWidth);
      return baseWidth;
    }
    const childWidths = unpinnedChildren.map((child) =>
      getVerticalPlacementWidth(
        child.id,
        allElements,
        childrenByParent,
        widthCache,
        elementById,
        placementWidthCache,
      ),
    );
    const nodeBox = getNodeLayoutBox(node, allElements);
    const nodeWidth = nodeBox.width;
    const primaryGap = runtimeContext.layoutSettings.GAP_X;
    const compactMinWidth = nodeWidth + runtimeContext.layoutSettings.GAP_Y * 2;
    let projectedWidth;
    if (mode === "Right-facing" || mode === "Left-facing") {
      const maxChildWidth = childWidths.reduce((max, width) => Math.max(max, width), 0);
      const directionalRawWidth = Math.max(nodeWidth, nodeWidth + primaryGap + maxChildWidth);
      // Single-sided directional submaps mostly expand away from siblings.
      // Compress their reserved slot width to avoid over-spacing in vertical parent layout.
      const singleSideBlend =
        runtimeContext.layoutSettings.VERTICAL_SUBTREE_WIDTH_BLEND_SINGLE ??
        runtimeContext.LAYOUT_METADATA.VERTICAL_SUBTREE_WIDTH_BLEND_SINGLE.def;
      projectedWidth = Math.max(
        compactMinWidth,
        nodeWidth + (directionalRawWidth - nodeWidth) * singleSideBlend,
      );
    } else {
      const nodeCenterX = nodeBox.minX + nodeBox.width / 2;
      let leftMax = 0;
      let rightMax = 0;
      unpinnedChildren.forEach((child, index) => {
        const childBox = getNodeLayoutBox(child, allElements);
        const childCenterX = childBox.minX + childBox.width / 2;
        if (childCenterX < nodeCenterX) {
          leftMax = Math.max(leftMax, childWidths[index]);
        } else {
          rightMax = Math.max(rightMax, childWidths[index]);
        }
      });
      const directionalRawWidth =
        nodeWidth +
        (leftMax > 0 ? primaryGap + leftMax : 0) +
        (rightMax > 0 ? primaryGap + rightMax : 0);
      // Dual-sided maps need more reserved width than single-sided ones, but still less than full bbox width.
      const dualSideBlend =
        runtimeContext.layoutSettings.VERTICAL_SUBTREE_WIDTH_BLEND_DUAL ??
        runtimeContext.LAYOUT_METADATA.VERTICAL_SUBTREE_WIDTH_BLEND_DUAL.def;
      projectedWidth = Math.max(
        compactMinWidth,
        nodeWidth + (Math.max(nodeWidth, directionalRawWidth) - nodeWidth) * dualSideBlend,
      );
    }
    if (node.customData?.boundaryId) {
      projectedWidth += 30;
    }
    const effectiveWidth = Math.min(baseWidth, projectedWidth);
    // Smooth width growth so adding the 2nd/3rd child does not suddenly blow up sibling spacing.
    const widthExtra = Math.max(0, effectiveWidth - nodeWidth);
    const smoothThresholdMultiplier =
      runtimeContext.layoutSettings.VERTICAL_SUBTREE_SMOOTH_THRESHOLD_MULTIPLIER ??
      runtimeContext.LAYOUT_METADATA.VERTICAL_SUBTREE_SMOOTH_THRESHOLD_MULTIPLIER.def;
    const softThreshold = Math.max(
      runtimeContext.layoutSettings.GAP_X,
      runtimeContext.layoutSettings.GAP_Y * smoothThresholdMultiplier,
    );
    let smoothedWidth = effectiveWidth;
    if (widthExtra > softThreshold) {
      const smoothMinScale =
        runtimeContext.layoutSettings.VERTICAL_SUBTREE_SMOOTH_MIN_SCALE ??
        runtimeContext.LAYOUT_METADATA.VERTICAL_SUBTREE_SMOOTH_MIN_SCALE.def;
      const compressionScale = Math.max(smoothMinScale, runtimeContext.layoutSettings.GAP_X * 2);
      const remaining = widthExtra - softThreshold;
      const compressedRemaining = compressionScale * Math.log1p(remaining / compressionScale);
      smoothedWidth = nodeWidth + softThreshold + compressedRemaining;
    }
    if (placementWidthCache) placementWidthCache.set(nodeId, smoothedWidth);
    return smoothedWidth;
  };
  return {
    getMindmapOrder,
    getNodeBox,
    getNodeFootprint,
    shouldAnchorToFrame,
    getNodeLayoutBox,
    captureNodeFootprints,
    releaseNodeFootprints,
    sortChildrenStable,
    getSubtreeHeight,
    getSubtreeWidth,
    getVerticalPlacementWidth,
  };
}
