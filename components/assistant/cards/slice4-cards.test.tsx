import TestRenderer, { act } from "react-test-renderer";
import { AttachmentChip } from "@/components/assistant/AttachmentChip";
import { ChangeRow } from "@/components/assistant/cards/ChangeRow";
import { ConfirmCard } from "@/components/assistant/cards/ConfirmCard";
import { LinkCard } from "@/components/assistant/cards/LinkCard";
import { LookPreviewCard } from "@/components/assistant/cards/LookPreviewCard";
import { LookThumb } from "@/components/assistant/cards/LookThumb";
import type { ConfirmCardData, LookPreviewCardData, LookSnapshot } from "@/lib/assistant/cards";
import { FIELD_VALUE_KEYS } from "@/lib/assistant/field-labels";
import en from "@/lib/i18n/locales/en";
import hu from "@/lib/i18n/locales/hu";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: jest.fn() }));
for (const m of ["box", "hstack", "text", "pressable", "vstack", "button"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const host = (r: TestRenderer.ReactTestRenderer, id: string) =>
  r.root.findAll((n) => typeof n.type === "string" && n.props.testID === id)[0];
const json = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

const snap = (over: Partial<LookSnapshot> = {}): LookSnapshot => ({
  layout: "clean",
  accentColor: "#3F6BC4",
  fontStyle: "invohub",
  logoMode: "monogram",
  logoSize: "M",
  logoPosition: "left",
  logoSource: "none",
  ...over,
});

describe("field label keys exist in hu and en", () => {
  const get = (dict: unknown, key: string) =>
    key.split(".").reduce<unknown>((n, p) => (n && typeof n === "object" ? (n as Record<string, unknown>)[p] : undefined), dict);
  it.each(FIELD_VALUE_KEYS)("%s", (key) => {
    expect(typeof get(en, key)).toBe("string");
    expect(typeof get(hu, key)).toBe("string");
  });
});

describe("ChangeRow", () => {
  it("shows old struck through, then the new value bold, and one screen-reader sentence", () => {
    const r = render(<ChangeRow change={{ field: "layout", from: "clean", to: "band" }} />);
    const row = byId(r, "assistant-change-layout")[0];
    expect(row.props.accessibilityLabel).toContain("assistant.change.a11y");
    expect(json(r)).toContain("line-through");
    expect(json(r)).toContain("settings.pdfScreen.layoutBand");
  });
  it("an empty value reads (üres); booleans read yes/no; free text is verbatim and not a link", () => {
    const r = render(<ChangeRow change={{ field: "footerText", from: null, to: "[x](https://e.example) <b>hi</b>" }} />);
    expect(json(r)).toContain("assistant.change.empty");
    expect(json(r)).toContain("[x](https://e.example) <b>hi</b>");
    expect(r.root.findAll((n) => n.props?.accessibilityRole === "link")).toHaveLength(0);
    const b = render(<ChangeRow change={{ field: "showBankDetails", from: true, to: false }} />);
    expect(json(b)).toContain("assistant.values.no");
  });
});

describe("LookThumb", () => {
  it("draws the layout variants: clean rule, filled band, framed border", () => {
    const clean = render(<LookThumb snapshot={snap({ layout: "clean" })} testID="t" />);
    expect(byId(clean, "t-header")[0].props.className).toContain("border-b-2");
    const band = render(<LookThumb snapshot={snap({ layout: "band" })} testID="t" />);
    expect(JSON.stringify(byId(band, "t-header")[0].props.style)).toContain("#3F6BC4");
    const frame = render(<LookThumb snapshot={snap({ layout: "frame" })} testID="t" />);
    expect(host(frame, "t").props.className).toContain("border-2");
  });
  it("puts the logo on the chosen side and hides it for 'none'", () => {
    const right = render(<LookThumb snapshot={snap({ logoPosition: "right" })} testID="t" />);
    expect(byId(right, "t-header")[0].props.className).toContain("flex-row-reverse");
    const none = render(<LookThumb snapshot={snap({ logoMode: "none" })} testID="t" />);
    expect(byId(none, "t-logo")).toHaveLength(0);
  });
  it("the accent is a single style object (no array) and a bad hex falls back", () => {
    const r = render(<LookThumb snapshot={snap({ layout: "band", accentColor: "red;}" })} testID="t" />);
    const style = byId(r, "t-header")[0].props.style;
    expect(Array.isArray(style)).toBe(false);
    expect(JSON.stringify(style)).not.toContain("red");
  });
  it("is labelled as a sketch, not a PDF render", () => {
    const r = render(<LookThumb snapshot={snap()} testID="t" />);
    expect(host(r, "t").props.accessibilityLabel).toContain("assistant.look.thumbA11y");
  });
});

describe("LookPreviewCard", () => {
  const card: LookPreviewCardData = {
    type: "lookPreview",
    before: snap(),
    after: snap({ layout: "band", accentColor: "#112233" }),
    changes: [
      { field: "layout", from: "clean", to: "band" },
      { field: "accentColor", from: "#3F6BC4", to: "#112233" },
    ],
    proposed: { layout: "band" },
  };
  it("shows both thumbs, one row per change and the note; writes nothing", () => {
    const r = render(<LookPreviewCard card={card} />);
    expect(byId(r, "assistant-look-before").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-look-after").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-change-layout").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-change-accentColor").length).toBeGreaterThan(0);
    expect(json(r)).toContain("assistant.look.previewNote");
    expect(byId(r, "assistant-confirm-primary")).toHaveLength(0);
  });
  it("full preview calls the user-initiated handler with the proposed fields; failure shows an alert", async () => {
    const onFullPreview = jest.fn(async () => undefined);
    const r = render(<LookPreviewCard card={card} onFullPreview={onFullPreview} />);
    await act(async () => {
      await byId(r, "assistant-look-full-preview")[0].props.onPress();
    });
    expect(onFullPreview).toHaveBeenCalledWith({ layout: "band" });
    const failing = render(<LookPreviewCard card={card} onFullPreview={jest.fn(async () => Promise.reject(new Error("x")))} />);
    await act(async () => {
      await byId(failing, "assistant-look-full-preview")[0].props.onPress();
    });
    expect(json(failing)).toContain("assistant.look.fullPreviewFailed");
  });
});

describe("AttachmentChip", () => {
  it("ready: type and size, remove button 44 px on phones; read-only has none", () => {
    const r = render(<AttachmentChip state="ready" mime="image/png" size={86016} onRemove={jest.fn()} />);
    expect(json(r)).toContain("PNG · 84 KB");
    expect(byId(r, "assistant-attachment-remove")[0].props.className).toContain("phone:h-11");
    const ro = render(<AttachmentChip state="ready" mime="image/png" size={1024} />);
    expect(byId(ro, "assistant-attachment-remove")).toHaveLength(0);
  });
  it("uploading shows the progress copy; error is an alert with the translated code and err tones", () => {
    expect(json(render(<AttachmentChip state="uploading" />))).toContain("settings.pdfScreen.logoUploading");
    const r = render(<AttachmentChip state="error" errorCode="unsafeSvg" onRemove={jest.fn()} />);
    expect(json(r)).toContain("settings.pdfScreen.logoErrors.unsafeSvg");
    expect(byId(r, "assistant-attachment-chip")[0].props.accessibilityRole).toBe("alert");
    expect(byId(r, "assistant-attachment-chip")[0].props.className).toContain("border-err-line");
  });
  it("an SVG is never inlined as an image", () => {
    const r = render(<AttachmentChip state="ready" mime="image/svg+xml" size={10} previewUri="data:image/svg+xml;base64,AAAA" />);
    expect(r.root.findAll((n) => n.props?.source?.uri)).toHaveLength(0);
  });
});

describe("LinkCard", () => {
  it("is just one secondary button to the settings route", () => {
    const onOpen = jest.fn();
    const r = render(<LinkCard card={{ type: "link", route: "/settings/api-keys", reason: "api_keys" }} onOpen={onOpen} />);
    act(() => byId(r, "assistant-link-open")[0].props.onPress());
    expect(onOpen).toHaveBeenCalledWith("/settings/api-keys");
  });
});

describe("ConfirmCard for settings actions", () => {
  const base = (action: ConfirmCardData["action"], summary: ConfirmCardData["summary"]): ConfirmCardData => ({
    type: "confirm",
    pendingId: "p9",
    action,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    summary,
  });
  const idle = (c: ConfirmCardData) => <ConfirmCard card={c} status="idle" onConfirm={jest.fn()} onCancel={jest.fn()} />;

  it("a look change shows the diff, no NAV line, and the issued-unchanged notice", () => {
    const r = render(idle(base("look", { changes: [{ field: "layout", from: "clean", to: "band" }] })));
    expect(byId(r, "assistant-change-layout").length).toBeGreaterThan(0);
    expect(json(r)).not.toContain("assistant.confirm.nav");
    expect(json(r)).toContain("assistant.look.issuedUnchanged");
    expect(byId(r, "assistant-confirm-primary")[0].props.accessibilityLabel).toBe("assistant.confirm.primary.save");
    expect(byId(r, "assistant-confirm-primary")[0].props.variant).toBe("primary");
  });

  it("a high-risk change gets the danger card, a warning line per risk and the danger button", () => {
    const r = render(
      idle(base("settings", { changes: [{ field: "bankAccount", from: "11111111-22222222", to: "33333333-44444444" }], risks: ["bankAccount"] })),
    );
    expect(byId(r, "assistant-confirm-card-p9")[0].props.className).toContain("border-err-line");
    expect(byId(r, "assistant-risk-bankAccount").length).toBeGreaterThan(0);
    expect(json(r)).toContain("assistant.risk.bankAccount");
    expect(byId(r, "assistant-confirm-primary")[0].props.variant).toBe("dangerSolid");
  });

  it("logo with an SVG shows the text-to-curves hint, not a monogram warning", () => {
    const r = render(idle(base("logo", { attachment: { id: "a", mime: "image/svg+xml", size: 2048, svg: true } })));
    expect(json(r)).toContain("settings.pdfScreen.logoSvgNote");
    expect(json(r)).toContain("SVG · 2 KB");
  });

  it("a partner shows only the fields that will be saved and the registry result", () => {
    const r = render(
      idle(base("partner", { fields: [{ field: "name", value: "Nagy Kft." }, { field: "taxNumber", value: "12345678-1-42" }], registry: { status: "mismatch", officialName: "Nagy és Társa Kft." } })),
    );
    expect(json(r)).toContain("Nagy Kft.");
    expect(json(r)).toContain("Nagy és Társa Kft.");
    expect(json(r)).toContain("assistant.partner.registry.mismatch");
    expect(json(r)).not.toContain("assistant.fields.address");
  });

  it("done text uses the changed count; a logo whose mode did not switch says so", () => {
    const done = render(
      <ConfirmCard card={base("settings", { changes: [{ field: "defaultNote", from: null, to: "x" }] })} status="done" result={{ changed: 2 }} onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(json(done)).toMatch(/count\\":2/);
    const kept = render(
      <ConfirmCard card={base("logo", { attachment: { id: "a", mime: "image/png", size: 1, svg: false } })} status="done" result={{ logoSaved: true, modeChanged: false }} onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(json(kept)).toContain("assistant.confirm.done.logoModeKept");
  });
});
