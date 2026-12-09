import TestRenderer, { act } from "react-test-renderer";
import { Notice } from "@/components/assistant/cards/Notice";
import { CardHeader } from "@/components/assistant/cards/CardHeader";

jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
const mockFocus = jest.fn();
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: (...a: unknown[]) => mockFocus(...a) }));

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return r;
}
const json = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

describe("Notice", () => {
  it.each([
    ["info", "bg-primary-wash", "text-primary-ink"],
    ["neutral", "bg-neutral-wash", "text-muted-ink"],
    ["ok", "bg-ok-wash", "text-ok"],
    ["err", "bg-err-wash", "text-err"],
    ["warn", "bg-warn-wash", "text-warn"],
  ] as const)("%s tone uses its wash and text token", (tone, bg, fg) => {
    const out = json(render(<Notice tone={tone}>hello</Notice>));
    expect(out).toContain(bg);
    expect(out).toContain(fg);
    expect(out).toContain("hello");
  });

  it("never uses text-faint", () => {
    expect(json(render(<Notice tone="neutral">x</Notice>))).not.toContain("text-faint");
  });

  it("moves focus to itself on mount when asked (result of a confirm card)", () => {
    mockFocus.mockClear();
    render(<Notice tone="ok" focusOnMount>done</Notice>);
    expect(mockFocus).toHaveBeenCalledTimes(1);
    mockFocus.mockClear();
    render(<Notice tone="ok">done</Notice>);
    expect(mockFocus).not.toHaveBeenCalled();
  });
});

describe("CardHeader", () => {
  const Icon = (() => null) as never;
  it("shows the title, optional meta and a roundel in the right tone", () => {
    const out = json(render(<CardHeader icon={Icon} title="Cím" meta="10 perc" />));
    expect(out).toContain("Cím");
    expect(out).toContain("10 perc");
    expect(out).toContain("bg-primary-wash");
    expect(out).toContain("h-7 w-7");
  });
  it("danger tone uses the error roundel", () => {
    expect(json(render(<CardHeader icon={Icon} title="x" tone="danger" />))).toContain("bg-err-wash");
  });
});
