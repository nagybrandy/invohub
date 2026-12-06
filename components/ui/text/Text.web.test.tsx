// components/ui/text/Text.web.test.tsx
// The web Text must emit RN testID as data-testid (E2E hooks) via webDomProps.
import TestRenderer, { act } from "react-test-renderer";
import { Text } from "./index.web";

it("renders testID as data-testid on the span and drops style arrays", () => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <Text {...({ testID: "receipt-number-auto-hint", style: [{ color: "red" }] } as object)}>hi</Text>,
    );
  });
  const span = tree.root.findByType("span");
  expect(span.props["data-testid"]).toBe("receipt-number-auto-hint");
  expect(span.props.testID).toBeUndefined();
  expect(span.props.style).toBeUndefined();
});
