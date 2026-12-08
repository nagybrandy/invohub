/** @jest-environment jsdom */
import TestRenderer, { act } from "react-test-renderer";
import * as React from "react";
import { KeptStateProvider, pruneKept, useKeptState, type KeptStore } from "@/components/assistant/KeptState";

let setter: React.Dispatch<React.SetStateAction<string>> = () => {};
function Field({ k = "draft", initial = "" }: { k?: string; initial?: string | (() => string) }) {
  const [value, setValue] = useKeptState(k, initial);
  setter = setValue;
  return <>{value}</>;
}

const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));

describe("useKeptState", () => {
  it("outside a provider behaves like useState (a remount starts over)", () => {
    const r = render(<Field key="a" initial="x" />);
    act(() => setter("typed"));
    expect(r.toJSON()).toBe("typed");
    act(() => r.update(<Field key="b" initial="x" />));
    expect(r.toJSON()).toBe("x");
  });

  it("inside a provider a remounted copy reads the latest value back", () => {
    const store: KeptStore = new Map();
    const tree = (k: string) => (
      <KeptStateProvider store={store}>
        <Field key={k} initial="x" />
      </KeptStateProvider>
    );
    const r = render(tree("a"));
    act(() => setter("typed"));
    act(() => r.update(tree("b")));
    expect(r.toJSON()).toBe("typed");
  });

  it("a different key starts from the initial value (lazy initialisers too)", () => {
    const store: KeptStore = new Map([["old", "kept"]]);
    const init = jest.fn(() => "fresh");
    const r = render(
      <KeptStateProvider store={store}>
        <Field k="new" initial={init} />
      </KeptStateProvider>,
    );
    expect(r.toJSON()).toBe("fresh");
    expect(init).toHaveBeenCalled();
    expect(store.get("new")).toBe("fresh");
  });

  it("a key change while mounted loads that key's value and leaves the old key alone", () => {
    const store: KeptStore = new Map([["chat:B", "b-choice"]]);
    const tree = (k: string) => (
      <KeptStateProvider store={store}>
        <Field k={k} initial="" />
      </KeptStateProvider>
    );
    const r = render(tree("chat:A"));
    act(() => setter("a-choice"));
    act(() => r.update(tree("chat:B")));
    expect(r.toJSON()).toBe("b-choice");
    expect(store.get("chat:A")).toBe("a-choice");
    expect(store.get("chat:B")).toBe("b-choice");
    act(() => r.update(tree("chat:C")));
    expect(store.get("chat:C")).toBe("");
    expect(r.toJSON()).toBeNull(); // empty string renders nothing
    expect(store.get("chat:B")).toBe("b-choice");
  });

  it("pruneKept drops old entries under a prefix and keeps the current ones", () => {
    const store: KeptStore = new Map([["composer:1:draft", "old secret"], ["composer:2:draft", "now"], ["chat:x", 1]]);
    pruneKept(store, "composer:", "composer:2:");
    expect([...store.keys()]).toEqual(["composer:2:draft", "chat:x"]);
  });
});
