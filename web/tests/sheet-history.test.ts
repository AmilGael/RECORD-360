import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSheetHistory } from "@/lib/ui/sheet-history";

// A browser history in miniature: pushState adds an entry, back() is
// asynchronous (it lands on `settle()`), and a traversal fires popstate.

function fakeWindow(initialUrl = "https://example.test/app/projects/1?block=b1") {
  const entries: Array<{ state: { sheet?: boolean } | null; url: string }> = [{ state: null, url: initialUrl }];
  let index = 0;
  let pendingBacks = 0;
  const listeners = new Set<() => void>();
  const fire = () => [...listeners].forEach((l) => l());
  const win = {
    history: {
      get state() {
        return entries[index].state;
      },
      pushState(state: unknown, _unused = "", url?: string | URL | null) {
        const nextUrl = url != null ? String(url) : entries[index].url;
        entries.splice(index + 1);
        entries.push({ state: state as { sheet?: boolean }, url: nextUrl });
        index++;
      },
      replaceState(state: unknown, _unused = "", url?: string | URL | null) {
        const nextUrl = url != null ? String(url) : entries[index].url;
        entries[index] = { state: state as { sheet?: boolean } | null, url: nextUrl };
      },
      back() {
        pendingBacks++;
      },
    },
    addEventListener(_type: "popstate", l: () => void) {
      listeners.add(l);
    },
    removeEventListener(_type: "popstate", l: () => void) {
      listeners.delete(l);
    },
  };
  return {
    win,
    /** The phone back gesture: lands at once. */
    userBack() {
      index--;
      fire();
    },
    /** Lets queued history.back() calls land. */
    settle() {
      while (pendingBacks > 0) {
        pendingBacks--;
        index = Math.max(0, index - 1);
        fire();
      }
    },
    get index() {
      return index;
    },
    get length() {
      return entries.length;
    },
    get url() {
      return entries[index].url;
    },
    get entries() {
      return entries.map((e) => ({ ...e }));
    },
    get listeners() {
      return listeners.size;
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createSheetHistory", () => {
  it("(a) a user pop calls onPop once and leaves no entry behind", () => {
    const h = fakeWindow();
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    expect(h.index).toBe(1);
    h.userBack();
    expect(onPop).toHaveBeenCalledTimes(1);
    sheet.release(); // the sheet closing in response
    vi.runAllTimers();
    h.settle();
    expect(onPop).toHaveBeenCalledTimes(1);
    expect(h.index).toBe(0);
    expect(h.listeners).toBe(0);
  });

  it("(b) closing any other way pops the entry exactly once", () => {
    const h = fakeWindow();
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
    expect(onPop).not.toHaveBeenCalled();
    expect(h.listeners).toBe(0);
  });

  it("(c) StrictMode shape: push, release, push in one tick leaves one entry", () => {
    const h = fakeWindow();
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    sheet.release();
    sheet.push();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(1);
    expect(h.length).toBe(2);
    expect(onPop).not.toHaveBeenCalled();
    // and the real close afterwards still pops it
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
    expect(onPop).not.toHaveBeenCalled();
  });

  it("(d) fast close-then-reopen before the deferred back fires keeps one entry", async () => {
    const h = fakeWindow();
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    sheet.release(); // Escape
    await Promise.resolve();
    sheet.push(); // Enter on the opener
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(1);
    expect(h.length).toBe(2);
    expect(onPop).not.toHaveBeenCalled();
  });

  it("(e) a popstate caused by the module's own back() does not call onPop", () => {
    const h = fakeWindow();
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    sheet.release();
    vi.advanceTimersByTime(1); // back() is now in flight
    sheet.push(); // reopened before it landed
    h.settle(); // the traversal lands on the new listener
    expect(onPop).not.toHaveBeenCalled();
    expect(h.index).toBe(1); // exactly one entry for the reopened sheet
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
    expect(onPop).not.toHaveBeenCalled();
  });

  it("(f) opening while already on a sheet entry adopts it instead of pushing a second", () => {
    const h = fakeWindow();
    h.win.history.pushState({ sheet: true }); // browser Forward / Back onto the sheet's entry
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    expect(h.index).toBe(1);
    expect(h.length).toBe(2);
    // closing pops that entry, landing beneath it (not on a duplicate that would reopen the sheet)
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
    expect(onPop).not.toHaveBeenCalled();
    expect(h.listeners).toBe(0);
  });

  it("(g) a user Back from an adopted entry calls onPop once and leaves nothing behind", () => {
    const h = fakeWindow();
    h.win.history.pushState({ sheet: true });
    const onPop = vi.fn();
    const sheet = createSheetHistory(h.win, onPop);
    sheet.push();
    h.userBack();
    expect(onPop).toHaveBeenCalledTimes(1);
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
    expect(h.listeners).toBe(0);
  });

  it("(h) a plain entry still gets its own pushed entry", () => {
    const h = fakeWindow();
    const sheet = createSheetHistory(h.win, vi.fn());
    sheet.push();
    expect(h.length).toBe(2);
    expect(h.win.history.state).toEqual({ sheet: true });
  });

  it("(i) beforePush strips ?p= from the underlying entry so release() never reopens the sheet", () => {
    const h = fakeWindow("https://example.test/app/projects/1?block=b1&p=part1");
    let reopened: string | null = null;
    // Simulates PartidaWorkspace's popstate listener registered before Sheet's.
    h.win.addEventListener("popstate", () => {
      const p = new URL(h.url).searchParams.get("p");
      if (p) reopened = p;
    });
    const onPop = vi.fn();
    const beforePush = () => {
      const current = new URL(h.url);
      if (!current.searchParams.has("p")) return;
      const base = new URL(current.href);
      base.searchParams.delete("p");
      h.win.history.replaceState(h.win.history.state, "", base.href);
      return current.href;
    };
    const sheet = createSheetHistory(h.win, onPop, beforePush);
    sheet.push();
    expect(h.length).toBe(2);
    expect(new URL(h.entries[0].url).searchParams.has("p")).toBe(false);
    expect(new URL(h.entries[1].url).searchParams.get("p")).toBe("part1");
    expect(h.win.history.state).toEqual({ sheet: true });

    // Escape / close button / backdrop closes and pops back to entry 0.
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
    expect(new URL(h.url).searchParams.has("p")).toBe(false);
    expect(new URL(h.url).searchParams.get("block")).toBe("b1");
    expect(reopened).toBeNull();
    expect(onPop).not.toHaveBeenCalled();
  });

  it("(j) user Back from a deep-linked sheet lands on the cleaned entry without ?p=", () => {
    const h = fakeWindow("https://example.test/app/projects/1?block=b1&p=part1");
    const onPop = vi.fn();
    const beforePush = () => {
      const current = new URL(h.url);
      const base = new URL(current.href);
      base.searchParams.delete("p");
      h.win.history.replaceState(h.win.history.state, "", base.href);
      return current.href;
    };
    const sheet = createSheetHistory(h.win, onPop, beforePush);
    sheet.push();
    h.userBack();
    expect(onPop).toHaveBeenCalledTimes(1);
    expect(new URL(h.url).searchParams.has("p")).toBe(false);
    sheet.release();
    vi.runAllTimers();
    h.settle();
    expect(h.index).toBe(0);
  });

  it("(k) adopting an existing sheet entry does not invoke beforePush", () => {
    const h = fakeWindow("https://example.test/app/projects/1?block=b1");
    h.win.history.pushState({ sheet: true }, "", "https://example.test/app/projects/1?block=b1&p=part1");
    const beforePush = vi.fn();
    const sheet = createSheetHistory(h.win, vi.fn(), beforePush);
    sheet.push();
    expect(beforePush).not.toHaveBeenCalled();
    expect(h.length).toBe(2);
  });

  it("(l) StrictMode push-release-push runs beforePush only once", () => {
    const h = fakeWindow("https://example.test/app/projects/1?block=b1&p=part1");
    const beforePush = vi.fn(() => {
      const current = new URL(h.url);
      const base = new URL(current.href);
      base.searchParams.delete("p");
      h.win.history.replaceState(h.win.history.state, "", base.href);
      return current.href;
    });
    const sheet = createSheetHistory(h.win, vi.fn(), beforePush);
    sheet.push();
    sheet.release();
    sheet.push();
    vi.runAllTimers();
    h.settle();
    expect(beforePush).toHaveBeenCalledTimes(1);
    expect(h.length).toBe(2);
    expect(new URL(h.entries[0].url).searchParams.has("p")).toBe(false);
    expect(new URL(h.entries[1].url).searchParams.get("p")).toBe("part1");
  });
});
