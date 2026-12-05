// webDomProps strips `style` from the Gluestack primitives on web, so the paper
// must not rely on them for colour: static colours are className tokens, the
// brand colour goes through react-native primitives. The paper is a white
// sheet whatever the theme.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import { InvoicePaper } from "@/components/invoices/paper/InvoicePaper";
import { buildDocumentContent } from "@/lib/invoices/document-content";
import { DEFAULT_PDF_TEMPLATE } from "@/lib/invoices/pdf-template/defaults";

const content = buildDocumentContent({
  invoice: makeInvoice({ lineItems: [makeLineItem({ id: "a", description: "Munka" })] }),
  company: { name: "Kovács Anna e.v.", taxNumber: "66123456-1-33", address: "Bartók u. 1.", city: "Budapest", zipCode: "1114" },
  buyer: {},
  template: DEFAULT_PDF_TEMPLATE,
});

function renderTree() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<InvoicePaper content={content} lineIds={["a"]} />);
  });
  return tree;
}

describe("InvoicePaper — colours survive on web and in dark mode", () => {
  it("is a white sheet and every text has an explicit colour", () => {
    const tree = renderTree();
    const sheet = tree.root.findAll(
      (n) => typeof n.props?.className === "string" && n.props.className.split(" ").includes("bg-white")
    );
    expect(sheet.length).toBeGreaterThan(0);
    const texts = tree.root.findAll((n) => n.type === "Text");
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) {
      const cls: string = text.props.className ?? "";
      expect(/text-\[#[0-9A-Fa-f]{6}\]|text-white/.test(cls) || !!text.props.style?.color).toBe(true);
    }
  });

  it("styles the status chip with className tokens, not style", () => {
    const tree = renderTree();
    const chip = tree.root.findAll((n) => n.type === "Text" && n.props.children === content.statusChip)[0];
    expect(chip.props.className).toContain("bg-[#EEF0F4]");
    expect(chip.props.style).toBeUndefined();
  });

  it("never hands colour to the Gluestack primitives", () => {
    const tree = renderTree();
    const RN = require("react-native");
    const offenders = tree.root.findAll(
      (n) =>
        typeof n.type !== "string" &&
        n.type !== RN.View &&
        n.type !== RN.Text &&
        n.props?.style &&
        (n.props.style.color || n.props.style.backgroundColor)
    );
    expect(offenders).toHaveLength(0);
  });
});
