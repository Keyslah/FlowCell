/**
 * Converts a live hit element into the exact shapes native hover tests in
 * Rust: rects with CSS corner radii, or polygon outlines (with holes and their
 * fill rule) for SVG geometry and CSS clip-paths. Coordinates are CSS pixels
 * of the window's viewport, the same space getBoundingClientRect reports.
 */

export type NativeHoverPoint = [number, number];

export type NativeHoverGeometry =
  | { kind: "rect"; x: number; y: number; width: number; height: number; radii?: number[] }
  | { kind: "polygon"; contours: NativeHoverPoint[][]; evenOdd: boolean };

interface Matrix2d {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** An element's untransformed CSS box and how it maps onto the viewport. */
export interface NativeHoverBox {
  left: number;
  top: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
}

const CURVE_SEGMENTS = 12;
const ELLIPSE_SEGMENTS = 48;
const CORNER_SEGMENTS = 8;
const MAX_PATH_POINTS = 8_000;
const MAX_SVG_TARGETS = 64;
const SVG_GEOMETRY_SELECTOR = "path,rect,circle,ellipse,polygon,polyline";

/** One computed CSS length: px (or unitless) or a percentage of `reference`. */
export function resolveCssLength(value: string, reference: number): number {
  const trimmed = value.trim();
  const number = Number.parseFloat(trimmed);
  if (!Number.isFinite(number)) return 0;
  return trimmed.endsWith("%") ? (number / 100) * reference : number;
}

/** A computed `border-*-radius` ("8px", "50%", "12px 6px") as [x, y] px. */
export function resolveCornerRadius(value: string, width: number, height: number): [number, number] {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [0, 0];
  const horizontal = resolveCssLength(parts[0], width);
  const vertical = resolveCssLength(parts[1] ?? parts[0], height);
  return [Math.max(0, horizontal), Math.max(0, vertical)];
}

export function ellipsePolygon(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  segments = ELLIPSE_SEGMENTS
): NativeHoverPoint[] {
  if (!(rx > 0 && ry > 0)) return [];
  const points: NativeHoverPoint[] = [];
  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    points.push([cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry]);
  }
  return points;
}

/** Clockwise outline of a rect whose corners are quarter ellipses. */
export function roundedRectPolygon(
  x: number,
  y: number,
  width: number,
  height: number,
  radii: readonly number[]
): NativeHoverPoint[] {
  if (!(width > 0 && height > 0)) return [];
  const r = radii.slice(0, 8).map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
  while (r.length < 8) r.push(0);
  let factor = 1;
  for (const [side, sum] of [
    [width, r[0] + r[2]],
    [width, r[6] + r[4]],
    [height, r[1] + r[7]],
    [height, r[3] + r[5]]
  ]) {
    if (sum > side) factor = Math.min(factor, side / sum);
  }
  const s = r.map((value) => value * factor);
  // Center, radii, start angle and the square corner, clockwise from top-right.
  const corners: Array<[number, number, number, number, number, number, number]> = [
    [x + width - s[2], y + s[3], s[2], s[3], -Math.PI / 2, x + width, y],
    [x + width - s[4], y + height - s[5], s[4], s[5], 0, x + width, y + height],
    [x + s[6], y + height - s[7], s[6], s[7], Math.PI / 2, x, y + height],
    [x + s[0], y + s[1], s[0], s[1], Math.PI, x, y]
  ];
  const points: NativeHoverPoint[] = [];
  for (const [cx, cy, rx, ry, start, cornerX, cornerY] of corners) {
    if (rx <= 0 || ry <= 0) {
      points.push([cornerX, cornerY]);
      continue;
    }
    for (let index = 0; index <= CORNER_SEGMENTS; index += 1) {
      const angle = start + (index / CORNER_SEGMENTS) * (Math.PI / 2);
      points.push([cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry]);
    }
  }
  return points;
}

function arcAngle(ux: number, uy: number, vx: number, vy: number): number {
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
}

