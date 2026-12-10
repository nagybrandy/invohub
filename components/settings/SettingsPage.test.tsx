// SettingsPage renders an optional actions slot (the contextual help link) beside the title.
import TestRenderer, { act } from "react-test-renderer";
import { Text } from "react-native";
import { SettingsPage } from "@/components/settings/SettingsSheet";

describe("SettingsPage actions slot", () => {
  it("renders the actions next to the title", () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <SettingsPage title="API-kulcsok" lead="lead" actions={<Text testID="action">?</Text>} />,
      );
    });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("API-kulcsok");
    expect(json).toContain("action");
  });

  it("renders without actions as before", () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<SettingsPage title="API-kulcsok" />);
    });
    expect(JSON.stringify(tree.toJSON())).not.toContain("action");
  });
});
