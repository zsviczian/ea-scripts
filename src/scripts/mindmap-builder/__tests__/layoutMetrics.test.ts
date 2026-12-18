import { expect, it, vi } from "vitest";
import { createLayoutMetrics, type MindmapLayoutMetricsContext } from "../layoutMetrics.js";

/** Structural fixture for dimension and ordering tests. */
function node(
  id: string,
  height: number,
  customData: Record<string, unknown> = {},
): ExcalidrawElement {
  return {
    id,
    type: "rectangle",
    x: 0,
    y: 0,
    width: 60,
    height,
    fontSize: 20,
    customData,
  } as unknown as ExcalidrawElement;
}

it("uses current gap settings and excludes pinned descendants from subtree height", () => {
  const root = node("root", 20);
  const a = node("a", 30);
  const b = node("b", 20);
  const pinned = node("pinned", 1000, { isPinned: true });
  const elements = [root, a, b, pinned];
  let settings = { GAP_MULTIPLIER: 0.6, GAP_Y: 25 };
  const context = {
    ea: { getElementsInTheSameGroupWithElement: vi.fn(), getBoundingBox: vi.fn() },
    getBranchElementIds: () => [],
    getChildrenNodes: (id: string) => (id === "root" ? [a, b, pinned] : []),
    get layoutSettings() {
      return settings;
    },
    LAYOUT_METADATA: {},
  } satisfies MindmapLayoutMetricsContext;
  const metrics = createLayoutMetrics(context);
  expect(metrics.getSubtreeHeight("root", elements)).toBe(62);
  settings = { GAP_MULTIPLIER: 1, GAP_Y: 25 };
  expect(metrics.getSubtreeHeight("root", elements)).toBe(70);
});

it("uses a folded node's own dimensions without visiting hidden descendants", () => {
  const root = node("root", 20, { isFolded: true });
  const context = {
    ea: { getElementsInTheSameGroupWithElement: vi.fn(), getBoundingBox: vi.fn() },
    getBranchElementIds: vi.fn(() => []),
    getChildrenNodes: vi.fn(() => []),
    layoutSettings: {},
    LAYOUT_METADATA: {},
  } satisfies MindmapLayoutMetricsContext;
  const metrics = createLayoutMetrics(context);
  const cache = new Map<string, number>();
  expect(metrics.getSubtreeHeight("root", [root], undefined, cache)).toBe(20);
  expect(metrics.getSubtreeWidth("root", [root])).toBe(60);
  expect(cache.get("root")).toBe(20);
  expect(context.getChildrenNodes).not.toHaveBeenCalled();
});

it("orders siblings by persisted order, visual position, and then ID", () => {
  const children = [node("z", 20), node("a", 20), node("later", 20, { mindmapOrder: 1 })];
  const context = {
    ea: { getElementsInTheSameGroupWithElement: vi.fn(), getBoundingBox: vi.fn() },
    getBranchElementIds: () => [],
    getChildrenNodes: () => [],
    layoutSettings: {},
    LAYOUT_METADATA: {},
  } satisfies MindmapLayoutMetricsContext;
  createLayoutMetrics(context).sortChildrenStable(children);
  expect(children.map((child) => child.id)).toEqual(["a", "z", "later"]);
});

function placedNode(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  customData: Record<string, unknown> = {},
  groupIds: string[] = [],
): ExcalidrawElement {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width,
    height,
    fontSize: 20,
    groupIds,
    customData,
  } as unknown as ExcalidrawElement;
}

function decoration(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  groupIds: string[],
): ExcalidrawElement {
  return {
    id,
    type: "freedraw",
    x,
    y,
    width,
    height,
    groupIds,
    customData: {},
  } as unknown as ExcalidrawElement;
}

