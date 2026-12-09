// A dictation survives docking / undocking (the composer remounts) and ends on a real close.
// Real composer + real web dictation hook; only MediaRecorder, getUserMedia and the route are mocked.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";
import { DictationProvider } from "@/components/assistant/DictationProvider.web";
import { KeptStateProvider, type KeptStore } from "@/components/assistant/KeptState";
import { apiFetch } from "@/lib/api/client";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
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
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});
jest.mock("@/hooks/useDictation", () => jest.requireActual("@/hooks/useDictation.web"));
jest.mock("@/lib/api/client", () => ({ ...jest.requireActual("@/lib/api/client"), apiFetch: jest.fn() }));
const mockApiFetch = apiFetch as jest.Mock;

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = () => true;
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  stopCalls = 0;
  constructor(_s: unknown, o: { mimeType?: string }) {
    this.mimeType = o.mimeType ?? "";
    FakeRecorder.instances.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.stopCalls += 1;
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(1000)], { type: this.mimeType }) });
    this.onstop?.();
  }
}
const track = { stop: jest.fn() };
const g = globalThis as unknown as Record<string, unknown>;
const savedNavigator = g.navigator;

// The harness mirrors AssistantHost: provider above a slot A (dialog) / slot B (dock).
let setDocked!: (v: boolean) => void;
let setOpen!: (v: boolean) => void;
let setChat!: (v: string) => void;
function Harness({ store }: { store: KeptStore }) {
  const [docked, d] = React.useState(false);
  const [open, o] = React.useState(true);
  setDocked = d;
  setOpen = o;
  const [chat, c] = React.useState("a");
  setChat = c;
  const composer = <AssistantComposer onSend={jest.fn()} sending={false} />;
  return (
    <KeptStateProvider store={store}>
      <DictationProvider active={open} sessionKey={chat}>
        {open && !docked ? <>{composer}</> : null}
        {open && docked ? <React.Fragment key="dock">{composer}</React.Fragment> : null}
      </DictationProvider>
    </KeptStateProvider>
  );
}

let r!: TestRenderer.ReactTestRenderer;
const byId = (id: string) => r.root.findAllByProps({ testID: id });
const flush = () => act(async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  FakeRecorder.instances = [];
  track.stop.mockClear();
  mockApiFetch.mockReset().mockResolvedValue({ text: "csinálj egy számlát" });
  g.MediaRecorder = FakeRecorder;
  g.navigator = { ...(savedNavigator as object), mediaDevices: { getUserMedia: jest.fn().mockResolvedValue({ getTracks: () => [track] }) } };
  act(() => {
    r = TestRenderer.create(<Harness store={new Map()} />);
  });
});
afterEach(() => {
  act(() => r.unmount());
  jest.useRealTimers();
  delete g.MediaRecorder;
  g.navigator = savedNavigator;
});

async function startRecording() {
  await act(async () => {
    await byId("assistant-mic")[0].props.onPress();
  });
  act(() => void jest.advanceTimersByTime(3_000));
}

describe("dictation across the dock toggle", () => {
  it("keeps recording through a toggle: same recorder, never stopped", async () => {
    await startRecording();
    expect(byId("assistant-dictation-listening").length).toBeGreaterThan(0);
    act(() => setDocked(true));
    act(() => setDocked(false));
    expect(FakeRecorder.instances).toHaveLength(1);
    expect(FakeRecorder.instances[0].stopCalls).toBe(0);
    expect(FakeRecorder.instances[0].state).toBe("recording");
    expect(track.stop).not.toHaveBeenCalled();
    expect(byId("assistant-dictation-listening").length).toBeGreaterThan(0);
  });

  it("stop after the toggle: the transcript lands in the input and is not sent", async () => {
    await startRecording();
    act(() => setDocked(true));
    act(() => byId("assistant-mic")[0].props.onPress());
    await flush();
    expect(byId("assistant-input")[0].props.value).toBe("csinálj egy számlát");
    expect(mockApiFetch.mock.calls.every(([p]) => String(p).startsWith("/api/assistant/transcribe"))).toBe(true);
  });

  it("toggle while transcribing: the transcript still lands", async () => {
    let resolve!: (v: { text: string }) => void;
    mockApiFetch.mockReturnValueOnce(new Promise((res) => (resolve = res)));
    await startRecording();
    act(() => byId("assistant-mic")[0].props.onPress());
    expect(byId("assistant-dictation-transcribing").length).toBeGreaterThan(0);
    act(() => setDocked(true));
    expect(byId("assistant-dictation-transcribing").length).toBeGreaterThan(0);
    await act(async () => {
      resolve({ text: "kész" });
    });
    await flush();
    expect(byId("assistant-input")[0].props.value).toBe("kész");
  });
});