/** SVG elliptical arc (endpoint form) as line points after the start point. */
function arcPoints(
  x1: number,
  y1: number,
  radiusX: number,
  radiusY: number,
  rotationDegrees: number,
  largeArc: boolean,
  sweep: boolean,
  x2: number,
  y2: number
): NativeHoverPoint[] {
  if (x1 === x2 && y1 === y2) return [];
  let rx = Math.abs(radiusX);
  let ry = Math.abs(radiusY);
  if (rx === 0 || ry === 0) return [[x2, y2]];
  const phi = (rotationDegrees * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coefficient = (largeArc !== sweep ? 1 : -1) *
    Math.sqrt(Math.max(0, denominator === 0 ? 0 : numerator / denominator));
  const cxp = (coefficient * rx * y1p) / ry;
  const cyp = (-coefficient * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const theta = arcAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = arcAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= Math.PI * 2;
  if (sweep && delta < 0) delta += Math.PI * 2;
  const segments = Math.max(2, Math.ceil(Math.abs(delta) / (Math.PI / 18)));
  const points: NativeHoverPoint[] = [];
  for (let index = 1; index <= segments; index += 1) {
    const angle = theta + (delta * index) / segments;
    const ex = rx * Math.cos(angle);
    const ey = ry * Math.sin(angle);
    points.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  points[points.length - 1] = [x2, y2];
  return points;
}

/**
 * Flattens SVG path data into one outline per subpath. Malformed data stops
 * at the first error, like the browser's own rendering of the path.
 */
export function flattenSvgPath(data: string): NativeHoverPoint[][] {
  const contours: NativeHoverPoint[][] = [];
  let index = 0;
  let total = 0;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let controlX = 0;
  let controlY = 0;
  let previous = "";
  let current: NativeHoverPoint[] | null = null;

  const skip = () => {
    while (index < data.length && /[\s,]/.test(data[index])) index += 1;
  };
  const readNumber = (): number | null => {
    skip();
    const match = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(data.slice(index, index + 64));
    if (!match) return null;
    index += match[0].length;
    return Number(match[0]);
  };
  const readFlag = (): boolean | null => {
    skip();
    const flag = data[index];
    if (flag !== "0" && flag !== "1") return null;
    index += 1;
    return flag === "1";
  };
  const readNumbers = (count: number): number[] | null => {
    const values: number[] = [];
    for (let read = 0; read < count; read += 1) {
      const value = readNumber();
      if (value === null) return null;
      values.push(value);
    }
    return values;
  };
  const lineTo = (nextX: number, nextY: number) => {
    if (!current) {
      current = [[x, y]];
      contours.push(current);
    }
    current.push([nextX, nextY]);
    total += 1;
    x = nextX;
    y = nextY;
  };
  const cubicTo = (x1: number, y1: number, x2: number, y2: number, endX: number, endY: number) => {
    const fromX = x;
    const fromY = y;
    for (let step = 1; step <= CURVE_SEGMENTS; step += 1) {
      const t = step / CURVE_SEGMENTS;
      const u = 1 - t;
      lineTo(
        u * u * u * fromX + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * endX,
        u * u * u * fromY + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * endY
      );
    }
    controlX = x2;
    controlY = y2;
  };
  const quadraticTo = (x1: number, y1: number, endX: number, endY: number) => {
    const fromX = x;
    const fromY = y;
    for (let step = 1; step <= CURVE_SEGMENTS; step += 1) {
      const t = step / CURVE_SEGMENTS;
      const u = 1 - t;
      lineTo(u * u * fromX + 2 * u * t * x1 + t * t * endX, u * u * fromY + 2 * u * t * y1 + t * t * endY);
    }
    controlX = x1;
    controlY = y1;
  };

  while (total < MAX_PATH_POINTS) {
    skip();
    if (index >= data.length) break;
    let command = data[index];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(command)) {
      index += 1;
    } else if (previous && !/[Zz]/.test(previous)) {
      command = previous === "M" ? "L" : previous === "m" ? "l" : previous;
    } else {
      break;
    }
    const relative = command === command.toLowerCase();
    const baseX = relative ? x : 0;
    const baseY = relative ? y : 0;
    const upper = command.toUpperCase();
    let values: number[] | null;
    switch (upper) {
      case "M":
        values = readNumbers(2);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        x = baseX + values[0];
        y = baseY + values[1];
        startX = x;
        startY = y;
        current = [[x, y]];
        contours.push(current);
        break;
      case "L":
        values = readNumbers(2);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        lineTo(baseX + values[0], baseY + values[1]);
        break;
      case "H":
        values = readNumbers(1);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        lineTo(baseX + values[0], y);
        break;
      case "V":
        values = readNumbers(1);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        lineTo(x, baseY + values[0]);
        break;
      case "C":
        values = readNumbers(6);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        cubicTo(
          baseX + values[0], baseY + values[1],
          baseX + values[2], baseY + values[3],
          baseX + values[4], baseY + values[5]
        );
        break;
      case "S": {
        values = readNumbers(4);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        const smooth = /[CcSs]/.test(previous);
        cubicTo(
          smooth ? 2 * x - controlX : x, smooth ? 2 * y - controlY : y,
          baseX + values[0], baseY + values[1],
          baseX + values[2], baseY + values[3]
        );
        break;
      }
      case "Q":
        values = readNumbers(4);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        quadraticTo(baseX + values[0], baseY + values[1], baseX + values[2], baseY + values[3]);
        break;
      case "T": {
        values = readNumbers(2);
        if (!values) return contours.filter((contour) => contour.length >= 3);
        const smooth = /[QqTt]/.test(previous);
        quadraticTo(smooth ? 2 * x - controlX : x, smooth ? 2 * y - controlY : y, baseX + values[0], baseY + values[1]);
        break;
      }
      case "A": {
        const radii = readNumbers(3);
        const largeArc = radii ? readFlag() : null;
        const sweep = largeArc === null ? null : readFlag();
        const end = sweep === null ? null : readNumbers(2);
        if (!radii || largeArc === null || sweep === null || !end) {
          return contours.filter((contour) => contour.length >= 3);
        }
        for (const [pointX, pointY] of arcPoints(
          x, y, radii[0], radii[1], radii[2], largeArc, sweep, baseX + end[0], baseY + end[1]
        )) {
          lineTo(pointX, pointY);
        }
        break;
      }
      case "Z":
        x = startX;
        y = startY;
        current = null;
        break;
      default:
        return contours.filter((contour) => contour.length >= 3);
    }
    previous = command;
  }
  return contours.filter((contour) => contour.length >= 3);
}

function splitTopLevelCommas(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote) quote = "";
    } else if (character === "\"" || character === "'") {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    } else if (character === "," && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function boxOffsets(values: number[]): [number, number, number, number] {
  const [top = 0, right = top, bottom = top, left = right] = values;
  return [top, right, bottom, left];
}

function resolvePosition(tokens: string[], box: NativeHoverBox): [number, number] {
  let x = box.width / 2;
  let y = box.height / 2;
  const horizontal = new Map([["left", 0], ["center", box.width / 2], ["right", box.width]]);
  const vertical = new Map([["top", 0], ["center", box.height / 2], ["bottom", box.height]]);
  const [first, second] = tokens;
  if (first !== undefined) {
    if (vertical.has(first) && !horizontal.has(first)) {
      y = vertical.get(first)!;
      if (second !== undefined) x = horizontal.get(second) ?? resolveCssLength(second, box.width);
      return [x, y];
    }
    x = horizontal.get(first) ?? resolveCssLength(first, box.width);
  }
  if (second !== undefined) y = vertical.get(second) ?? resolveCssLength(second, box.height);
  return [x, y];
}

function resolveShapeRadius(token: string | undefined, reference: number, closest: number, farthest: number): number {
  if (token === undefined || token === "closest-side") return closest;
  if (token === "farthest-side") return farthest;
  return resolveCssLength(token, reference);
}

function toViewport(points: NativeHoverPoint[], box: NativeHoverBox): NativeHoverPoint[] {
  return points.map(([x, y]) => [box.left + x * box.scaleX, box.top + y * box.scaleY]);
}

/**
 * The hit area of a computed CSS `clip-path` on an element, or null for
 * values that cannot be expressed exactly (references, unknown functions).
 */
export function clipPathGeometry(value: string, box: NativeHoverBox): NativeHoverGeometry | null {
  const match = /^\s*([a-z-]+)\(([\s\S]*)\)/i.exec(value);
  if (!match) return null;
  const kind = match[1].toLowerCase();
  const body = match[2].trim();
  if (kind === "inset") {
    const [offsetsPart, roundPart] = body.split(/\s+round\s+/);
    const [top, right, bottom, left] = boxOffsets(
      offsetsPart.trim().split(/\s+/).filter(Boolean).map((token, position) =>
        resolveCssLength(token, position % 2 === 0 ? box.height : box.width))
    );
    const width = box.width - left - right;
    const height = box.height - top - bottom;
    if (!(width > 0 && height > 0)) return null;
    const radii: number[] = [];
    if (roundPart) {
      const [horizontalPart, verticalPart] = roundPart.split("/");
      const horizontal = boxOffsets(horizontalPart.trim().split(/\s+/).map((token) => resolveCssLength(token, box.width)));
      const vertical = verticalPart
        ? boxOffsets(verticalPart.trim().split(/\s+/).map((token) => resolveCssLength(token, box.height)))
        : boxOffsets(horizontalPart.trim().split(/\s+/).map((token) =>
          token.endsWith("%") ? resolveCssLength(token, box.height) : resolveCssLength(token, box.width)));
      // Shorthand order is top-left, top-right, bottom-right, bottom-left.
      for (let corner = 0; corner < 4; corner += 1) {
        radii.push(horizontal[corner] * box.scaleX, vertical[corner] * box.scaleY);
      }
    }
    return {
      kind: "rect",
      x: box.left + left * box.scaleX,
      y: box.top + top * box.scaleY,
      width: width * box.scaleX,
      height: height * box.scaleY,
      ...(radii.some((radius) => radius > 0) ? { radii } : {})
    };
  }
  if (kind === "circle" || kind === "ellipse") {
    const [radiusPart, positionPart = ""] = body.split(/\s*\bat\b\s*/);
    const [cx, cy] = resolvePosition(positionPart.trim().split(/\s+/).filter(Boolean), box);
    const radiusTokens = radiusPart.trim().split(/\s+/).filter(Boolean);
    const closestX = Math.min(cx, box.width - cx);
    const closestY = Math.min(cy, box.height - cy);
    const farthestX = Math.max(cx, box.width - cx);
    const farthestY = Math.max(cy, box.height - cy);
    let rx: number;
    let ry: number;
    if (kind === "circle") {
      const diagonal = Math.sqrt((box.width * box.width + box.height * box.height) / 2);
      rx = ry = resolveShapeRadius(radiusTokens[0], diagonal, Math.min(closestX, closestY), Math.max(farthestX, farthestY));
    } else {
      rx = resolveShapeRadius(radiusTokens[0], box.width, closestX, farthestX);
      ry = resolveShapeRadius(radiusTokens[1], box.height, closestY, farthestY);
    }
    const outline = ellipsePolygon(cx, cy, rx, ry);
    return outline.length ? { kind: "polygon", contours: [toViewport(outline, box)], evenOdd: false } : null;
  }
  if (kind === "polygon") {
    const parts = splitTopLevelCommas(body);
    let evenOdd = false;
    if (/^(evenodd|nonzero)$/i.test(parts[0] ?? "")) evenOdd = parts.shift()!.toLowerCase() === "evenodd";
    const points = parts.flatMap((part): NativeHoverPoint[] => {
      const [px, py] = part.split(/\s+/);
      return px !== undefined && py !== undefined
        ? [[resolveCssLength(px, box.width), resolveCssLength(py, box.height)]]
        : [];
    });
    return points.length >= 3 ? { kind: "polygon", contours: [toViewport(points, box)], evenOdd } : null;
  }
  if (kind === "path") {
    const parts = splitTopLevelCommas(body);
    let evenOdd = false;
    if (/^(evenodd|nonzero)$/i.test(parts[0] ?? "")) evenOdd = parts.shift()!.toLowerCase() === "evenodd";
    const quoted = /^["']([\s\S]*)["']$/.exec(parts[0] ?? "");
    const contours = quoted ? flattenSvgPath(quoted[1]) : [];
    return contours.length ? { kind: "polygon", contours: contours.map((contour) => toViewport(contour, box)), evenOdd } : null;
  }
  return null;
}

function rectGeometry(rect: DOMRect): NativeHoverGeometry[] {
  return rect.width > 0 && rect.height > 0
    ? [{ kind: "rect", x: rect.left, y: rect.top, width: rect.width, height: rect.height }]
    : [];
}

function measureBoxGeometry(element: Element): NativeHoverGeometry[] {
  const rect = element.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return [];
  const style = window.getComputedStyle(element);
  const localWidth = element instanceof HTMLElement && element.offsetWidth > 0 ? element.offsetWidth : rect.width;
  const localHeight = element instanceof HTMLElement && element.offsetHeight > 0 ? element.offsetHeight : rect.height;
  const box: NativeHoverBox = {
    left: rect.left,
    top: rect.top,
    width: localWidth,
    height: localHeight,
    scaleX: rect.width / localWidth,
    scaleY: rect.height / localHeight
  };
  if (style.clipPath && style.clipPath !== "none") {
    const clipped = clipPathGeometry(style.clipPath, box);
    if (clipped) return [clipped];
  }
  const radii = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius
  ].flatMap((value) => {
    const [horizontal, vertical] = resolveCornerRadius(value ?? "", localWidth, localHeight);
    return [horizontal * box.scaleX, vertical * box.scaleY];
  });
  return [{
    kind: "rect",
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    ...(radii.some((radius) => radius > 0) ? { radii } : {})
  }];
}

function svgLength(length: SVGAnimatedLength | undefined): number {
  const value = length?.animVal?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function svgUserSpaceContours(element: SVGGeometryElement, style: CSSStyleDeclaration): NativeHoverPoint[][] {
  const tag = element.tagName.toLowerCase();
  if (tag === "path") {
    let data = element.getAttribute("d") ?? "";
    if (!data.trim()) {
      const cssPath = /path\(\s*["']([\s\S]*)["']\s*\)/.exec(style.getPropertyValue("d") ?? "");
      data = cssPath?.[1] ?? "";
    }
    return flattenSvgPath(data);
  }
  if (tag === "rect") {
    const rect = element as SVGRectElement;
    const width = svgLength(rect.width);
    const height = svgLength(rect.height);
    let rx = svgLength(rect.rx);
    let ry = svgLength(rect.ry);
    if (!rect.hasAttribute("rx") && rect.hasAttribute("ry")) rx = ry;
    if (!rect.hasAttribute("ry") && rect.hasAttribute("rx")) ry = rx;
    rx = Math.min(rx, width / 2);
    ry = Math.min(ry, height / 2);
    const outline = roundedRectPolygon(svgLength(rect.x), svgLength(rect.y), width, height, [rx, ry, rx, ry, rx, ry, rx, ry]);
    return outline.length ? [outline] : [];
  }
  if (tag === "circle") {
    const circle = element as SVGCircleElement;
    const r = svgLength(circle.r);
    const outline = ellipsePolygon(svgLength(circle.cx), svgLength(circle.cy), r, r);
    return outline.length ? [outline] : [];
  }
  if (tag === "ellipse") {
    const ellipse = element as SVGEllipseElement;
    const outline = ellipsePolygon(svgLength(ellipse.cx), svgLength(ellipse.cy), svgLength(ellipse.rx), svgLength(ellipse.ry));
    return outline.length ? [outline] : [];
  }
  if (tag === "polygon" || tag === "polyline") {
    const list = (element as SVGPolygonElement).points;
    const outline: NativeHoverPoint[] = [];
    for (let index = 0; index < (list?.numberOfItems ?? 0); index += 1) {
      const point = list.getItem(index);
      outline.push([point.x, point.y]);
    }
    return outline.length >= 3 ? [outline] : [];
  }
  return [];
}

function svgGeometryShape(element: SVGGeometryElement): NativeHoverGeometry[] {
  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return [];
  // visiblePainted: an element with neither fill nor stroke takes no hits.
  if (style.fill === "none" && (style.stroke === "none" || !style.stroke)) return [];
  const matrix: Matrix2d | null = element.getScreenCTM();
  if (!matrix) return [];
  const contours = svgUserSpaceContours(element, style).map((contour) =>
    contour.map(([x, y]): NativeHoverPoint => [
      matrix.a * x + matrix.c * y + matrix.e,
      matrix.b * x + matrix.d * y + matrix.f
    ]));
  if (contours.length === 0) return [];
  // getScreenCTM can miss CSS transforms on HTML ancestors; the live client
  // rect is authoritative, so map any scale or offset difference onto it.
  const rect = element.getBoundingClientRect();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const contour of contours) {
    for (const [x, y] of contour) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  const mismatch = Math.max(
    Math.abs(minX - rect.left),
    Math.abs(minY - rect.top),
    Math.abs(maxX - rect.right),
    Math.abs(maxY - rect.bottom)
  );
  const corrected = mismatch > 1 && rect.width > 0 && rect.height > 0 && maxX > minX && maxY > minY
    ? contours.map((contour) => contour.map(([x, y]): NativeHoverPoint => [
      rect.left + ((x - minX) / (maxX - minX)) * rect.width,
      rect.top + ((y - minY) / (maxY - minY)) * rect.height
    ]))
    : contours;
  return [{ kind: "polygon", contours: corrected, evenOdd: style.fillRule === "evenodd" }];
}

function measureSvgGeometry(element: SVGElement): NativeHoverGeometry[] {
  const targets = element instanceof SVGGeometryElement
    ? [element]
    : Array.from(element.querySelectorAll<SVGGeometryElement>(SVG_GEOMETRY_SELECTOR))
      .filter((target) => target instanceof SVGGeometryElement)
      .slice(0, MAX_SVG_TARGETS);
  const shapes = targets.flatMap(svgGeometryShape);
  return shapes.length > 0 ? shapes : rectGeometry(element.getBoundingClientRect());
}

/**
 * The exact hit area of one interactive element as rendered right now,
 * including live transforms, corner radii, clip-paths and SVG outlines.
 */
export function measureNativeHoverGeometry(element: Element): NativeHoverGeometry[] {
  if (!element.isConnected) return [];
  return typeof SVGElement !== "undefined" && element instanceof SVGElement
    ? measureSvgGeometry(element)
    : measureBoxGeometry(element);
}
