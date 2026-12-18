import { describe, expect, it, vi } from "vitest";
import { createLayoutMetrics } from "../layoutMetrics.js";
import { createGraph } from "../graph.js";
import { createGrouping } from "../grouping.js";
import { createDecorations } from "../decorations.js";
import { createArrows } from "../arrows.js";
import { createHorizontalLayout } from "../horizontalLayout.js";
import { createVerticalLayout } from "../verticalLayout.js";
import { createFirstLevelLayout } from "../firstLevelLayout.js";
import { createLayout } from "../layout.js";

const LAYOUT_SETTINGS = {
  GAP_X: 120,
  GAP_Y: 25,
  GAP_MULTIPLIER: 0.6,
  ROOT_RADIUS_FACTOR: 0.8,
  MIN_RADIUS: 350,
  RADIAL_ASPECT_RATIO: 0.7,
  RADIAL_POLE_GAP_BONUS: 2,
  RADIAL_START_ANGLE: 280,
  RADIAL_MAX_SWEEP: 340,
  DIRECTIONAL_ARC_SPAN_RADIANS: 1,
  GAP_MULTIPLIER_DIRECTIONAL: 1.5,
  RADIUS_PADDING_PER_NODE: 7,
  VERTICAL_SUBTREE_WIDTH_BLEND_SINGLE: 0.35,
  VERTICAL_SUBTREE_WIDTH_BLEND_DUAL: 0.6,
  VERTICAL_SUBTREE_SMOOTH_THRESHOLD_MULTIPLIER: 6,
  VERTICAL_SUBTREE_SMOOTH_MIN_SCALE: 240,
  HORIZONTAL_L1_SOFTCAP_THRESHOLD: 560,
  HORIZONTAL_L1_COMPRESSION_MIN_SCALE: 240,
  VERTICAL_COMPACT_PARENT_CHILD_GAP_RATIO: 0.55,
  DIRECTIONAL_CROSS_AXIS_RATIO: 0.2,
  INDICATOR_OFFSET: 10,
  INDICATOR_OPACITY: 40,
};

function boundingBox(elements: any[]): {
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

class FakeEA {
  view: any[];
  dict = new Map<string, any>();
  elementsDict: Record<string, any> = {};

  constructor(elements: any[]) {
    this.view = structuredClone(elements);
  }
  getViewElements(): any[] {
    return this.view;
  }
  getElements(): any[] {
    return [...this.dict.values()];
  }
  getElement(id: string): any {
    return this.dict.get(id) ?? this.view.find((el) => el.id === id);
  }
  copyViewElementsToEAforEditing(elements: any[]): void {
    this.dict = new Map(elements.map((el) => [el.id, structuredClone(el)]));
    this.elementsDict = Object.fromEntries(this.dict);
  }
  clear(): void {
    this.dict = new Map();
    this.elementsDict = {};
  }
  getElementsInTheSameGroupWithElement(element: any, elements: any[]): any[] {
    if (!element.groupIds?.length) return [element];
    return elements.filter(
      (el) =>
        el.id === element.id ||
        (el.groupIds ?? []).some((gid: string) => element.groupIds.includes(gid)),
    );
  }
  getBoundingBox(elements: any[]): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } {
    return boundingBox(elements);
  }
  getBoundTextElement(): { eaElement: null; sceneElement: null } {
    return { eaElement: null, sceneElement: null };
  }
  async addElementsToView(): Promise<void> {
    for (const el of this.dict.values()) {
      const index = this.view.findIndex((v) => v.id === el.id);
      if (index >= 0) this.view[index] = structuredClone(el);
      else this.view.push(structuredClone(el));
    }
  }
  addAppendUpdateCustomData(id: string, data: any): void {
    const el = this.dict.get(id) ?? this.view.find((v) => v.id === id);
    if (el) el.customData = { ...(el.customData ?? {}), ...data };
  }
  selectElementsInView(): void {}
}

