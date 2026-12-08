// hooks/useDictation.web.ts: MediaRecorder-based dictation (plan 2026-12-07 §5), with a mocked
// recorder, microphone and transcription route. hooks/useDictation.ts is the native stub.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useDictation } from "@/hooks/useDictation.web";
import { useDictation as useNativeDictation } from "@/hooks/useDictation";
import { ApiError, apiFetch } from "@/lib/api/client";
import type { Dictation, DictationOptions } from "@/lib/assistant/dictation";

jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: jest.fn(),
}));
const mockApiFetch = apiFetch as jest.Mock;

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = jest.fn((t: string) => t.startsWith("audio/webm"));
  /** Real browsers fire onstop asynchronously. */
  static asyncStop = false;
  static throwOnStart = false;
  onerror: (() => void) | null = null;
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  options: { mimeType?: string; audioBitsPerSecond?: number };
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: unknown, options: { mimeType?: string; audioBitsPerSecond?: number }) {
    this.options = options;
    this.mimeType = options.mimeType ?? "";
    FakeRecorder.instances.push(this);
  }
  start() {
    if (FakeRecorder.throwOnStart) throw new Error("start failed");
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    const fire = () => {
      this.ondataavailable?.({ data: new Blob([new Uint8Array(1000)], { type: this.mimeType }) });
      this.onstop?.();
    };
    if (FakeRecorder.asyncStop) setTimeout(fire, 0);
    else fire();
  }
}

const track = { stop: jest.fn() };
const stream = { getTracks: () => [track] };
const getUserMedia = jest.fn();
const g = globalThis as unknown as Record<string, unknown>;
const savedNavigator = g.navigator;

function installBrowser() {
  g.MediaRecorder = FakeRecorder;
  g.navigator = { ...(savedNavigator as object), mediaDevices: { getUserMedia } };
}

const mounted: TestRenderer.ReactTestRenderer[] = [];
function renderHook(opts: Partial<DictationOptions> = {}) {
  const onText = jest.fn();
  const ref: { current: Dictation | null } = { current: null };
  function Host() {
    ref.current = useDictation({ language: "hu", onText, ...opts });
    return null;
  }
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<Host />);
  });
  mounted.push(r);
  return { ref, onText, r };
}

const flush = () => act(async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  FakeRecorder.instances = [];
  FakeRecorder.asyncStop = false;
  FakeRecorder.throwOnStart = false;
  track.stop.mockClear();
  getUserMedia.mockReset().mockResolvedValue(stream);
  mockApiFetch.mockReset().mockResolvedValue({ text: "Csinálj egy számlát" });
  installBrowser();
});
afterEach(() => {
  act(() => void mounted.splice(0).forEach((m) => m.unmount()));
  jest.useRealTimers();
  delete g.MediaRecorder;
  delete g.AudioContext;
  g.navigator = savedNavigator;
});

async function startRecording(ref: { current: Dictation | null }) {
  await act(async () => {
    await ref.current!.start();
  });
}

