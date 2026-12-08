import TestRenderer, { act } from "react-test-renderer";
import { KeptStateProvider, type KeptStore } from "@/components/assistant/KeptState";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: "hu" },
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
jest.mock("@/components/ui/spinner", () => {
  const { View } = require("react-native");
  return { Spinner: View };
});
// Dictation is driven through a mocked hook; hooks/useDictation.test.tsx covers the recorder.
const mockDictation: { current: Record<string, unknown>; onText?: (text: string) => void; language?: string } = { current: {} };
jest.mock("@/hooks/useDictation", () => ({
  useDictation: (options: { onText: (text: string) => void; language?: string }) => {
    mockDictation.onText = options.onText;
    mockDictation.language = options.language;
    return mockDictation.current;
  },
}));
const mockMarkAutofocus = jest.fn();
jest.mock("@/lib/ui/focus-trap", () => ({ markAutofocus: (node: unknown) => mockMarkAutofocus(node) }));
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

function dictation(over: Record<string, unknown> = {}) {
  return {
    supported: true,
    state: "idle",
    error: undefined,
    elapsedMs: 0,
    level: 0,
    start: jest.fn(async () => {}),
    stop: jest.fn(),
    cancel: jest.fn(),
    dismiss: jest.fn(),
    ...over,
  };
}
beforeEach(() => {
  mockDictation.current = dictation({ supported: false });
});
const text = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());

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

    describe("across a remount (dock toggle)", () => {
      const tree = (store: KeptStore, k: string, props: ReturnType<typeof base>) => (
        <KeptStateProvider store={store}>
          <AssistantComposer key={k} onSend={jest.fn()} sending={false} keepPrefix="composer:0" {...props} />
        </KeptStateProvider>
      );

      it("keeps a ready attachment and the typed text", async () => {
        const store: KeptStore = new Map();
        const props = base();
        let r!: TestRenderer.ReactTestRenderer;
        act(() => {
          r = TestRenderer.create(tree(store, "a", props));
        });
        mounted.push(r);
        await act(async () => {
          await byId(r, "assistant-attach")[0].props.onPress();
        });
        type(r, "ez a logóm");
        act(() => r.update(tree(store, "b", props)));
        expect(byId(r, "assistant-input")[0].props.value).toBe("ez a logóm");
        expect(byId(r, "assistant-attachment-chip").length).toBeGreaterThan(0);
      });

      it("drops an upload that was still running in the old copy instead of spinning forever", async () => {
        const store: KeptStore = new Map();
        const props = base({ upload: jest.fn(() => new Promise(() => {})) });
        let r!: TestRenderer.ReactTestRenderer;
        act(() => {
          r = TestRenderer.create(tree(store, "a", props));
        });
        mounted.push(r);
        await act(async () => {
          void byId(r, "assistant-attach")[0].props.onPress();
        });
        expect(byId(r, "assistant-attachment-chip").length).toBeGreaterThan(0);
        act(() => r.update(tree(store, "b", props)));
        expect(byId(r, "assistant-attachment-chip")).toHaveLength(0);
        expect(byId(r, "assistant-attach")[0].props.isDisabled ?? false).toBe(false);
      });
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
  describe("dictation", () => {
    it("no mic button where recording is unsupported (native v1)", () => {
      expect(byId(render().r, "assistant-mic")).toHaveLength(0);
    });

    it("idle: a labelled 44 px mic button starts listening; disabled while sending or out of budget", () => {
      mockDictation.current = dictation();
      const { r } = render();
      const mic = byId(r, "assistant-mic")[0];
      expect(mic.props.accessibilityLabel).toBe("assistant.dictation.start");
      expect(mic.props.className).toContain("h-11 w-11");
      expect(mic.props.isDisabled).toBe(false);
      act(() => void mic.props.onPress());
      expect(mockDictation.current.start).toHaveBeenCalled();
      expect(byId(render({ sending: true }).r, "assistant-mic")[0].props.isDisabled).toBe(true);
      expect(byId(render({ budgetExhausted: true }).r, "assistant-mic")[0].props.isDisabled).toBe(true);
    });

    it("listening: timer, level bars, discard (X) and stop; send disabled; the privacy line is shown", () => {
      mockDictation.current = dictation({ state: "listening", elapsedMs: 7_200, level: 0.5 });
      const { r } = render();
      expect(byId(r, "assistant-dictation-listening").length).toBeGreaterThan(0);
      expect(text(r)).toContain("0:07 / 1:00");
      expect(byId(r, "assistant-dictation-level").length).toBeGreaterThan(0);
      expect(text(r)).toContain("assistant.dictation.privacy");
      expect(byId(r, "assistant-send")[0].props.isDisabled).toBe(true);
      expect(byId(r, "assistant-input")).toHaveLength(0);
      act(() => byId(r, "assistant-dictation-cancel")[0].props.onPress());
      expect(mockDictation.current.cancel).toHaveBeenCalled();
      const stop = byId(r, "assistant-mic")[0];
      expect(stop.props.accessibilityLabel).toBe("assistant.dictation.stop");
      act(() => void stop.props.onPress());
      expect(mockDictation.current.stop).toHaveBeenCalled();
    });

    it("transcribing: the field is locked and shows progress; mic and send are disabled", () => {
      mockDictation.current = dictation({ state: "transcribing" });
      const { r } = render();
      expect(byId(r, "assistant-dictation-transcribing").length).toBeGreaterThan(0);
      expect(byId(r, "assistant-input")[0].props.editable).toBe(false);
      expect(byId(r, "assistant-mic")[0].props.isDisabled).toBe(true);
      expect(byId(r, "assistant-send")[0].props.isDisabled).toBe(true);
    });

    it("the transcript lands in the input (appended) and is never sent by itself", () => {
      mockDictation.current = dictation();
      const { r, onSend } = render();
      type(r, "Szia,");
      act(() => mockDictation.onText!("csinálj egy számlát"));
      expect(byId(r, "assistant-input")[0].props.value).toBe("Szia, csinálj egy számlát");
      expect(onSend).not.toHaveBeenCalled();
      expect(text(r)).toContain("assistant.dictation.ready");
      act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
      expect(onSend).toHaveBeenCalledWith("Szia, csinálj egy számlát", undefined);
    });

    it("into an empty input the transcript stands alone, capped at 4000 characters", () => {
      mockDictation.current = dictation();
      const { r } = render();
      act(() => mockDictation.onText!("x".repeat(4100)));
      expect(byId(r, "assistant-input")[0].props.value).toHaveLength(4000);
    });

    it("passes the UI language to the hook", () => {
      mockDictation.current = dictation();
      render();
      expect(mockDictation.language).toBe("hu");
    });

    it("permission denied: warn notice, typing still works", () => {
      mockDictation.current = dictation({ state: "denied" });
      const { r, onSend } = render();
      expect(text(r)).toContain("assistant.dictation.denied");
      expect(byId(r, "assistant-dictation-notice")[0].props.accessibilityRole).toBe("alert");
      type(r, "szia");
      act(() => byId(r, "assistant-input")[0].props.onSubmitEditing());
      expect(onSend).toHaveBeenCalledWith("szia", undefined);
    });

    it.each(["failed", "tooShort", "noSpeech", "rateLimited", "budget", "unavailable"])("error %s: translated error notice, dismissable", (code) => {
      mockDictation.current = dictation({ state: "error", error: code });
      const { r } = render();
      expect(text(r)).toContain(`assistant.dictation.errors.${code}`);
      act(() => byId(r, "assistant-dictation-dismiss")[0].props.onPress());
      expect(mockDictation.current.dismiss).toHaveBeenCalled();
    });
  });

  describe("layout", () => {
    it("puts attach, input, mic and send in one bordered box, like the Főoldal composer", () => {
      mockDictation.current = dictation();
      const { r } = render({ attach: { supported: true, pick: jest.fn(), upload: jest.fn() } });
      const box = byId(r, "assistant-composer-box")[0];
      expect(box.props.className).toContain("border");
      expect(box.props.className).toContain("rounded-card");
      // The house 2 px focus ring sits on the box (the field inside is borderless).
      expect(box.props.className).toContain("web:focus-within:outline-2");
      for (const id of ["assistant-attach", "assistant-input", "assistant-mic", "assistant-send"]) {
        expect(box.findAllByProps({ testID: id }).length).toBeGreaterThan(0);
      }
      expect(byId(r, "assistant-attach")[0].props.variant).toBe("tertiary");
      expect(byId(r, "assistant-mic")[0].props.variant).toBe("tertiary");
    });

    it("marks the input as the dialog's first focus (Sheet's data-autofocus)", () => {
      mockMarkAutofocus.mockClear();
      const { r } = render();
      const input = byId(r, "assistant-input")[0];
      expect(mockMarkAutofocus).toHaveBeenCalled();
      expect(mockMarkAutofocus.mock.calls.some(([node]) => node === input.instance)).toBe(true);
    });
  });
});
