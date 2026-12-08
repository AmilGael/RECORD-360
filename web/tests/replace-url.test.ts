import { describe, expect, it, vi } from "vitest";
import { preservedHistoryState, replaceUrlPreservingState } from "@/lib/ui/replace-url";

describe("preservedHistoryState", () => {
  it("returns null for nullish, primitive, and array states", () => {
    expect(preservedHistoryState(null)).toBeNull();
    expect(preservedHistoryState(undefined)).toBeNull();
    expect(preservedHistoryState("str")).toBeNull();
    expect(preservedHistoryState(42)).toBeNull();
    expect(preservedHistoryState([1, 2])).toBeNull();
  });

  it("returns null when state contains only Next.js internal keys", () => {
    expect(
      preservedHistoryState({
        __NA: true,
        _N: true,
        __PRIVATE_NEXTJS_INTERNALS_TREE: ["", {}],
      }),
    ).toBeNull();
  });

  it("preserves { sheet: true } and other app keys while stripping Next.js internals", () => {
    const original = {
      __NA: true,
      _N: false,
      __PRIVATE_NEXTJS_INTERNALS_TREE: ["root"],
      sheet: true,
      scroll: 120,
    };
    const preserved = preservedHistoryState(original);
    expect(preserved).toEqual({ sheet: true, scroll: 120 });
    expect(preserved).not.toBe(original);
  });
});

describe("replaceUrlPreservingState", () => {
  it("passes preserved sheet state through replaceState without Next.js __NA", () => {
    const replaceState = vi.fn();
    const hist = {
      state: { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ["t"], sheet: true },
      replaceState,
    };
    const url = new URL("https://example.test/app/projects/1?q=cocina");

    replaceUrlPreservingState(url, hist);

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith({ sheet: true }, "", url);
  });

  it("passes null when no app state keys exist", () => {
    const replaceState = vi.fn();
    const hist = {
      state: { __NA: true },
      replaceState,
    };

    replaceUrlPreservingState("/app/projects/1?pq=planta", hist);

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app/projects/1?pq=planta");
  });
});
