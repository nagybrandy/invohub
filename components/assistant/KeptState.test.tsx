/** @jest-environment jsdom */
import TestRenderer, { act } from "react-test-renderer";
import * as React from "react";
import { KeptStateProvider, useKeptState, type KeptStore } from "@/components/assistant/KeptState";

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
});
