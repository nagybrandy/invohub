// components/settings/CompanyLogoField.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
for (const m of ["box", "button", "text"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("react-native-svg", () => ({ SvgXml: "SvgXml" }));

const mockHook = {
  logo: null as null | { dataUri: string; mime: string; size: number },
  loading: false,
  busy: false,
  error: null as null | string,
  upload: jest.fn(async () => undefined),
  remove: jest.fn(async () => undefined),
};
jest.mock("@/hooks/useCompanyLogo", () => ({ useCompanyLogo: () => mockHook }));

import { CompanyLogoField } from "@/components/settings/CompanyLogoField";

const PNG = { dataUri: "data:image/png;base64,AAAA", mime: "image/png", size: 3 };

function render(props: Partial<React.ComponentProps<typeof CompanyLogoField>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<CompanyLogoField pickFile={jest.fn(async () => "QUJD")} pickerSupported {...props} />);
  });
  const byId = (id: string) => tree.root.findAll((n) => n.props?.testID === id)[0];
  return { tree, byId };
}

describe("CompanyLogoField", () => {
  beforeEach(() => {
    Object.assign(mockHook, { logo: null, loading: false, busy: false, error: null });
    mockHook.upload.mockClear();
    mockHook.remove.mockClear();
  });

  it("with no logo: offers upload, no preview and no remove", () => {
    const { byId } = render();
    expect(byId("logo-upload")).toBeDefined();
    expect(byId("logo-preview")).toBeUndefined();
    expect(byId("logo-remove")).toBeUndefined();
  });

  it("upload picks a file and sends its base64", async () => {
    const pickFile = jest.fn(async () => "QUJD");
    const { byId } = render({ pickFile });
    await act(async () => {
      await byId("logo-upload").props.onPress();
    });
    expect(mockHook.upload).toHaveBeenCalledWith("QUJD");
  });

  it("calls onUploaded only when the upload succeeded", async () => {
    const onUploaded = jest.fn();
    const { byId } = render({ onUploaded });
    await act(async () => {
      await byId("logo-upload").props.onPress();
    });
    expect(onUploaded).not.toHaveBeenCalled();
    mockHook.upload.mockResolvedValueOnce(PNG as never);
    await act(async () => {
      await byId("logo-upload").props.onPress();
    });
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  it("a dismissed picker uploads nothing", async () => {
    const { byId } = render({ pickFile: jest.fn(async () => null) });
    await act(async () => {
      await byId("logo-upload").props.onPress();
    });
    expect(mockHook.upload).not.toHaveBeenCalled();
  });

  it("with a logo: shows the preview, replace and remove", async () => {
    mockHook.logo = PNG;
    const { byId, tree } = render();
    expect(byId("logo-preview")).toBeDefined();
    expect(JSON.stringify(tree.toJSON())).toContain("settings.pdfScreen.logoReplace");
    await act(async () => {
      await byId("logo-remove").props.onPress();
    });
    expect(mockHook.remove).toHaveBeenCalled();
  });

  it("reports the stored logo to the parent", () => {
    mockHook.logo = PNG;
    const onChange = jest.fn();
    render({ onChange });
    expect(onChange).toHaveBeenCalledWith(PNG);
  });

  it("shows a translated server error", () => {
    mockHook.error = "tooLarge";
    const { tree } = render();
    expect(JSON.stringify(tree.toJSON())).toContain("settings.pdfScreen.logoErrors.tooLarge");
  });

  it("where no native picker exists: no upload button, only a hint (remove still works)", () => {
    mockHook.logo = PNG;
    const { byId } = render({ pickerSupported: false });
    expect(byId("logo-upload")).toBeUndefined();
    expect(byId("logo-native-hint")).toBeDefined();
    expect(byId("logo-remove")).toBeDefined();
  });
  it("restyled block: error is an alert, SVG gets the text-to-curves hint, no monogram warning", () => {
    mockHook.error = "invalid";
    const { byId } = render();
    expect(byId("logo-error").props.accessibilityRole).toBe("alert");
    mockHook.error = null;
    mockHook.logo = { dataUri: "data:image/svg+xml;base64,AAAA", mime: "image/svg+xml", size: 3 };
    const svg = render();
    expect(svg.byId("logo-svg-note")).toBeDefined();
    expect(svg.byId("logo-header")).toBeDefined();
    expect(JSON.stringify(svg.tree.toJSON())).not.toMatch(/monogram/i);
    mockHook.logo = PNG;
    expect(render().byId("logo-svg-note")).toBeUndefined();
  });
});
