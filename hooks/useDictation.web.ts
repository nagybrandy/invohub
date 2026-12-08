// hooks/useDictation.web.ts
// Composer dictation on web, including mobile browsers (plan 2026-12-07 §5): getUserMedia +
// MediaRecorder (webm/opus; Safari mp4/aac), an AnalyserNode for the level bars, and the
// server-side transcription route. Feature-detected: `supported` is false where any piece is
// missing and the mic button is then not rendered. The transcript goes to `onText` only; this hook
// never sends a chat message. The microphone is released on stop, cancel, error and unmount.
import * as React from "react";
import { apiFetch } from "@/lib/api/client";
import {
  DICTATION_BITS_PER_SECOND,
  DICTATION_MAX_MS,
  DICTATION_MIN_MS,
  dictationErrorOf,
  pickRecorderMime,
  type Dictation,
  type DictationError,
  type DictationOptions,
  type DictationState,
} from "@/lib/assistant/dictation";

type RecorderLike = {
  state: string;
  mimeType: string;
  start: () => void;
  stop: () => void;
  ondataavailable: ((e: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror?: (() => void) | null;
};
type RecorderCtor = (new (stream: MediaStream, options: { mimeType: string; audioBitsPerSecond: number }) => RecorderLike) & {
  isTypeSupported?: (type: string) => boolean;
};
type Meter = {
  ctx: { close?: () => Promise<void> | void; resume?: () => Promise<void> | void };
  source: { disconnect?: () => void };
  analyser: { getByteTimeDomainData: (arr: Uint8Array) => void };
  buf: Uint8Array;
};
type Session = {
  recorder: RecorderLike;
  stream: MediaStream;
  mime: string;
  chunks: Blob[];
  startedAt: number;
  durationMs: number;
  discard: boolean;
  finished: boolean;
  tick?: ReturnType<typeof setInterval>;
  autoStop?: ReturnType<typeof setTimeout>;
  meter?: Meter;
};

const g = globalThis as unknown as {
  MediaRecorder?: RecorderCtor;
  navigator?: { mediaDevices?: { getUserMedia?: (c: { audio: boolean }) => Promise<MediaStream> } };
  AudioContext?: new () => unknown;
  webkitAudioContext?: new () => unknown;
};

function recorderMime(): string | null {
  const Recorder = g.MediaRecorder;
  if (typeof Recorder !== "function") return null;
  if (typeof g.navigator?.mediaDevices?.getUserMedia !== "function") return null;
  const isTypeSupported = Recorder.isTypeSupported?.bind(Recorder);
  return isTypeSupported ? pickRecorderMime(isTypeSupported) : null;
}

const DENIED = new Set(["NotAllowedError", "SecurityError", "PermissionDeniedError"]);

function openMeter(stream: MediaStream): Meter | undefined {
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) return undefined;
  try {
    const ctx = new Ctor() as {
      createMediaStreamSource: (s: MediaStream) => { connect: (n: unknown) => void; disconnect?: () => void };
      createAnalyser: () => { fftSize: number; getByteTimeDomainData: (arr: Uint8Array) => void };
      close?: () => Promise<void> | void;
      resume?: () => Promise<void> | void;
    };
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    // Created after an await, so Safari may start it suspended.
    void Promise.resolve(ctx.resume?.()).catch(() => {});
    return { ctx, source, analyser, buf: new Uint8Array(256) };
  } catch {
    return undefined;
  }
}

function readLevel(meter: Meter): number {
  meter.analyser.getByteTimeDomainData(meter.buf);
  let sum = 0;
  for (const v of meter.buf) {
    const x = (v - 128) / 128;
    sum += x * x;
  }
  return Math.min(1, Math.sqrt(sum / meter.buf.length) * 3);
}

function release(s: Session) {
  if (s.tick) clearInterval(s.tick);
  if (s.autoStop) clearTimeout(s.autoStop);
  try {
    if (s.recorder.state !== "inactive") s.recorder.stop();
  } catch {
    // Already stopped.
  }
  for (const track of s.stream.getTracks()) track.stop();
  try {
    s.meter?.source.disconnect?.();
    void Promise.resolve(s.meter?.ctx.close?.()).catch(() => {});
  } catch {
    // Closing a closed context is harmless.
  }
}

/**
 * The whole recorder / state machine / transcribe request. Owned by the composer's useDictation
 * when there is no DictationProvider, otherwise by the provider (so a dock toggle, which remounts
 * the composer, does not stop it).
 */
export function useDictationController({ language, onText }: DictationOptions): Dictation {
  const [supported] = React.useState(() => recorderMime() !== null);
  const [state, setState] = React.useState<DictationState>("idle");
  const [error, setError] = React.useState<DictationError | undefined>(undefined);
  const [elapsedMs, setElapsedMs] = React.useState(0);
  const [level, setLevel] = React.useState(0);

  const session = React.useRef<Session | null>(null);
  const stateRef = React.useRef<DictationState>("idle");
  stateRef.current = state;
  const starting = React.useRef(false);
  const mounted = React.useRef(true);
  const onTextRef = React.useRef(onText);
  onTextRef.current = onText;
  const languageRef = React.useRef(language);
  languageRef.current = language;
  // Bumped by cancel(): a transcription that was already in flight then drops its result.
  const epoch = React.useRef(0);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const s = session.current;
      session.current = null;
      if (s) {
        s.discard = true;
        release(s);
      }
    };
  }, []);

  const fail = React.useCallback((code: DictationError) => {
    if (!mounted.current) return;
    setError(code);
    setState("error");
  }, []);

  const finish = React.useCallback(
    async (s: Session) => {
      if (s.finished || s.discard || !mounted.current) return;
      s.finished = true;
      const myEpoch = epoch.current;
      const blob = new Blob(s.chunks, { type: s.mime });
      if (s.durationMs < DICTATION_MIN_MS || blob.size === 0) return fail("tooShort");
      const params = new URLSearchParams();
      if (languageRef.current) params.set("lang", languageRef.current);
      params.set("durationMs", String(Math.round(s.durationMs)));
      try {
        const res = await apiFetch<{ text?: unknown }>(`/api/assistant/transcribe?${params.toString()}`, {
          method: "POST",
          body: blob,
          headers: { "Content-Type": s.mime },
        });
        if (!mounted.current || epoch.current !== myEpoch) return;
        const text = typeof res?.text === "string" ? res.text.trim() : "";
        if (!text) return fail("noSpeech");
        setState("idle");
        onTextRef.current(text);
      } catch (err) {
        if (epoch.current !== myEpoch) return;
        fail(dictationErrorOf(err));
      }
    },
    [fail],
  );

  const end = React.useCallback((discard: boolean) => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    s.discard = discard;
    s.durationMs = Math.min(Date.now() - s.startedAt, DICTATION_MAX_MS);
    setLevel(0);
    setState(discard ? "idle" : "transcribing");
    const wasRecording = s.recorder.state !== "inactive";
    // recorder.stop() flushes the last chunk and fires onstop -> finish(). A recorder that already
    // stopped by itself fires no second onstop, so finish here.
    release(s);
    if (!wasRecording && !discard) void finish(s);
  }, [finish]);

  const start = React.useCallback(async () => {
    if (!supported || session.current || starting.current || stateRef.current === "transcribing") return;
    const mime = recorderMime();
    const Recorder = g.MediaRecorder;
    const getUserMedia = g.navigator?.mediaDevices?.getUserMedia?.bind(g.navigator.mediaDevices);
    if (!mime || !Recorder || !getUserMedia) return fail("failed");

    starting.current = true;
    setError(undefined);
    const startEpoch = epoch.current;
    let stream: MediaStream;
    try {
      stream = await getUserMedia({ audio: true });
    } catch (err) {
      if (epoch.current === startEpoch) starting.current = false;
      if (!mounted.current || epoch.current !== startEpoch) return;
      if (DENIED.has((err as { name?: string })?.name ?? "")) {
        setState("denied");
        return;
      }
      return fail("failed");
    }
    if (epoch.current === startEpoch) starting.current = false;
    // Unmounted, or cancelled (assistant closed / another chat) while the permission prompt was open.
    if (!mounted.current || epoch.current !== startEpoch) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    let recorder: RecorderLike;
    try {
      recorder = new Recorder(stream, { mimeType: mime, audioBitsPerSecond: DICTATION_BITS_PER_SECOND });
    } catch {
      for (const track of stream.getTracks()) track.stop();
      return fail("failed");
    }

    const s: Session = {
      recorder,
      stream,
      mime: recorder.mimeType || mime,
      chunks: [],
      startedAt: Date.now(),
      durationMs: 0,
      discard: false,
      finished: false,
      meter: openMeter(stream),
    };
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) s.chunks.push(e.data);
    };
    recorder.onstop = () => {
      // The recorder can stop on its own (mic unplugged, permission revoked): settle like a stop.
      if (session.current === s) end(false);
      else void finish(s);
    };
    recorder.onerror = () => {
      if (session.current !== s) return;
      session.current = null;
      s.discard = true;
      release(s);
      setLevel(0);
      fail("failed");
    };
    s.tick = setInterval(() => {
      if (session.current !== s) return;
      setElapsedMs(Math.min(Date.now() - s.startedAt, DICTATION_MAX_MS));
      if (s.meter) setLevel(readLevel(s.meter));
    }, 100);
    s.autoStop = setTimeout(() => {
      if (session.current === s) end(false);
    }, DICTATION_MAX_MS);

    session.current = s;
    try {
      recorder.start();
    } catch {
      session.current = null;
      s.discard = true;
      release(s);
      return fail("failed");
    }
    setElapsedMs(0);
    setLevel(0);
    setState("listening");
  }, [supported, fail, finish, end]);

  const stop = React.useCallback(() => end(false), [end]);
  const cancel = React.useCallback(() => {
    epoch.current += 1;
    starting.current = false;
    if (!session.current && stateRef.current === "transcribing") setState("idle");
    end(true);
  }, [end]);
  const dismiss = React.useCallback(() => {
    setError(undefined);
    setState((prev) => (prev === "denied" || prev === "error" ? "idle" : prev));
  }, []);

  return { supported, state, error, elapsedMs, level, start, stop, cancel, dismiss };
}

// ---- Shared session (web): lives above the assistant's dock / dialog switch --------------------

export type SharedDictation = {
  dictation: Dictation;
  /** The composer registers where the transcript goes. A transcript that arrives while nobody is registered waits. */
  subscribe: (onText: (text: string) => void) => () => void;
};

export const DictationSessionContext = React.createContext<SharedDictation | null>(null);

export function useDictation(options: DictationOptions): Dictation {
  const shared = React.useContext(DictationSessionContext);
  // Always called (hooks order); idle and free when a shared session is in use.
  const local = useDictationController(options);
  const onTextRef = React.useRef(options.onText);
  onTextRef.current = options.onText;
  const subscribe = shared?.subscribe;
  React.useEffect(() => {
    if (!subscribe) return;
    return subscribe((text) => onTextRef.current(text));
  }, [subscribe]);
  return shared ? shared.dictation : local;
}
