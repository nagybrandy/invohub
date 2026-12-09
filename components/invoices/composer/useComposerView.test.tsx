// View-switch persistence (spec §5): the initial view is the company's stored
// value (PDF when none), the switch changes the view at once and writes the
// SAME field in the background; a failed save never blocks or reverts it.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useComposerView } from "@/components/invoices/composer/useComposerView";

type Hook = ReturnType<typeof useComposerView>;

function setup(initial: { company: { name: string; defaultComposerView?: string } | null; loading: boolean }, save = jest.fn().mockResolvedValue({})) {
  const ref: { current: Hook } = { current: undefined as never };
  function Harness(props: typeof initial) {
    ref.current = useComposerView({ ...props, save } as never);
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<Harness {...initial} />);
  });
  const rerender = (next: typeof initial) => act(() => tree.update(<Harness {...next} />));
  return { ref, save, rerender };
}

describe("useComposerView", () => {
  it("is not ready while the company loads, then uses the stored view", () => {
    const { ref, rerender } = setup({ company: null, loading: true });
    expect(ref.current.ready).toBe(false);
    rerender({ company: { name: "Acme", defaultComposerView: "table" }, loading: false });
    expect(ref.current.ready).toBe(true);
    expect(ref.current.view).toBe("table");
  });

  it("new users (no stored value) get the PDF view", () => {
    const { ref } = setup({ company: { name: "Acme" }, loading: false });
    expect(ref.current.view).toBe("pdf");
  });

  it("a user without a company profile gets the PDF view and does not save", async () => {
    const { ref, save } = setup({ company: null, loading: false });
    expect(ref.current.view).toBe("pdf");
    await act(async () => ref.current.setView("table"));
    expect(ref.current.view).toBe("table");
    expect(save).not.toHaveBeenCalled();
  });

  it("the switch changes the view at once and persists the same field", async () => {
    const { ref, save } = setup({ company: { name: "Acme" }, loading: false });
    await act(async () => ref.current.setView("table"));
    expect(ref.current.view).toBe("table");
    expect(save).toHaveBeenCalledWith({ name: "Acme", defaultComposerView: "table" });
  });

  it("a failing save keeps the local choice and the next switch retries", async () => {
    const save = jest.fn().mockRejectedValue(new Error("offline"));
    const { ref } = setup({ company: { name: "Acme" }, loading: false }, save);
    await act(async () => ref.current.setView("table"));
    expect(ref.current.view).toBe("table");
    await act(async () => ref.current.setView("pdf"));
    expect(ref.current.view).toBe("pdf");
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("a company refresh after the user switched does not flip the view back", async () => {
    const { ref, rerender } = setup({ company: { name: "Acme" }, loading: false });
    await act(async () => ref.current.setView("table"));
    rerender({ company: { name: "Acme", defaultComposerView: "pdf" }, loading: false });
    expect(ref.current.view).toBe("table");
  });
});
