// ListTable decides table vs cards from its OWN measured width. On web the
// box must MOUNT with its onLayout (a different key from the loading frame),
// otherwise react-native-web never reports the width and the window decides
// (a 1100px window with an 804px container then showed a cramped table).
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useWindowDimensions } from "react-native";
import { ListTable } from "@/components/lists/ListTable";

jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ foreground: "#000", muted: "#666", primary: "#00f" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("@/components/layout/StateView", () => ({
  StateView: () => {
    const { View } = require("react-native");
    return <View testID="state-view" />;
  },
}));
for (const m of ["box", "hstack", "pressable", "text", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

const mockWindow = useWindowDimensions as jest.Mock;
type Row = { id: string };

function element(rows: Row[], loading = false) {
  return (
    <ListTable<Row>
      columns={[{ key: "a", header: "A", render: (r) => <>{r.id}</> }]}
      rows={rows}
      loading={loading}
      keyExtractor={(r) => r.id}
      renderCard={(r) => <>{`card-${r.id}`}</>}
    />
  );
}
const frame = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((n) => n.props.testID === "list-table" && typeof n.type === "string")[0];

describe("ListTable", () => {
  beforeEach(() => mockWindow.mockReturnValue({ width: 1100, height: 800, scale: 1, fontScale: 1 }));

  it("uses its measured width: 804px inside a 1100px window is cards, 900px is a table", () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(element([{ id: "1" }]));
    });
    expect(JSON.stringify(tree.toJSON())).toContain("list-table-table");
    act(() => frame(tree).props.onLayout({ nativeEvent: { layout: { width: 804, height: 100, x: 0, y: 0 } } }));
    expect(JSON.stringify(tree.toJSON())).toContain("list-table-cards");
    act(() => frame(tree).props.onLayout({ nativeEvent: { layout: { width: 900, height: 100, x: 0, y: 0 } } }));
    expect(JSON.stringify(tree.toJSON())).toContain("list-table-table");
  });

  it("the loaded frame is a different element from the loading frame, so it mounts with onLayout", () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(element([], true));
    });
    const keyOf = () =>
      (tree.root.findAll((n) => n.props.testID === "list-table")[0] as unknown as { _fiber: { key: string | null } })._fiber.key;
    const loadingKey = keyOf();
    act(() => tree.update(element([{ id: "1" }], false)));
    const loadedKey = keyOf();
    expect(loadingKey).not.toBeNull();
    expect(loadedKey).not.toBe(loadingKey);
    expect(typeof frame(tree).props.onLayout).toBe("function");
  });
});
