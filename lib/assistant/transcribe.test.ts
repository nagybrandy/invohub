// lib/assistant/transcribe.ts: server-side speech-to-text for the assistant composer (plan §5).
import {
  DEFAULT_TRANSCRIBE_MODEL,
  TRANSCRIBE_MAX_BYTES,
  TRANSCRIPT_MAX_CHARS,
  normalizeAudioType,
  transcribeAudio,
  transcribeLanguage,
} from "@/lib/assistant/transcribe";
import { AssistantUnavailableError } from "@/lib/assistant/openai-client";

const AUDIO = new Uint8Array([1, 2, 3, 4]);
const ENV = { OPENAI_API_KEY: "sk-test-key-123" };

function okFetcher(json: unknown) {
  return jest.fn(async () => new Response(JSON.stringify(json), { status: 200 }));
}

describe("normalizeAudioType", () => {
  it("accepts the recorder types with or without codec parameters", () => {
    expect(normalizeAudioType("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(normalizeAudioType("Audio/MP4")).toBe("audio/mp4");
    expect(normalizeAudioType("audio/ogg; codecs=opus")).toBe("audio/ogg");
  });

  it("rejects everything else", () => {
    for (const t of [null, "", "application/json", "video/webm", "text/plain", "audio/x-evil", "image/png", "audio/aac"]) {
      expect(normalizeAudioType(t)).toBeNull();
    }
  });
});

describe("transcribeLanguage", () => {
  it("passes hu/en (incl. regional tags) and drops anything else", () => {
    expect(transcribeLanguage("hu")).toBe("hu");
    expect(transcribeLanguage("en-GB")).toBe("en");
    expect(transcribeLanguage("xx")).toBeUndefined();
    expect(transcribeLanguage(null)).toBeUndefined();
  });
});

describe("transcribeAudio", () => {
  it("throws AssistantUnavailableError without an API key and never calls the network", async () => {
    const fetcher = jest.fn();
    await expect(transcribeAudio({ audio: AUDIO, mime: "audio/webm" }, { env: {}, fetcher })).rejects.toBeInstanceOf(
      AssistantUnavailableError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("posts multipart audio to the transcription endpoint with the default model and language hint", async () => {
    const fetcher = okFetcher({ text: "Csinálj egy számlát", usage: { input_tokens: 40, output_tokens: 6 } });
    const result = await transcribeAudio({ audio: AUDIO, mime: "audio/webm", language: "hu" }, { env: ENV, fetcher });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test-key-123");
    // fetch sets the multipart boundary itself.
    expect((init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    const form = init.body as FormData;
    expect(form.get("model")).toBe(DEFAULT_TRANSCRIBE_MODEL);
    expect(form.get("language")).toBe("hu");
    expect(form.get("response_format")).toBe("json");
    const file = form.get("file") as File;
    expect(file.type).toBe("audio/webm");
    expect(file.name).toBe("audio.webm");
    expect(file.size).toBe(4);

    expect(result).toEqual({ text: "Csinálj egy számlát", usage: { promptTokens: 40, completionTokens: 6 } });
  });

  it("uses OPENAI_TRANSCRIBE_MODEL when set and omits an unknown language", async () => {
    const fetcher = okFetcher({ text: "x" });
    await transcribeAudio(
      { audio: AUDIO, mime: "audio/mp4", language: "xx" },
      { env: { ...ENV, OPENAI_TRANSCRIBE_MODEL: "gpt-4o-transcribe" }, fetcher },
    );
    const form = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get("model")).toBe("gpt-4o-transcribe");
    expect(form.get("language")).toBeNull();
    expect((form.get("file") as File).name).toBe("audio.mp4");
  });

  it("redacts secrets and cuts the text to the chat limit", async () => {
    const secret = await transcribeAudio(
      { audio: AUDIO, mime: "audio/webm" },
      { env: ENV, fetcher: okFetcher({ text: "a jelszavam: Titok123!" }) },
    );
    expect(secret.text).not.toContain("Titok123!");
    expect(secret.text).toContain("[redacted]");

    const long = await transcribeAudio(
      { audio: AUDIO, mime: "audio/webm" },
      { env: ENV, fetcher: okFetcher({ text: "a".repeat(TRANSCRIPT_MAX_CHARS + 500) }) },
    );
    expect(long.text).toHaveLength(TRANSCRIPT_MAX_CHARS);
  });

  it("trims whitespace and returns an empty string when the model heard nothing", async () => {
    const r = await transcribeAudio({ audio: AUDIO, mime: "audio/webm" }, { env: ENV, fetcher: okFetcher({ text: "   " }) });
    expect(r.text).toBe("");
  });

  it("estimates tokens from the text when the provider reports no usage, so the daily budget still counts", async () => {
    const r = await transcribeAudio({ audio: AUDIO, mime: "audio/webm" }, { env: ENV, fetcher: okFetcher({ text: "abcdefgh" }) });
    expect(r.usage.promptTokens + r.usage.completionTokens).toBeGreaterThan(0);
  });

  it("fails without echoing the provider body", async () => {
    const fetcher = jest.fn(async () => new Response("secret echo of the audio text", { status: 400 }));
    const err = await transcribeAudio({ audio: AUDIO, mime: "audio/webm" }, { env: ENV, fetcher }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("400");
    expect((err as Error).message).not.toContain("secret echo");
  });

  it("times out", async () => {
    const fetcher = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    );
    await expect(
      transcribeAudio({ audio: AUDIO, mime: "audio/webm" }, { env: ENV, fetcher, timeoutMs: 5 }),
    ).rejects.toThrow("timed out");
  });

  it("refuses oversized audio before calling the network", async () => {
    const fetcher = jest.fn();
    await expect(
      transcribeAudio({ audio: new Uint8Array(TRANSCRIBE_MAX_BYTES + 1), mime: "audio/webm" }, { env: ENV, fetcher }),
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