function groupBoundingBox(elements: ExcalidrawElement[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  const minX = Math.min(...elements.map((el) => el.x));
  const minY = Math.min(...elements.map((el) => el.y));
  const maxX = Math.max(...elements.map((el) => el.x + el.width));
  const maxY = Math.max(...elements.map((el) => el.y + el.height));
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function groupContext(
  layoutSettings: Record<string, number> = { GAP_Y: 25, GAP_X: 40, GAP_MULTIPLIER: 0.6 },
): {
  context: MindmapLayoutMetricsContext;
  metrics: ReturnType<typeof createLayoutMetrics>;
} {
  vi.stubGlobal("ExcalidrawLib", { getCommonBoundingBox: groupBoundingBox });
  const context = {
    ea: {
      getElementsInTheSameGroupWithElement: (element: ExcalidrawElement, elements: ExcalidrawElement[]) =>
        elements.filter(
          (el) =>
            el.id === element.id ||
            (el.groupIds ?? []).some((gid) => (element.groupIds ?? []).includes(gid)),
        ),
      getBoundingBox: groupBoundingBox,
    },
    getBranchElementIds: () => [],
    getChildrenNodes: () => [],
    layoutSettings,
    LAYOUT_METADATA: {
      VERTICAL_SUBTREE_WIDTH_BLEND_SINGLE: { def: 0.3 },
      VERTICAL_SUBTREE_WIDTH_BLEND_DUAL: { def: 0.6 },
      VERTICAL_SUBTREE_SMOOTH_THRESHOLD_MULTIPLIER: { def: 2 },
      VERTICAL_SUBTREE_SMOOTH_MIN_SCALE: { def: 24 },
    },
  } satisfies MindmapLayoutMetricsContext;
  return { context, metrics: createLayoutMetrics(context) };
}

it("sizes a grouped node from the bounding box of its non-structural attachments", () => {
  const node = placedNode("node", 100, 100, 30, 30, {
    mindmapOrder: 0,
    foldIndicatorId: "dots",
  }, ["g1"]);
  const handwriting = decoration("ink", 40, 80, 180, 120, ["g1"]);
  const arrow = {
    id: "branch",
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    groupIds: ["g1"],
    customData: { isBranch: true },
  } as unknown as ExcalidrawElement;
  const foldIndicator = {
    id: "dots",
    type: "text",
    x: 220,
    y: 250,
    width: 40,
    height: 40,
    groupIds: ["g1"],
    customData: {},
  } as unknown as ExcalidrawElement;
  const elements = [node, handwriting, arrow, foldIndicator];
  const { metrics, context } = groupContext();
  const box = metrics.getNodeBox(node, elements);
  expect(box.minX).toBe(40);
  expect(box.minY).toBe(80);
  expect(box.width).toBe(180);
  expect(box.height).toBe(120);
  expect(box.elements.map((el) => el.id)).toEqual(["node", "ink"]);
  expect(context.ea.getElementsInTheSameGroupWithElement).toBeDefined();
  expect(metrics.getSubtreeWidth("node", elements)).toBe(180);
  expect(metrics.getSubtreeHeight("node", elements)).toBe(120);
});

it("keeps the fold indicator out of a grouped node's footprint", () => {
  const node = placedNode("node", 100, 100, 30, 30, {
    mindmapOrder: 0,
    foldIndicatorId: "dots",
  }, ["g1"]);
  const handwriting = decoration("ink", 120, 140, 80, 80, ["g1"]);
  const dots = decoration("dots", 250, 260, 60, 20, ["g1"]);
  const elements = [node, handwriting, dots];
  const { metrics } = groupContext();
  const box = metrics.getNodeBox(node, elements);
  expect(box.elements.map((el) => el.id)).toEqual(["node", "ink"]);
  expect(box.width).toBe(100);
  expect(box.height).toBe(120);
});

it("keeps a snapshotted footprint rigid while nodes move before decorations follow", () => {
  const node = placedNode("node", 100, 100, 30, 30, { mindmapOrder: 0 }, ["g1"]);
  const handwriting = decoration("ink", 40, 80, 180, 120, ["g1"]);
  const sibling = placedNode("sibling", 500, 500, 50, 50, { mindmapOrder: 1 });
  const elements = [node, handwriting, sibling];
  const { metrics } = groupContext();
  metrics.captureNodeFootprints(elements);
  node.x = 300;
  node.y = 250;
  const box = metrics.getNodeLayoutBox(node, elements);
  expect(box.minX).toBe(240);
  expect(box.minY).toBe(230);
  expect(box.width).toBe(180);
  expect(box.height).toBe(120);
  metrics.releaseNodeFootprints();
  expect(node.x).toBe(300);
});

it("ignores attachments shared through a group that spans multiple mindmap nodes", () => {
  const nodeA = placedNode("a", 0, 0, 40, 30, { mindmapOrder: 0 }, ["gBranch"]);
  const nodeB = placedNode("b", 200, 0, 40, 30, { mindmapOrder: 1 }, ["gBranch"]);
  const sharedInk = decoration("shared", 300, 0, 80, 120, ["gBranch"]);
  const ownInk = decoration("own", -10, -20, 30, 60, ["gBranch", "gA"]);
  nodeA.groupIds = ["gBranch", "gA"];
  const linkA = {
    id: "linkA",
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    groupIds: ["gBranch"],
    customData: { isBranch: true },
    startBinding: { elementId: "root" },
    endBinding: { elementId: "a" },
  } as unknown as ExcalidrawElement;
  const linkB = {
    id: "linkB",
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    groupIds: ["gBranch"],
    customData: { isBranch: true },
    startBinding: { elementId: "root" },
    endBinding: { elementId: "b" },
  } as unknown as ExcalidrawElement;
  const elements = [nodeA, nodeB, sharedInk, ownInk, linkA, linkB];
  const { metrics } = groupContext();
  const boxA = metrics.getNodeBox(nodeA, elements);
  expect(boxA.elements.map((el) => el.id)).toEqual(["a", "own"]);
  expect(boxA.minX).toBe(-10);
  expect(boxA.width).toBe(50);
  const boxB = metrics.getNodeBox(nodeB, elements);
  expect(boxB.elements.map((el) => el.id)).toEqual(["b"]);
  expect(boxB.width).toBe(40);
});

it("only anchors outgoing lines to the footprint when attached ink blocks the centreline", () => {
  // A supplementary note placed below/right does not block left/right exits.
  const node = placedNode("node", 100, 100, 60, 20, { mindmapOrder: 0 }, ["g1"]);
  const below = decoration("below", 80, 125, 180, 60, ["g1"]);
  const { metrics } = groupContext();
  expect(metrics.shouldAnchorToFrame(node, "left", [node, below])).toBe(false);
  expect(metrics.shouldAnchorToFrame(node, "right", [node, below])).toBe(false);
  expect(metrics.shouldAnchorToFrame(node, "up", [node, below])).toBe(false);
  expect(metrics.shouldAnchorToFrame(node, "down", [node, below])).toBe(true);

  // Ink extending to the right across the node's vertical centre blocks right exits.
  const rightNote = decoration("right", 140, 95, 80, 30, ["g1"]);
  expect(metrics.shouldAnchorToFrame(node, "right", [node, rightNote])).toBe(true);
  expect(metrics.shouldAnchorToFrame(node, "left", [node, rightNote])).toBe(false);
});
