import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "./helpers/guards";

// react/react#37584: when a child of an HTML element is still loading while React
// hydrates it, and arrives before React gives up, React runs the element again
// without moving the hydration cursor back. It then compares the element with its
// own first child: React error #418, and the whole page is rendered again.
// In the app this hit a bloque page now and then, while its server component rows
// were still streaming. Here the timing is fixed, so it happens on every run.
// patches/next+15.5.18+002+hydration-replay.patch ports the upstream fix
// (react/react#35494).

const COMPILED = path.resolve(__dirname, "../node_modules/next/dist/compiled");

/** The react-dom the app router really ships (not the "react-dom" in package.json). */
const MODULES: Record<string, string> = {
  "next/dist/compiled/react": "react/cjs/react.production.js",
  "next/dist/compiled/scheduler": "scheduler/cjs/scheduler.production.js",
  "next/dist/compiled/react-dom": "react-dom/cjs/react-dom.production.js",
  "next/dist/compiled/react-dom/client": "react-dom/cjs/react-dom-client.production.js",
};

function loader(): string {
  const factories = Object.entries(MODULES).map(
    ([name, file]) => `${JSON.stringify(name)}: function (module, exports, require) {\n${readFileSync(path.join(COMPILED, file), "utf8")}\n}`,
  );
  return `(() => {
    const factories = {${factories.join(",\n")}};
    const loaded = {};
    window.load = function load(name) {
      if (!loaded[name]) {
        loaded[name] = { exports: {} };
        factories[name](loaded[name], loaded[name].exports, load);
      }
      return loaded[name].exports;
    };
  })();`;
}

const SERVER_HTML =
  '<div id="root"><div id="outer"><p>before</p>' +
  '<div id="target"><p>first</p><section id="child">late child</section></div>' +
  "<p>after</p></div></div>";

test("an element whose child arrives mid-hydration keeps the server's DOM", async ({ page }) => {
  await page.setContent(SERVER_HTML);
  await page.addScriptTag({ content: loader() });

  const result = await page.evaluate(async () => {
    type Load = (name: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const load = (window as unknown as { load: Load }).load;
    const React = load("next/dist/compiled/react");
    const { hydrateRoot } = load("next/dist/compiled/react-dom/client");
    const h = React.createElement;

    // Behaves like a Flight row: pending when React first reads it, fulfilled
    // one microtask later, and carrying its status.
    let reads = 0;
    const late = React.lazy(() => {
      reads += 1;
      const listeners: ((value: unknown) => void)[] = [];
      const row = {
        status: "pending",
        value: undefined as unknown,
        then(onValue: (value: unknown) => void) { listeners.push(onValue); },
      };
      queueMicrotask(() => {
        row.status = "fulfilled";
        row.value = { default: h("section", { id: "child" }, "late child") };
        listeners.forEach((onValue) => onValue(row.value));
      });
      return row;
    });

    const serverChild = document.getElementById("child");
    const serverTarget = document.getElementById("target");
    const errors: string[] = [];
    await new Promise<void>((done) => {
      function App() {
        React.useEffect(() => { done(); }, []);
        // `late` is a child of the div itself, not <Late />: the div suspends.
        return h("div", { id: "outer" }, h("p", null, "before"), h("div", { id: "target" }, h("p", null, "first"), late), h("p", null, "after"));
      }
      // A transition, as Next hydrates: React may yield and come back.
      React.startTransition(() => {
        hydrateRoot(document.getElementById("root"), h(App), {
          onRecoverableError: (error: Error) => errors.push(error.message),
        });
      });
    });

    return {
      reads,
      errors,
      keptTarget: document.getElementById("target") === serverTarget,
      keptChild: document.getElementById("child") === serverChild,
    };
  });

  expect(result.reads, "the child was still loading when React reached it").toBe(1);
  expect(result.errors, "hydration errors").toEqual([]);
  expect(result.keptTarget, "the server's element was reused").toBe(true);
  expect(result.keptChild, "the server's child was reused").toBe(true);
});
