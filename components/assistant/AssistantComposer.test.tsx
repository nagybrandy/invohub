import TestRenderer, { act } from "react-test-renderer";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";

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
for (const m of ["box", "hstack", "text", "pressable", "vstack", "button"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const type = (r: TestRenderer.ReactTestRenderer, value: string) => act(() => byId(r, "assistant-input")[0].props.onChangeText(value));
const mounted: TestRenderer.ReactTestRenderer[] = [];

function render(props: Partial<React.ComponentProps<typeof AssistantComposer>> = {}) {
  const onSend = jest.fn();
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AssistantComposer onSend={onSend} sending={false} {...props} />);
  });
  mounted.push(r);
  return { r, onSend };
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));

describe("AssistantComposer", () => {
  it("sends the trimmed text on submit and clears the input; ignores blank input", () => {
    const { r, onSend } = render();
    type(r, "  szia  ");
    act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
    expect(onSend).toHaveBeenCalledWith("szia", undefined);
    expect(byId(r, "assistant-input")[0].props.value).toBe("");
    act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("send is a 44 px icon button with a label, disabled while empty or sending (F18)", () => {
    const { r } = render();
    const send = byId(r, "assistant-send")[0];
    expect(send.props.accessibilityLabel).toBe("assistant.send");
    expect(send.props.className).toContain("h-11 w-11");
    expect(send.props.isDisabled).toBe(true);
    type(r, "x");
    expect(byId(r, "assistant-send")[0].props.isDisabled).toBe(false);
    const busy = render({ sending: true });
    type(busy.r, "x");
    expect(byId(busy.r, "assistant-send")[0].props.isDisabled).toBe(true);
  });

  it("input: 44 px, first in focus order, maxLength 4000, labelled", () => {
    const { r } = render();
    const input = byId(r, "assistant-input")[0];
    expect(input.props.maxLength).toBe(4000);
    expect(input.props.accessibilityLabel).toBe("assistant.inputLabel");
    expect(input.props.dataSet).toEqual({ autofocus: "" });
  });

  it("shows the lock foot note", () => {
    expect(JSON.stringify(render().r.toJSON())).toContain("assistant.footNote");
  });

  it("budget exhausted: the input is disabled with the budget placeholder", () => {
    const { r } = render({ budgetExhausted: true });
    const input = byId(r, "assistant-input")[0];
    expect(input.props.editable).toBe(false);
    expect(input.props.placeholder).toBe("assistant.budgetPlaceholder");
  });

  describe("secrets never go through the chat", () => {
    it("blocks a message that carries a secret, keeps nothing sent, and offers the secure form", () => {
      const onSecure = jest.fn();
      const { r, onSend } = render({ onSecureFormRequest: onSecure });
      type(r, "a jelszó: Titok123!");
      act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
      expect(onSend).not.toHaveBeenCalled();
      expect(byId(r, "assistant-secret-blocked").length).toBeGreaterThan(0);
      act(() => byId(r, "assistant-secret-open-form")[0].props.onPress());
      expect(onSecure).toHaveBeenCalledWith("login_password");
      // The typed value is cleared from the field.
      expect(byId(r, "assistant-input")[0].props.value).toBe("");
    });
  });

  describe("logo attachment", () => {
    const base = (over = {}) => ({
      attach: {
        supported: true,
        pick: jest.fn(async () => "QUJD"),
        upload: jest.fn(async () => ({ id: "att1", mime: "image/png", size: 86016 })),
        ...over,
      },
    });

    it("the paperclip is hidden where the picker is unsupported", () => {
      const { r } = render({ attach: { ...base().attach, supported: false } });
      expect(byId(r, "assistant-attach")).toHaveLength(0);
    });

    it("picks, uploads and shows a ready chip; send passes the attachment and default text", async () => {
      const props = base();
      const { r, onSend } = render(props);
      expect(byId(r, "assistant-attach")[0].props.accessibilityLabel).toBe("assistant.attach.button");
      await act(async () => {
        await byId(r, "assistant-attach")[0].props.onPress();
      });
      expect(props.attach.upload).toHaveBeenCalledWith("QUJD");
      expect(byId(r, "assistant-attachment-chip").length).toBeGreaterThan(0);
      act(() => byId(r, "assistant-send")[0].props.onPress());
      expect(onSend).toHaveBeenCalledWith("assistant.attach.defaultMessage", { id: "att1", mime: "image/png", size: 86016 });
      expect(byId(r, "assistant-attachment-chip")).toHaveLength(0);
    });

    it("shows the translated error and keeps text sending possible; remove clears it", async () => {
      const err = Object.assign(new Error("x"), { code: "unsafeSvg" });
      const props = base({ upload: jest.fn(async () => Promise.reject(err)) });
      const { r, onSend } = render(props);
      await act(async () => {
        await byId(r, "assistant-attach")[0].props.onPress();
      });
      expect(JSON.stringify(r.toJSON())).toContain("settings.pdfScreen.logoErrors.unsafeSvg");
      type(r, "szia");
      act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
      expect(onSend).toHaveBeenCalledWith("szia", undefined);
      act(() => byId(r, "assistant-attachment-remove")[0].props.onPress());
      expect(byId(r, "assistant-attachment-chip")).toHaveLength(0);
    });

    it("a file over 500 KB is refused client-side without a request", async () => {
      const props = base({ pick: jest.fn(async () => "A".repeat(700_000)) });
      const { r } = render(props);
      await act(async () => {
        await byId(r, "assistant-attach")[0].props.onPress();
      });
      expect(props.attach.upload).not.toHaveBeenCalled();
      expect(JSON.stringify(r.toJSON())).toContain("settings.pdfScreen.logoErrors.tooLarge");
    });
  });

  it("a secret-looking text handed over from the top-bar field is not sent: it shows the warning and secure-form offer, text stays in the field", () => {
    const { r, onSend } = render({ seedText: "a jelszavam: hunter2hunter2" });
    expect(onSend).not.toHaveBeenCalled();
    expect(byId(r, "assistant-secret-blocked").length).toBeGreaterThan(0);
    expect(byId(r, "assistant-input")[0].props.value).toBe("a jelszavam: hunter2hunter2");
  });
});
