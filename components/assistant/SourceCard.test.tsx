// FAQ source card under an assistant answer: label, question as an external link, date, extra
// sources as compact rows, and the "not tax advice" notice only when the server flags it.
import TestRenderer, { act } from "react-test-renderer";
import { Linking } from "react-native";
import { SourceCard } from "@/components/assistant/SourceCard";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, opts?: Record<string, string>) => (opts?.date ? `${key}|${opts.date}` : key) }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
for (const m of ["box", "hstack", "text", "pressable", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#000", muted: "#666", warn: "#a60", destructive: "#f00", ok: "#0a0" }) }));

const A = { id: "faq-a", question: "Melyik árfolyamot kell alkalmazni?", url: "https://digitalconto.hu/hu/gyik/#faq-a", sectionTitle: "Számlázás", fetchedAt: "2026-12-05T12:00:00Z" };
const B = { id: "faq-b", question: "Mi az AAM?", url: "https://digitalconto.hu/hu/gyik/#faq-b", sectionTitle: "ÁFA", fetchedAt: "2026-12-05T12:00:00Z" };

function render(props: React.ComponentProps<typeof SourceCard>) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<SourceCard {...props} />);
  });
  return r;
}
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

describe("SourceCard", () => {
  it("renders the label, the question, the section and the knowledge-file date", () => {
    const t = text(render({ sources: [A] }));
    expect(t).toContain("assistant.faq.sourceLabel");
    expect(t).toContain("Melyik árfolyamot kell alkalmazni?");
    expect(t).toContain("Számlázás");
    expect(t).toContain("assistant.faq.updated|2026-12-05");
  });

  it("the question is an external link that opens the stored FAQ url", () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    const r = render({ sources: [A] });
    const link = r.root.findAllByProps({ testID: "faq-source-link-faq-a" })[0];
    expect(link.props.accessibilityRole).toBe("link");
    act(() => link.props.onPress());
    expect(open).toHaveBeenCalledWith("https://digitalconto.hu/hu/gyik/#faq-a");
    open.mockRestore();
  });

  it("lists further sources as compact rows in the same card", () => {
    const r = render({ sources: [A, B] });
    expect(text(r)).toContain("assistant.faq.moreSources");
    expect(r.root.findAllByProps({ testID: "faq-source-link-faq-b" }).length).toBeGreaterThan(0);
    expect(r.root.findAllByProps({ testID: "faq-source-card" }).length).toBeGreaterThan(0);
  });

  it("shows the tax disclaimer notice only when flagged", () => {
    expect(text(render({ sources: [A], disclaimer: "tax" }))).toContain("assistant.faq.disclaimer");
    expect(text(render({ sources: [A] }))).not.toContain("assistant.faq.disclaimer");
  });

  it("renders nothing without sources and without a disclaimer", () => {
    expect(render({ sources: [] }).toJSON()).toBeNull();
  });
});
