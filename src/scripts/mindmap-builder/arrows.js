/**
 * @file arrows.js
 * @overview arrows implementation extracted from Mindmap Builder.
 * Context accessors retain live per-invocation state; no plugin/view singleton is introduced.
 */

/** Creates this subsystem against the invocation-owned context. */
export function createArrows(runtimeContext) {
  const addUpdateArrowLabel = (arrow, text) => {
    if (!arrow) {
      return;
    }
    const maybeTextElement = runtimeContext.ea.getBoundTextElement(arrow, true);
    let textElement = maybeTextElement.eaElement;
    if (!textElement && maybeTextElement.sceneElement) {
      runtimeContext.ea.copyViewElementsToEAforEditing([maybeTextElement.sceneElement]);
      textElement = runtimeContext.ea.getElement(maybeTextElement.sceneElement.id);
    }
    if (textElement) {
      if (!text) {
        textElement.isDeleted = true;
      } else {
        textElement.rawText = text;
        textElement.text = text;
        textElement.originalText = text;
      }
      return;
    }
    if (!text) {
      return;
    }
    const x = arrow.x + arrow.width / 2;
    const y = arrow.y + arrow.height / 2;
    const textId = runtimeContext.ea.addText(x, y, text);
    const textEl = runtimeContext.ea.getElement(textId);
    textEl.strokeColor = arrow.strokeColor;
    textEl.containerId = arrow.id;
    textEl.textAlign = "center";
    textEl.textVerticalAlign = "middle";
    textEl.fontSize = Math.floor(textEl.fontSize / 2);
    arrow.boundElements = [
      {
        type: "text",
        id: textId,
      },
    ];
  };

  const configureArrow = (context) => {
    const {
      arrowId,
      isChildRight,
      isChildBelow,
      startId,
      endId,
      coordinates,
      isRadial,
      layoutDirection,
    } = context;
    const { sX, sY, eX, eY } = coordinates;
    const eaArrow = runtimeContext.ea.getElement(arrowId);
    const isVertical = layoutDirection === "vertical";
    // Bind each arrow end to the exact point where it was drawn. When a node
    // belongs to a grouped footprint the coordinates sit on the footprint's
    // outer frame, so the bound fixed point can legitimately fall outside
    // [0, 1] (Excalidraw supports ratios up to 10 on either axis).
    const resolveFixedPoint = (elementId, x, y, fallback) => {
      const element = runtimeContext.ea.getElement(elementId);
      if (!element || !element.width || !element.height) return fallback;
      const settle = (ratio) => {
        if (!Number.isFinite(ratio)) return 0.5;
        if (Math.abs(ratio) < 0.0001) return 0.0001;
        if (Math.abs(ratio - 1) < 0.0001) return 0.9999;
        if (Math.abs(ratio - 0.5) < 0.0001) return 0.5001;
        return ratio;
      };
      return [settle((x - element.x) / element.width), settle((y - element.y) / element.height)];
    };
    if (isVertical) {
      // Configure Binding Points (using .0001/.9999 to avoid jumping effect)
      // In Radial mode, bind to the center (0.5) of the root node
      const startRatio = isRadial ? 0.50001 : isChildBelow ? 0.9999 : 0.0001;
      const endRatio = isChildBelow ? 0.0001 : 0.9999;
      const centerRatio = 0.5001;
      eaArrow.startBinding = {
        ...eaArrow.startBinding,
        elementId: startId,
        mode: "orbit",
        fixedPoint: resolveFixedPoint(startId, sX, sY, [centerRatio, startRatio]),
      };
      eaArrow.endBinding = {
        ...eaArrow.endBinding,
        elementId: endId,
        mode: "orbit",
        fixedPoint: resolveFixedPoint(endId, eX, eY, [centerRatio, endRatio]),
      };
      eaArrow.x = sX;
      eaArrow.y = sY;
      const dx = eX - sX;
      const dy = eY - sY;
      if (runtimeContext.arrowType === "straight") {
        eaArrow.roundness = null;
        eaArrow.points = [
          [0, 0],
          [dx, dy],
        ];
      } else {
        eaArrow.roundness = {
          type: 2,
        };
        if (isRadial) {
          // Swapped coefficients for vertical curve: Y progresses faster than X initially
          eaArrow.points = [
            [0, 0],
            [dx * 0.75, (dy * 2) / 3],
            [dx, dy],
          ];
        } else {
          // Swapped coefficients for vertical curve: Y progresses faster than X initially
          // This ensures lines shoot out vertically first before fanning out horizontally
          eaArrow.points = [
            [0, 0],
            [dx * 0.25, dy / 3],
            [dx * 0.75, (dy * 2) / 3],
            [dx, dy],
          ];
        }
      }
    } else {
      // Standard horizontal logic
      // Configure Binding Points (using .0001/.9999 to avoid jumping effect)
      // In Radial mode, bind to the center (0.5) of the root node
      const startRatio = isRadial ? 0.50001 : isChildRight ? 0.9999 : 0.0001;
      const endRatio = isChildRight ? 0.0001 : 0.9999;
      const centerYRatio = 0.5001;
      eaArrow.startBinding = {
        ...eaArrow.startBinding,
        elementId: startId,
        mode: "orbit",
        fixedPoint: resolveFixedPoint(startId, sX, sY, [startRatio, centerYRatio]),
      };
      eaArrow.endBinding = {
        ...eaArrow.endBinding,
        elementId: endId,
        mode: "orbit",
        fixedPoint: resolveFixedPoint(endId, eX, eY, [endRatio, centerYRatio]),
      };
      eaArrow.x = sX;
      eaArrow.y = sY;
      const dx = eX - sX;
      const dy = eY - sY;
      if (runtimeContext.arrowType === "straight") {
        eaArrow.roundness = null;
        eaArrow.points = [
          [0, 0],
          [dx, dy],
        ];
      } else {
        eaArrow.roundness = {
          type: 2,
        };
        if (isRadial) {
          eaArrow.points = [
            [0, 0],
            [(dx * 2) / 3, dy * 0.75],
            [dx, dy],
          ];
        } else {
          // Standard horizontal curve: X progresses faster than Y initially
          eaArrow.points = [
            [0, 0],
            [dx / 3, dy * 0.25],
            [(dx * 2) / 3, dy * 0.75],
            [dx, dy],
          ];
        }
      }
    }
  };

  const updateL1Arrow = (node, context, layoutDirection = "horizontal") => {
    const { rootId, rootCenter, mode } = context;
    const arrow = runtimeContext.ea
      .getElements()
      .find(
        (a) =>
          a.type === "arrow" &&
          a.customData?.isBranch &&
          a.startBinding?.elementId === rootId &&
          a.endBinding?.elementId === node.id,
      );
    if (arrow) {
      const childNode = runtimeContext.ea.getElement(node.id);
      const rootNode = runtimeContext.ea.getElement(rootId);
      if (!childNode || !rootNode) return;
      const isRadial = mode === "Radial";
      if (layoutDirection === "vertical") {
        const all = runtimeContext.ea.getElements();
        const rootBox = runtimeContext.getNodeLayoutBox(rootNode, all);
        const childBox = runtimeContext.getNodeLayoutBox(childNode, all);
        const childCenterY = childBox.minY + childBox.height / 2;
        const isChildBelow = childCenterY > rootCenter.y;
        // Radial arrows start under the root centre unless blocking ink sits
        // in the way; directional arrows start on the root's own facing edge
        // unless a footprint edge is required.
        const direction = isChildBelow ? "down" : "up";
        const useFrame = runtimeContext.shouldAnchorToFrame(rootNode, direction, all);
        const sX = rootNode.x + rootNode.width / 2;
        const sY = isRadial
          ? useFrame
            ? isChildBelow
              ? rootBox.maxY
              : rootBox.minY
            : rootNode.y + rootNode.height / 2
          : useFrame
            ? isChildBelow
              ? rootBox.maxY
              : rootBox.minY
            : isChildBelow
              ? rootNode.y + rootNode.height
              : rootNode.y;
        // Incoming edges still land on the child's own text/shape edge.
        const eX = childNode.x + childNode.width / 2;
        const eY = isChildBelow ? childNode.y : childNode.y + childNode.height;
        configureArrow({
          arrowId: arrow.id,
          isChildBelow,
          startId: rootId,
          endId: node.id,
          coordinates: {
            sX,
            sY,
            eX,
            eY,
          },
          isRadial,
          layoutDirection,
        });
      } else {
        const all = runtimeContext.ea.getElements();
        const rootBox = runtimeContext.getNodeLayoutBox(rootNode, all);
        const childBox = runtimeContext.getNodeLayoutBox(childNode, all);
        const childCenterX = childBox.minX + childBox.width / 2;
        const isChildRight = childCenterX > rootCenter.x;
        // Radial arrows start under the root centre unless blocking ink sits
        // in the way; directional arrows start on the root's own facing edge
        // unless a footprint edge is required.
        const direction = isChildRight ? "right" : "left";
        const useFrame = runtimeContext.shouldAnchorToFrame(rootNode, direction, all);
        const sX = isRadial
          ? useFrame
            ? isChildRight
              ? rootBox.maxX
              : rootBox.minX
            : rootNode.x + rootNode.width / 2
          : useFrame
            ? isChildRight
              ? rootBox.maxX
              : rootBox.minX
            : isChildRight
              ? rootNode.x + rootNode.width
              : rootNode.x;
        const sY = rootNode.y + rootNode.height / 2;
        // Incoming edges still land on the child's own text/shape edge.
        const eX = isChildRight ? childNode.x : childNode.x + childNode.width;
        const eY = childNode.y + childNode.height / 2;
        configureArrow({
          arrowId: arrow.id,
          isChildRight,
          startId: rootId,
          endId: node.id,
          coordinates: {
            sX,
            sY,
            eX,
            eY,
          },
          isRadial,
          layoutDirection,
        });
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 6. Map Actions
  // ---------------------------------------------------------------------------
  /**
   * Reconnects an arrow from one element to another.
   * Updates the arrow's binding (start or end) and maintains the boundElements arrays
   * of both the old and new parent nodes to ensure consistency.
   *
   * @param {ExcalidrawElement} currentBindingElement - The node to disconnect from.
   * @param {ExcalidrawElement} newBindingElement - The node to connect to.
   * @param {ExcalidrawElement} arrow - The arrow element to rewire.
   * @param {string} side - "start" or "end". Defaults to "start".
   */
  const reconnectArrow = (currentBindingElement, newBindingElement, arrow, side = "start") => {
    // 1. Ensure all involved elements are in the EA workbench
    const elementsToCheck = [currentBindingElement, newBindingElement, arrow];
    const elementsToCopy = elementsToCheck.filter((el) => !runtimeContext.ea.getElement(el.id));
    if (elementsToCopy.length > 0) {
      runtimeContext.ea.copyViewElementsToEAforEditing(elementsToCopy);
    }
    // 2. Retrieve mutable references from EA
    const oldNode = runtimeContext.ea.getElement(currentBindingElement.id);
    const newNode = runtimeContext.ea.getElement(newBindingElement.id);
    const targetArrow = runtimeContext.ea.getElement(arrow.id);
    // 3. Update the Arrow's binding property
    const bindingKey = side === "start" ? "startBinding" : "endBinding";
    targetArrow[bindingKey] = {
      ...(targetArrow[bindingKey] || {}),
      elementId: newNode.id,
    };
    // 4. Remove arrow reference from the Old Node's boundElements
    if (oldNode.boundElements) {
      oldNode.boundElements = oldNode.boundElements.filter((be) => be.id !== targetArrow.id);
    }
    // 5. Add arrow reference to the New Node's boundElements
    if (!newNode.boundElements) newNode.boundElements = [];
    // Prevent duplicates
    if (!newNode.boundElements.some((be) => be.id === targetArrow.id)) {
      newNode.boundElements.push({
        type: "arrow",
        id: targetArrow.id,
      });
    }
  };
  return { addUpdateArrowLabel, configureArrow, updateL1Arrow, reconnectArrow };
}
