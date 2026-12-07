import TestRenderer, { act } from "react-test-renderer";
import { Text } from "react-native";
import { MessageBubble } from "@/components/assistant/MessageBubble";

jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#1", muted: "#2" }) }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));

function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  return r;
}
const host = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id && typeof n.type === "string");
const allText = (r: TestRenderer.ReactTestRenderer) =>
  r.root
    .findAllByType(Text)
    .flatMap((n) => (Array.isArray(n.props.children) ? n.props.children : [n.props.children]))
    .filter((c) => typeof c === "string")
    .join("|");

describe("MessageBubble", () => {
  it("an assistant bubble renders bold, bullets and a numbered list", () => {
    const r = render(<MessageBubble role="assistant" text={"Összesen **3** számla:\n- Alfa\n- Béta\n\n1. első\n2. második"} />);
    const bold = host(r, "assistant-rich-bold");
    expect(bold).toHaveLength(1);
    expect(host(r, "assistant-rich-bullets")).toHaveLength(1);
    expect(host(r, "assistant-rich-numbered")).toHaveLength(1);
    const text = allText(r);
    expect(text).toContain("Alfa");
    expect(text).toContain("2.");
    expect(text).not.toContain("**");
  });

  it("bold keeps the body size (no 16 px default inside 14 px text)", () => {
    const r = render(<MessageBubble role="assistant" text="a **b** c" />);
    const bold = r.root.findAll((n) => n.props.testID === "assistant-rich-bold" && n.props.size !== undefined)[0];
    expect(bold.props.size).toBe("sm");
    expect(bold.props.className).toContain("text-sm");
  });

  it("links and HTML stay literal text and nothing is pressable", () => {
    const raw = "[x](https://evil.example) <img src=x onerror=alert(1)>";
    const r = render(<MessageBubble role="assistant" text={raw} />);
    expect(allText(r)).toContain(raw);
    expect(r.root.findAll((n) => typeof n.props.onPress === "function")).toHaveLength(0);
    expect(r.root.findAll((n) => n.props.href !== undefined)).toHaveLength(0);
  });

  it("a user bubble stays plain: markdown characters are shown as typed", () => {
    const r = render(<MessageBubble role="user" text={"**nem félkövér**\n- nem lista"} />);
    expect(host(r, "assistant-rich-bold")).toHaveLength(0);
    expect(allText(r)).toContain("**nem félkövér**\n- nem lista");
  });
});
