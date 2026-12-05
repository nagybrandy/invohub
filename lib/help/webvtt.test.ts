import { toWebVtt } from "@/lib/help/webvtt";

const cues = [
  { startSeconds: 0, text: { hu: "Szia", en: "Hello" } },
  { startSeconds: 65, text: { hu: "Második" } },
];

describe("toWebVtt", () => {
  it("writes a WEBVTT header and mm:ss.000 cue times, last cue ending at the duration", () => {
    const vtt = toWebVtt(cues, "hu", 250);
    expect(vtt.startsWith("WEBVTT\n")).toBe(true);
    expect(vtt).toContain("00:00.000 --> 01:05.000\nSzia");
    expect(vtt).toContain("01:05.000 --> 04:10.000\nMásodik");
  });

  it("falls back to Hungarian where English is missing", () => {
    const vtt = toWebVtt(cues, "en", 250);
    expect(vtt).toContain("Hello");
    expect(vtt).toContain("Második");
  });
});