describe("useDictation (web)", () => {
  it("is unsupported without MediaRecorder or getUserMedia, and on native", () => {
    delete g.MediaRecorder;
    expect(renderHook().ref.current!.supported).toBe(false);
    installBrowser();
    g.navigator = { ...(savedNavigator as object) };
    expect(renderHook().ref.current!.supported).toBe(false);
    installBrowser();
    FakeRecorder.isTypeSupported.mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValueOnce(false);
    expect(renderHook().ref.current!.supported).toBe(false);

    let native: Dictation | null = null;
    function Native() {
      native = useNativeDictation({ onText: jest.fn() });
      return null;
    }
    act(() => void mounted.push(TestRenderer.create(<Native />)));
    expect(native!.supported).toBe(false);
  });

  it("start asks for the microphone and records webm/opus at a low bitrate", async () => {
    const { ref } = renderHook();
    expect(ref.current!.supported).toBe(true);
    await startRecording(ref);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(ref.current!.state).toBe("listening");
    expect(FakeRecorder.instances[0].options).toEqual({ mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 64_000 });
    expect(FakeRecorder.instances[0].state).toBe("recording");
  });

  it("counts elapsed time while listening", async () => {
    const { ref } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(7_000));
    expect(ref.current!.elapsedMs).toBeGreaterThanOrEqual(6_900);
  });

  it("stop uploads the audio, hands over the text and never sends anything itself", async () => {
    const { ref, onText } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(3_000));
    act(() => ref.current!.stop());
    expect(ref.current!.state).toBe("transcribing");
    await flush();

    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    const [path, init] = mockApiFetch.mock.calls[0];
    expect(path).toBe("/api/assistant/transcribe?lang=hu&durationMs=3000");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(Blob);
    expect(init.headers).toEqual({ "Content-Type": "audio/webm;codecs=opus" });
    expect(onText).toHaveBeenCalledWith("Csinálj egy számlát");
    expect(ref.current!.state).toBe("idle");
    expect(track.stop).toHaveBeenCalled();
    // Only the transcription route was called: nothing goes to chat.
    expect(mockApiFetch.mock.calls.every(([p]) => String(p).startsWith("/api/assistant/transcribe"))).toBe(true);
  });

  it("cancel (X) discards the recording without uploading", async () => {
    const { ref, onText } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(3_000));
    act(() => ref.current!.cancel());
    await flush();
    expect(ref.current!.state).toBe("idle");
    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalled();
  });

  it("stops by itself at 60 seconds and transcribes", async () => {
    const { ref, onText } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(60_100));
    await flush();
    expect(FakeRecorder.instances[0].state).toBe("inactive");
    expect(mockApiFetch.mock.calls[0][0]).toBe("/api/assistant/transcribe?lang=hu&durationMs=60000");
    expect(onText).toHaveBeenCalled();
  });

  it("permission denied -> denied state, no recorder", async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    const { ref } = renderHook();
    await startRecording(ref);
    expect(ref.current!.state).toBe("denied");
    expect(FakeRecorder.instances).toHaveLength(0);
    act(() => ref.current!.dismiss());
    expect(ref.current!.state).toBe("idle");
  });

  it("no microphone -> error failed", async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error("none"), { name: "NotFoundError" }));
    const { ref } = renderHook();
    await startRecording(ref);
    expect(ref.current!.state).toBe("error");
    expect(ref.current!.error).toBe("failed");
  });

  it("a recording under the minimum length is too short and not uploaded", async () => {
    const { ref } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(300));
    act(() => ref.current!.stop());
    await flush();
    expect(ref.current!.state).toBe("error");
    expect(ref.current!.error).toBe("tooShort");
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it("an empty transcript is noSpeech; a 429 is rateLimited; other failures are failed", async () => {
    for (const [reply, code] of [
      [() => Promise.resolve({ text: "  " }), "noSpeech"],
      [() => Promise.reject(new ApiError("x", 429, "rate_limited")), "rateLimited"],
      [() => Promise.reject(new ApiError("x", 502, "failed")), "failed"],
    ] as const) {
      mockApiFetch.mockReset().mockImplementation(reply);
      const { ref, onText } = renderHook();
      await startRecording(ref);
      act(() => void jest.advanceTimersByTime(2_000));
      act(() => ref.current!.stop());
      await flush();
      expect(ref.current!.state).toBe("error");
      expect(ref.current!.error).toBe(code);
      expect(onText).not.toHaveBeenCalled();
    }
  });

  it("can record again after an error", async () => {
    const { ref } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(100));
    act(() => ref.current!.stop());
    await flush();
    expect(ref.current!.state).toBe("error");
    await startRecording(ref);
    expect(ref.current!.state).toBe("listening");
    expect(ref.current!.error).toBeUndefined();
  });

  it("unmounting while listening releases the microphone and uploads nothing", async () => {
    const { ref, r } = renderHook();
    await startRecording(ref);
    act(() => r.unmount());
    mounted.splice(mounted.indexOf(r), 1);
    await flush();
    expect(track.stop).toHaveBeenCalled();
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it("a transcript that arrives after unmount is dropped", async () => {
    let resolve!: (v: unknown) => void;
    mockApiFetch.mockReturnValue(new Promise((r) => (resolve = r)));
    const { ref, r, onText } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(2_000));
    act(() => ref.current!.stop());
    act(() => r.unmount());
    mounted.splice(mounted.indexOf(r), 1);
    await act(async () => resolve({ text: "late" }));
    expect(onText).not.toHaveBeenCalled();
  });

  it("reports an input level when the Web Audio API is there", async () => {
    const close = jest.fn(async () => {});
    g.AudioContext = jest.fn(() => ({
      createMediaStreamSource: () => ({ connect: jest.fn(), disconnect: jest.fn() }),
      createAnalyser: () => ({
        fftSize: 0,
        getByteTimeDomainData: (arr: Uint8Array) => arr.fill(200),
      }),
      close,
    }));
    const { ref } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(200));
    expect(ref.current!.level).toBeGreaterThan(0);
    act(() => ref.current!.cancel());
    expect(close).toHaveBeenCalled();
  });
  it("an asynchronous onstop (real browsers) still transcribes once", async () => {
    FakeRecorder.asyncStop = true;
    const { ref, onText } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(2_000));
    act(() => ref.current!.stop());
    expect(ref.current!.state).toBe("transcribing");
    act(() => void jest.advanceTimersByTime(1));
    await flush();
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    expect(onText).toHaveBeenCalledTimes(1);
    expect(ref.current!.state).toBe("idle");
  });

  it("a recorder that stops by itself (mic unplugged) settles and can record again", async () => {
    const { ref, onText } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(2_000));
    act(() => FakeRecorder.instances[0].stop());
    await flush();
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    expect(onText).toHaveBeenCalled();
    expect(ref.current!.state).toBe("idle");
    expect(track.stop).toHaveBeenCalled();
    // No stale session: the 60 s timer does nothing and a new recording starts.
    act(() => void jest.advanceTimersByTime(60_000));
    await flush();
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    await startRecording(ref);
    expect(ref.current!.state).toBe("listening");
  });

  it("a recorder error releases the mic and shows failed", async () => {
    const { ref } = renderHook();
    await startRecording(ref);
    act(() => FakeRecorder.instances[0].onerror!());
    expect(ref.current!.state).toBe("error");
    expect(ref.current!.error).toBe("failed");
    expect(track.stop).toHaveBeenCalled();
    await startRecording(ref);
    expect(ref.current!.state).toBe("listening");
  });

  it("a recorder that cannot start releases the mic and shows failed", async () => {
    FakeRecorder.throwOnStart = true;
    const { ref } = renderHook();
    await startRecording(ref);
    expect(ref.current!.state).toBe("error");
    expect(track.stop).toHaveBeenCalled();
  });

  it("start does nothing while a transcript is in flight", async () => {
    mockApiFetch.mockReturnValue(new Promise(() => {}));
    const { ref } = renderHook();
    await startRecording(ref);
    act(() => void jest.advanceTimersByTime(2_000));
    act(() => ref.current!.stop());
    await flush();
    await startRecording(ref);
    expect(ref.current!.state).toBe("transcribing");
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});