function createHarness(elements: any[]): { runtimeContext: any; ea: FakeEA } {
  vi.stubGlobal("ExcalidrawLib", { getCommonBoundingBox: boundingBox });
  const ea = new FakeEA(elements);
  const runtimeContext: any = {
    ea,
    LAYOUT_METADATA: {},
    layoutSettings: { ...LAYOUT_SETTINGS },
    currentModalGrowthMode: "Right-Left",
    arrowType: "curved",
    centerText: true,
    fillSweep: false,
    groupBranches: false,
    rootId: "root",
    isViewSet: () => true,
    getMindmapNodeFromSelection: () =>
      ea.getViewElements().find((el: any) => el.id === runtimeContext.rootId),
    selectNodeInView: () => {},
    addElementsToView: (...args: any[]) => ea.addElementsToView(...args),
    getBoundaryHost: () => null,
    updateNodeBoundary: () => {},
    getAngleFromCenter: (center: any, point: any) =>
      Math.atan2(point.y - center.y, point.x - center.x),
    addAppendUpdateCustomData: (id: string, data: any) =>
      ea.addAppendUpdateCustomData(id, data),
    withRootLayoutContext: (_root: any, fn: any) => fn(),
  };
  const metrics = createLayoutMetrics(runtimeContext);
  const graph = createGraph(runtimeContext);
  const grouping = createGrouping(runtimeContext);
  const decorations = createDecorations(runtimeContext);
  const arrows = createArrows(runtimeContext);
  const horizontal = createHorizontalLayout(runtimeContext);
  const vertical = createVerticalLayout(runtimeContext);
  const firstLevel = createFirstLevelLayout(runtimeContext);
  const layout = createLayout(runtimeContext);
  Object.assign(runtimeContext, metrics, graph, grouping, decorations, arrows, horizontal, vertical, firstLevel, layout);
  return { runtimeContext, ea };
}

function textNode(
  id: string,
  x: number,
  y: number,
  order: number,
  groupIds: string[] = [],
  customData: Record<string, unknown> = {},
): any {
  return {
    id,
    type: "text",
    x,
    y,
    width: 40,
    height: 30,
    text: id,
    groupIds,
    boundElements: [],
    customData: { mindmapOrder: order, ...customData },
  };
}

function ink(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  groupIds: string[],
): any {
  return { id, type: "freedraw", x, y, width, height, groupIds, boundElements: [], customData: {} };
}

function branchArrow(id: string, from: string, to: string): any {
  return {
    id,
    type: "arrow",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    groupIds: [],
    boundElements: [],
    customData: { isBranch: true },
    startBinding: { elementId: from },
    endBinding: { elementId: to },
  };
}

function groupedMap(mode: string): any[] {
  return [
    {
      id: "root",
      type: "rectangle",
      x: -50,
      y: 0,
      width: 100,
      height: 60,
      groupIds: ["gRoot"],
      boundElements: [],
      customData: {
        growthMode: mode,
        autoLayoutDisabled: false,
        layoutSettings: { ...LAYOUT_SETTINGS },
      },
    },
    ink("inkRoot", -90, -30, 190, 130, ["gRoot"]),
    textNode("a", 200, 0, 0, ["gA", "gANested"]),
    ink("inkA1", 230, -20, 70, 90, ["gA", "gANested"]),
    ink("inkA2", 300, 60, 50, 40, ["gA"]),
    textNode("b", 200, 200, 1, ["gB"]),
    ink("inkB", 120, 210, 40, 80, ["gB"]),
    textNode("c", 200, 350, 2),
    branchArrow("ab1", "root", "a"),
    branchArrow("ab2", "root", "b"),
    branchArrow("ab3", "root", "c"),
  ];
}

const GROWTH_MODES = [
  "Radial",
  "Right-facing",
  "Left-facing",
  "Right-Left",
  "Up-facing",
  "Down-facing",
  "Up-Down",
];

