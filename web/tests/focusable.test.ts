import { describe, expect, it } from "vitest";
import { focusableIn } from "@/components/ui/focusable";

type Attrs = {
  inert?: boolean;
  open?: boolean;
};

/**
 * Minimal DOM tree stub for running `focusableIn` in Vitest's node environment.
 * Supports parent links, `offsetParent`, `querySelectorAll`, and the selectors
 * `focusableIn` queries with `closest()`.
 */
class FakeElement {
  readonly tagName: string;
  readonly id: string;
  readonly attrs: Attrs;
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  offsetParent: object | null;

  constructor(tag: string, id: string, opts: { attrs?: Attrs; visible?: boolean } = {}) {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.attrs = opts.attrs ?? {};
    this.offsetParent = opts.visible === false ? null : {};
  }

  append(...kids: FakeElement[]): this {
    for (const k of kids) {
      k.parentElement = this;
      this.children.push(k);
    }
    return this;
  }

  matches(selector: string): boolean {
    if (selector === "[inert]") return Boolean(this.attrs.inert);
    if (selector === "details:not([open])") return this.tagName === "DETAILS" && !this.attrs.open;
    if (selector === "summary") return this.tagName === "SUMMARY";
    return false;
  }

  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    let cur: FakeElement | null = this.parentElement;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (["BUTTON", "A", "INPUT", "SUMMARY"].includes(child.tagName)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function ids(root: FakeElement): string[] {
  return focusableIn(root as unknown as HTMLElement).map((el) => (el as unknown as FakeElement).id);
}

describe("focusableIn", () => {
  it("excludes elements inside [inert] and hidden elements", () => {
    const root = new FakeElement("div", "root").append(
      new FakeElement("button", "ok"),
      new FakeElement("button", "hidden", { visible: false }),
      new FakeElement("button", "self-inert", { attrs: { inert: true } }),
      new FakeElement("div", "inert-wrap", { attrs: { inert: true } }).append(
        new FakeElement("button", "inside-inert"),
        new FakeElement("a", "link-in-inert"),
      ),
    );

    expect(ids(root)).toEqual(["ok"]);
  });

  it("keeps a closed <details>'s own <summary> and excludes its body controls", () => {
    const root = new FakeElement("div", "root").append(
      new FakeElement("details", "closed-details").append(
        new FakeElement("summary", "closed-summary").append(
          new FakeElement("a", "link-in-summary"),
        ),
        new FakeElement("button", "hidden-in-closed"),
        new FakeElement("input", "input-in-closed"),
      ),
      new FakeElement("details", "open-details", { attrs: { open: true } }).append(
        new FakeElement("summary", "open-summary"),
        new FakeElement("button", "visible-in-open"),
      ),
    );

    expect(ids(root)).toEqual([
      "closed-summary",
      "link-in-summary",
      "open-summary",
      "visible-in-open",
    ]);
  });

  it("excludes a nested <details>'s <summary> when an outer <details> is closed", () => {
    const root = new FakeElement("div", "root").append(
      new FakeElement("details", "outer-closed").append(
        new FakeElement("summary", "outer-summary"),
        new FakeElement("details", "inner-closed").append(
          new FakeElement("summary", "inner-summary"),
          new FakeElement("button", "inner-btn"),
        ),
      ),
    );

    expect(ids(root)).toEqual(["outer-summary"]);
  });
});