describe("closing the assistant", () => {
  it("stops the recorder and the mic tracks and delivers nothing", async () => {
    await startRecording();
    act(() => setOpen(false));
    await flush();
    expect(FakeRecorder.instances[0].stopCalls).toBe(1);
    expect(track.stop).toHaveBeenCalled();
    expect(mockApiFetch).not.toHaveBeenCalled();
    act(() => setOpen(true));
    expect(byId("assistant-input")[0].props.value).toBe("");
  });

  it("discards an in-flight transcription", async () => {
    let resolve!: (v: { text: string }) => void;
    mockApiFetch.mockReturnValueOnce(new Promise((res) => (resolve = res)));
    await startRecording();
    act(() => byId("assistant-mic")[0].props.onPress());
    act(() => setOpen(false));
    await act(async () => {
      resolve({ text: "elveszett" });
    });
    await flush();
    act(() => setOpen(true));
    expect(byId("assistant-input")[0].props.value).toBe("");
    expect(byId("assistant-dictation-transcribing")).toHaveLength(0);
  });

  it("releases the microphone when the provider unmounts (sign-out)", async () => {
    await startRecording();
    act(() => r.unmount());
    expect(FakeRecorder.instances[0].stopCalls).toBe(1);
    expect(track.stop).toHaveBeenCalled();
    act(() => {
      r = TestRenderer.create(<React.Fragment />);
    });
  });
});

describe("start races and conversation switches", () => {
  const gum = () => (g.navigator as { mediaDevices: { getUserMedia: jest.Mock } }).mediaDevices.getUserMedia;

  it("closing while the permission prompt is pending releases the mic and never records", async () => {
    let grant!: (s: unknown) => void;
    gum().mockReturnValueOnce(new Promise((res) => (grant = res)));
    act(() => void byId("assistant-mic")[0].props.onPress());
    act(() => setOpen(false));
    await act(async () => {
      grant({ getTracks: () => [track] });
    });
    await flush();
    expect(track.stop).toHaveBeenCalled();
    expect(FakeRecorder.instances).toHaveLength(0);
    act(() => setOpen(true));
    expect(byId("assistant-dictation-listening")).toHaveLength(0);
  });

  it("switching conversation ends the recording and delivers nothing to the other draft", async () => {
    await startRecording();
    act(() => setChat("b"));
    await flush();
    expect(FakeRecorder.instances[0].stopCalls).toBe(1);
    expect(track.stop).toHaveBeenCalled();
    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(byId("assistant-dictation-listening")).toHaveLength(0);
    expect(byId("assistant-input")[0].props.value).toBe("");
  });

  it("switching conversation during transcription drops the transcript", async () => {
    let resolve!: (v: { text: string }) => void;
    mockApiFetch.mockReturnValueOnce(new Promise((res) => (resolve = res)));
    await startRecording();
    act(() => byId("assistant-mic")[0].props.onPress());
    act(() => setChat("b"));
    await act(async () => {
      resolve({ text: "az A beszélgetésé" });
    });
    await flush();
    expect(byId("assistant-input")[0].props.value).toBe("");
  });

  it("closing clears a denied banner", async () => {
    gum().mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    await act(async () => {
      await byId("assistant-mic")[0].props.onPress();
    });
    expect(byId("assistant-dictation-notice").length).toBeGreaterThan(0);
    act(() => setOpen(false));
    act(() => setOpen(true));
    expect(byId("assistant-dictation-notice")).toHaveLength(0);
  });
});