describe("grouped node footprint layout", () => {
  it.each(GROWTH_MODES)(
    "reserves group footprints and translates attachments rigidly in %s mode",
    async (mode) => {
      const { runtimeContext, ea } = createHarness(groupedMap(mode));
      const before = new Map(
        ea.view.map((el: any) => [el.id, { x: el.x, y: el.y, width: el.width, height: el.height }]),
      );

      await runtimeContext.triggerGlobalLayout("root");

      const elements = ea.getViewElements();
      const byId = new Map(elements.map((el: any) => [el.id, el]));
      const groups: Array<[string, string[]]> = [
        ["root", ["gRoot"]],
        ["a", ["gA", "gANested"]],
        ["b", ["gB"]],
      ];
      for (const [nodeId, groupIds] of groups) {
        const beforeNode = before.get(nodeId)!;
        const afterNode = byId.get(nodeId)!;
        const dx = afterNode.x - beforeNode.x;
        const dy = afterNode.y - beforeNode.y;
        for (const el of elements) {
          if (el.id === nodeId || !el.groupIds?.some((gid: string) => groupIds.includes(gid))) {
            continue;
          }
          const old = before.get(el.id)!;
          expect(Math.abs(el.x - old.x - dx)).toBeLessThan(0.02);
          expect(Math.abs(el.y - old.y - dy)).toBeLessThan(0.02);
        }
      }

      // Every node footprint (node + non-mindmap attachments) must be disjoint.
      const boxes: Array<{ id: string; minX: number; minY: number; maxX: number; maxY: number }> = [];
      for (const node of elements) {
        if (typeof node.customData?.mindmapOrder === "undefined" && !node.customData?.growthMode) {
          continue;
        }
        const members = elements.filter(
          (el: any) =>
            el.id === node.id ||
            (!el.customData?.isBranch &&
              typeof el.customData?.mindmapOrder === "undefined" &&
              !el.customData?.growthMode &&
              el.groupIds?.some((gid: string) => node.groupIds?.includes(gid))),
        );
        boxes.push({ id: node.id, ...boundingBox(members) });
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
          const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
          expect(overlapX > 1 && overlapY > 1, `${mode}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
      }

      // Outgoing arrows leave from the parent footprint frame, while incoming
      // arrows still land on the child's real text/shape edge.
      const boxById = new Map(boxes.map((box) => [box.id, box]));
      for (const arrow of elements.filter((el: any) => el.type === "arrow")) {
        const start = byId.get(arrow.startBinding.elementId);
        const end = byId.get(arrow.endBinding.elementId);
        const startPoint = {
          x: start.x + start.width * arrow.startBinding.fixedPoint[0],
          y: start.y + start.height * arrow.startBinding.fixedPoint[1],
        };
        const endPoint = {
          x: end.x + end.width * arrow.endBinding.fixedPoint[0],
          y: end.y + end.height * arrow.endBinding.fixedPoint[1],
        };
        const startBox = boxById.get(start.id)!;
        expect(
          Math.abs(startPoint.x - startBox.minX) < 0.02 ||
            Math.abs(startPoint.x - startBox.maxX) < 0.02 ||
            Math.abs(startPoint.y - startBox.minY) < 0.02 ||
            Math.abs(startPoint.y - startBox.maxY) < 0.02,
          `${mode}: arrow start is not on the parent footprint frame`,
        ).toBe(true);
        expect(
          Math.abs(endPoint.x - end.x) < 0.02 ||
            Math.abs(endPoint.x - (end.x + end.width)) < 0.02 ||
            Math.abs(endPoint.y - end.y) < 0.02 ||
            Math.abs(endPoint.y - (end.y + end.height)) < 0.02,
          `${mode}: arrow end is not on the child's real element edge`,
        ).toBe(true);
        if (["Up-facing", "Down-facing", "Up-Down"].includes(mode)) {
          expect(Math.abs(startPoint.x - (start.x + start.width / 2))).toBeLessThan(0.02);
        } else {
          expect(Math.abs(startPoint.y - (start.y + start.height / 2))).toBeLessThan(0.02);
        }
      }
    },
  );

  it("does not inflate footprints when an outer group spans the whole branch", async () => {
    const elements = groupedMap("Right-Left");
    for (const el of elements) {
      el.groupIds = [...(el.groupIds ?? []), "gBranch"];
    }
    const { runtimeContext, ea } = createHarness(elements);
    const spans: number[] = [];
    for (let pass = 0; pass < 3; pass++) {
      await runtimeContext.triggerGlobalLayout("root");
      const box = boundingBox(ea.getViewElements());
      spans.push(box.height);
    }
    expect(spans[0]).toBeLessThan(1500);
    expect(Math.abs(spans[2] - spans[0])).toBeLessThan(1);
  });
});
