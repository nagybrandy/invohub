// components/help/test-helpers.tsx
// Shared render helpers for the help-centre component tests (not shipped UI).
import TestRenderer, { act } from "react-test-renderer";
import type { ReactElement } from "react";

export function render(element: ReactElement, options?: TestRenderer.TestRendererOptions) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(element, options);
  });
  return tree;
}

export const json = (tree: TestRenderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

export const byTestID = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => n.props?.testID === id && typeof n.type !== "string");

export const press = (tree: TestRenderer.ReactTestRenderer, testID: string) => {
  const node = tree.root.findAll((n) => n.props?.testID === testID && typeof n.props.onPress === "function")[0];
  if (!node) throw new Error(`No pressable with testID ${testID}`);
  act(() => node.props.onPress());
};
