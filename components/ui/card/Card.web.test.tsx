// components/ui/card/Card.web.test.tsx
import TestRenderer, { act } from "react-test-renderer";
import { Card } from "./index.web";

it("renders testID as data-testid on the div and maps accessibility props", () => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <Card {...({ testID: "dashboard-summary", accessibilityLabel: "Összegzés" } as object)} />,
    );
  });
  const div = tree.root.findByType("div");
  expect(div.props["data-testid"]).toBe("dashboard-summary");
  expect(div.props["aria-label"]).toBe("Összegzés");
  expect(div.props.testID).toBeUndefined();
});
