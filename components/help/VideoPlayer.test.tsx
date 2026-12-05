jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k}${JSON.stringify(o)}` : k), i18n: { language: "hu" } }),
}));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ muted: "#666", faint: "#999", primary: "#36c" }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: (_t, name) => (props: object) => <View testID={`icon-${String(name)}`} {...props} /> });
});
for (const m of ["box", "pressable", "text", "heading", "button", "hstack", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { VideoPlayer } from "@/components/help/VideoPlayer";
import { byTestID, json, press, render } from "@/components/help/test-helpers";
import { getHelpVideo } from "@/lib/help";

const video = getHelpVideo("szamla-kiallitasa")!;

describe("VideoPlayer — placeholder mode (videoUrl null)", () => {
  it("shows the Hamarosan poster, the title, the planned length and the jump-to-steps button", () => {
    const onJump = jest.fn();
    const tree = render(<VideoPlayer video={video} locale="hu" onJumpToSteps={onJump} />);
    const text = json(tree);
    expect(text).toContain("help.comingSoon");
    expect(text).toContain("Számla kiállítása");
    expect(text).toContain('help.plannedLength{\\"duration\\":\\"4:10\\"}');
    expect(byTestID(tree, "help-poster")).not.toHaveLength(0);
    press(tree, "help-jump-to-steps");
    expect(onJump).toHaveBeenCalled();
  });

  it("renders nothing that looks playable: no play button, no scrubber, no video surface", () => {
    const tree = render(<VideoPlayer video={video} locale="hu" onJumpToSteps={() => {}} />);
    const text = json(tree).toLowerCase();
    expect(text).not.toContain("icon-play");
    expect(text).not.toContain("scrubber");
    expect(byTestID(tree, "help-video-surface")).toHaveLength(0);
    const labelled = tree.root.findAll((n) => /play|lejátsz/i.test(String(n.props?.accessibilityLabel ?? "")));
    expect(labelled).toHaveLength(0);
    const roles = tree.root.findAll((n) => n.props?.role === "slider" || n.props?.accessibilityRole === "adjustable");
    expect(roles).toHaveLength(0);
  });
});

describe("VideoPlayer — a future videoUrl is the only switch", () => {
  it("renders the video surface when videoUrl is set", () => {
    const withUrl = { ...video, videoUrl: "https://video.example.test/v.mp4" };
    const tree = render(<VideoPlayer video={withUrl} locale="hu" onJumpToSteps={() => {}} />);
    expect(byTestID(tree, "help-video-surface")).not.toHaveLength(0);
    expect(byTestID(tree, "help-poster")).toHaveLength(0);
  });
});
