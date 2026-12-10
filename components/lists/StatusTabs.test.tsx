// components/lists/StatusTabs.test.tsx
import TestRenderer, { act } from "react-test-renderer";
import { StatusTabs } from "@/components/lists/StatusTabs";

it("exposes aria-checked on the status tabs (react-native-web does not derive it)", () => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <StatusTabs
        accessibilityLabel="Státusz"
        value="open"
        onChange={() => {}}
        tabs={[{ key: "all", label: "Mind" }, { key: "open", label: "Nyitott" }]}
      />,
    );
  });
  expect(tree.root.findByProps({ testID: "status-tab-open" }).props["aria-checked"]).toBe(true);
  expect(tree.root.findByProps({ testID: "status-tab-all" }).props["aria-checked"]).toBe(false);
});
