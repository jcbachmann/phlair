// Colors of CSS (computed, or written in pasted HTML) as numbers.

/** Red, green and blue (0–255) and alpha (0–1). */
export type Rgba = [number, number, number, number];

export const WHITE: [number, number, number] = [255, 255, 255];

const NAMED_COLORS: Record<string, [number, number, number]> = {
  aqua: [0, 255, 255],
  black: [0, 0, 0],
  cyan: [0, 255, 255],
  fuchsia: [255, 0, 255],
  lime: [0, 255, 0],
  magenta: [255, 0, 255],
  orange: [255, 165, 0],
  red: [255, 0, 0],
  white: [255, 255, 255],
  yellow: [255, 255, 0],
};

/** Parses "#rgb", "#rrggbb", "rgb()", "rgba()" and a few names into [r, g, b, a]. */
export function parseColor(value: string): Rgba | null {
  if (value === "transparent") {
    return [0, 0, 0, 0];
  }
  if (NAMED_COLORS[value]) {
    return [...NAMED_COLORS[value], 1];
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d) : hex[1].match(/../g)!;
    const [r, g, b] = digits.map((d) => parseInt(d, 16));
    return [r, g, b, 1];
  }
  const rgb = /^rgba?\(([^)]*)\)$/.exec(value);
  if (rgb) {
    const [r, g, b, a = "1"] = rgb[1].split(/[\s,/]+/).filter(Boolean);
    const alpha = a.endsWith("%") ? parseFloat(a) / 100 : parseFloat(a);
    return [parseFloat(r), parseFloat(g), parseFloat(b), alpha];
  }
  return null;
}

/** A color shown over an opaque one, as red, green and blue. */
export function over([r, g, b]: readonly number[], [lr, lg, lb, la]: Rgba): [number, number, number] {
  return [lr * la + r * (1 - la), lg * la + g * (1 - la), lb * la + b * (1 - la)];
}
