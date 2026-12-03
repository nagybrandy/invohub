// components/marketing/BrandLogo.test.tsx
// The 2026-12 brand: the "H" ribbon mark is the owner-approved raster artwork
// (assets/brand/invohub-mark.png), and the wordmark is "Invo" + "Hub" with
// "Hub" in brand blue.
import * as React from "react";
import { Image } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import {
  BRAND_MARK_ASPECT,
  BRAND_MARK_SOURCE,
  BrandLogo,
  BrandMark,
} from "@/components/marketing/BrandLogo";

jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));

async function render(node: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(() => {
    tree = TestRenderer.create(node);
  });
  return tree;
}

async function unmount(tree: TestRenderer.ReactTestRenderer) {
  await act(async () => tree.unmount());
}

function textOf(tree: TestRenderer.ReactTestRenderer, testID: string) {
  const node = tree.root.findByProps({ testID });
  return node.props.children as string;
}

describe("BrandMark", () => {
  it("renders the approved mark artwork at the requested height, keeping its aspect", async () => {
    const tree = await render(<BrandMark size={40} />);
    const image = tree.root.findByType(Image);
    expect(image.props.source).toBe(BRAND_MARK_SOURCE);
    expect(image.props.style).toMatchObject({
      height: 40,
      width: Math.round(40 * BRAND_MARK_ASPECT),
    });
    expect(tree.root.findByProps({ testID: "brand-mark" }).props.accessibilityLabel).toBe("InvoHub");
    await unmount(tree);
  });

  it("is hidden from screen readers when decorative", async () => {
    const tree = await render(<BrandMark labelled={false} />);
    const box = tree.root.findByProps({ testID: "brand-mark" });
    expect(box.props.accessibilityLabel).toBeUndefined();
    expect(box.props.importantForAccessibility).toBe("no-hide-descendants");
    await unmount(tree);
  });
});

describe("BrandLogo", () => {
  it("renders the mark and the two-part wordmark by default", async () => {
    const tree = await render(<BrandLogo tone="onDark" />);
    expect(tree.root.findByProps({ testID: "brand-logo" }).props.accessibilityLabel).toBe("InvoHub");
    expect(tree.root.findByProps({ testID: "brand-logo-mark" })).toBeTruthy();
    expect(textOf(tree, "brand-logo-invo")).toBe("Invo");
    expect(textOf(tree, "brand-logo-hub")).toBe("Hub");
    await unmount(tree);
  });

  it("can render the wordmark alone", async () => {
    const tree = await render(<BrandLogo tone="onDark" withMark={false} />);
    expect(tree.root.findAllByProps({ testID: "brand-logo-mark" })).toHaveLength(0);
    expect(textOf(tree, "brand-logo-hub")).toBe("Hub");
    await unmount(tree);
  });

  it("can render the mark alone for the collapsed sidebar", async () => {
    const tree = await render(<BrandLogo tone="onDark" withWordmark={false} />);
    expect(tree.root.findByProps({ testID: "brand-logo-mark" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "brand-logo-hub" })).toHaveLength(0);
    await unmount(tree);
  });

  it("inks Invo for the surface and keeps Hub in brand blue", async () => {
    const dark = await render(<BrandLogo tone="onDark" />);
    expect(dark.root.findByProps({ testID: "brand-logo-invo" }).props.className).toContain("text-white");
    expect(dark.root.findByProps({ testID: "brand-logo-hub" }).props.className).toContain("text-cornflower");
    await unmount(dark);

    const light = await render(<BrandLogo tone="onLight" />);
    expect(light.root.findByProps({ testID: "brand-logo-invo" }).props.className).toContain("text-ink");
    expect(light.root.findByProps({ testID: "brand-logo-hub" }).props.className).toContain("text-primary");
    await unmount(light);
  });
});
