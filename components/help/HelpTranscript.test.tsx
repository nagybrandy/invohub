jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k}${JSON.stringify(o)}` : k), i18n: { language: "hu" } }),
}));
for (const m of ["box", "pressable", "text", "heading", "hstack", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { HelpChapters } from "@/components/help/HelpChapters";
import { HelpTranscript } from "@/components/help/HelpTranscript";
import { byTestID, press, render } from "@/components/help/test-helpers";
import { getHelpVideo } from "@/lib/help";

const video = getHelpVideo("szamla-kiallitasa")!;

describe("HelpTranscript", () => {
  it("marks the cue at or before t=65 (the 1:05 cue) aria-current", () => {
    const tree = render(<HelpTranscript video={video} locale="hu" currentSeconds={65} query="" onSeek={() => {}} />);
    const current = tree.root.findAll((n) => n.props?.["aria-current"] === "true");
    expect(new Set(current.map((n) => n.props.testID))).toEqual(new Set(["help-cue-65"]));
  });

  it("marks nothing without a timestamp", () => {
    const tree = render(<HelpTranscript video={video} locale="hu" query="" onSeek={() => {}} />);
    expect(tree.root.findAll((n) => n.props?.["aria-current"] === "true")).toHaveLength(0);
  });

  it("highlights the query accent-insensitively and keeps the original text", () => {
    const tree = render(<HelpTranscript video={video} locale="hu" query="sztorno" onSeek={() => {}} />);
    const marks = tree.root.findAll((n) => n.props?.testID === "help-highlight");
    expect(marks.length).toBeGreaterThan(0);
    const texts = marks.map((m) => String(m.props.children).toLowerCase());
    expect(texts).toContain("sztornó");
  });

  it("seeks through the timestamp button", () => {
    const onSeek = jest.fn();
    const tree = render(<HelpTranscript video={video} locale="hu" query="" onSeek={onSeek} />);
    press(tree, "help-cue-button-65");
    expect(onSeek).toHaveBeenCalledWith(65);
  });
});

describe("HelpChapters", () => {
  it("renders the outline without an active chip in placeholder mode, and selects the chapter of t when given", () => {
    const plain = render(<HelpChapters video={video} locale="hu" outline onSelect={() => {}} />);
    expect(plain.root.findAll((n) => n.props?.accessibilityState?.selected === true)).toHaveLength(0);
    const deep = render(<HelpChapters video={video} locale="hu" outline activeSeconds={65} onSelect={() => {}} />);
    const selected = deep.root.findAll((n) => n.props?.accessibilityState?.selected === true);
    expect(new Set(selected.map((n) => n.props.testID))).toEqual(new Set(["help-chapter-65"]));
  });

  it("calls onSelect with the chapter start", () => {
    const onSelect = jest.fn();
    const tree = render(<HelpChapters video={video} locale="hu" outline onSelect={onSelect} />);
    expect(byTestID(tree, "help-chapter-20")).not.toHaveLength(0);
    press(tree, "help-chapter-20");
    expect(onSelect).toHaveBeenCalledWith(20);
  });
});
