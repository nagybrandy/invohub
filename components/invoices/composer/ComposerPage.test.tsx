// components/invoices/composer/ComposerPage.test.tsx
// Owner 2026-12-05: the PDF preview is OPEN by default where it is a side
// column (from 1100px). Below that it would be a Sheet covering the form, so
// it stays closed until "Előnézet" is pressed.
import * as React from "react";
import { useWindowDimensions } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { ComposerPage } from "@/components/invoices/composer/ComposerPage";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } }));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(),
}));

const mockUseWindowDimensions = useWindowDimensions as jest.Mock;

function render(renderPreview = jest.fn(() => null)) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ComposerPage breadcrumb={[{ label: "A" }]} title="Új bizonylat kiállítása" bottomBar={null} renderPreview={renderPreview}>
        {null}
      </ComposerPage>,
    );
  });
  return { tree, renderPreview };
}

const press = (tree: TestRenderer.ReactTestRenderer) =>
  act(() => {
    tree.root.findAll((n) => n.props?.testID === "composer-open-preview" && n.props.onPress)[0].props.onPress();
  });

describe("ComposerPage — preview", () => {
  it("is open on load as a side column at 1440px, and the button closes it", () => {
    mockUseWindowDimensions.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
    const { tree, renderPreview } = render();
    expect(renderPreview).toHaveBeenCalled();
    expect(tree.root.findAll((n) => n.props?.testID === "composer-side-preview").length).toBeGreaterThan(0);

    press(tree);
    expect(tree.root.findAll((n) => n.props?.testID === "composer-side-preview")).toHaveLength(0);
  });

  it("does not render the side column below 1100px (the sheet handles it)", () => {
    mockUseWindowDimensions.mockReturnValue({ width: 375, height: 800, scale: 1, fontScale: 1 });
    const { tree, renderPreview } = render();
    expect(renderPreview).not.toHaveBeenCalled();
    press(tree);
    expect(tree.root.findAll((n) => n.props?.testID === "composer-side-preview")).toHaveLength(0);
  });
});

describe("ComposerPage — phone chrome", () => {
  function renderWith(extra: Record<string, unknown> = {}) {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <ComposerPage
          breadcrumb={[{ label: "Főoldal", href: "/dashboard" as never }, { label: "Számlák", href: "/invoices" as never }, { label: "Új" }]}
          title="Új bizonylat kiállítása"
          bottomBar={null}
          {...extra}
        >
          {null}
        </ComposerPage>,
      );
    });
    return tree;
  }
  const byId = (tree: TestRenderer.ReactTestRenderer, id: string) =>
    tree.root.findAll((n) => n.props?.testID === id && typeof n.type === "string");

  it("phone: no breadcrumb row; a back button goes to the parent crumb", () => {
    mockUseWindowDimensions.mockReturnValue({ width: 375, height: 800, scale: 1, fontScale: 1 });
    const { router } = require("expo-router");
    const tree = renderWith({ phoneTitle: "Új számla" });
    expect(byId(tree, "breadcrumb-back")).toHaveLength(0);
    const back = byId(tree, "composer-back")[0];
    expect(back.props.accessibilityLabel).toBe("Számlák");
    const pressable = tree.root.findAll((n) => n.props?.testID === "composer-back" && typeof n.props.onPress === "function")[0];
    act(() => pressable.props.onPress());
    expect(router.push).toHaveBeenCalledWith("/invoices");
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("Új számla");
  });

  it("phone: the short title carries the full title as its accessible label", () => {
    mockUseWindowDimensions.mockReturnValue({ width: 375, height: 800, scale: 1, fontScale: 1 });
    const tree = renderWith({ phoneTitle: "Új számla" });
    const heading = tree.root.findAll((n) => n.props?.accessibilityRole === "header" && n.props.accessibilityLabel === "Új bizonylat kiállítása");
    expect(heading.length).toBeGreaterThan(0);
  });

  it("phone: the heading carries `truncate` (numberOfLines is dropped on web)", () => {
    mockUseWindowDimensions.mockReturnValue({ width: 375, height: 800, scale: 1, fontScale: 1 });
    const tree = renderWith({ phoneTitle: "Új számla" });
    const heading = tree.root.findAll((n) => n.props?.accessibilityRole === "header" && typeof n.props.className === "string")[0];
    expect(heading.props.className).toContain("truncate");
  });

  it("desktop: breadcrumb and the full title, no back button", () => {
    mockUseWindowDimensions.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
    const tree = renderWith({ phoneTitle: "Új számla" });
    expect(byId(tree, "composer-back")).toHaveLength(0);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("Új bizonylat kiállítása");
    expect(text).not.toContain("Új számla");
  });
});
