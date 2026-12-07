import type { Locator, Page } from "@playwright/test";

export type Rgb = [number, number, number];

/**
 * Paints CSS colours bottom to top on a 1px canvas and returns the pixel, so
 * color-mix() and alpha resolve the way the browser draws them (a computed
 * style is not a reliable rgb() string). A colour the canvas cannot parse is an
 * error: assigning one leaves fillStyle untouched, which would silently
 * measure whatever was there before.
 */
export async function paint(page: Page, layers: string[]): Promise<Rgb> {
  return page.evaluate((colors) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    for (const css of colors) {
      const accepted = ["#010203", "#040506"].some((sentinel) => {
        ctx.fillStyle = sentinel;
        ctx.fillStyle = css;
        return ctx.fillStyle !== sentinel;
      });
      if (!accepted) throw new Error(`unparseable colour: ${css}`);
      ctx.fillRect(0, 0, 1, 1);
    }
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a !== 255) throw new Error(`no opaque ground under ${colors.join(" / ")}`);
    return [r, g, b] as [number, number, number];
  }, layers);
}

function channel(value: number) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function ratio(fg: Rgb, bg: Rgb) {
  const lum = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/** Contrast of an element's text against every background painted behind it. */
export async function textContrast(locator: Locator): Promise<{ ratio: number; detail: string }> {
  const { color, grounds } = await locator.evaluate((el) => {
    const grounds: string[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const bg = getComputedStyle(node).backgroundColor;
      if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") grounds.unshift(bg);
    }
    return { color: getComputedStyle(el).color, grounds };
  });
  const bg = await paint(locator.page(), grounds);
  const fg = await paint(locator.page(), [...grounds, color]);
  return { ratio: ratio(fg, bg), detail: `${fg.join(",")} on ${bg.join(",")}` };
}
