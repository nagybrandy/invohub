import { AssistantUnavailableError, chatCompletion, DEFAULT_OPENAI_MODEL } from "@/lib/assistant/openai-client";

function okResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

const completion = {
  choices: [{ message: { role: "assistant", content: "Szia" } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
};

describe("openai client wrapper", () => {
  it("refuses to call out without an API key (no request is made)", async () => {
    const fetcher = jest.fn();
    await expect(chatCompletion({ messages: [] }, { env: {}, fetcher })).rejects.toBeInstanceOf(
      AssistantUnavailableError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends store:false, the env model, a token cap and a bearer key", async () => {
    const fetcher = jest.fn().mockResolvedValue(okResponse(completion));
    const result = await chatCompletion(
      {
        messages: [{ role: "user", content: "hi" }],
        tools: [{ type: "function", function: { name: "t", description: "d", parameters: {} } }],
      },
      { env: { OPENAI_API_KEY: "test-key", OPENAI_MODEL: "m-test" }, fetcher },
    );
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(init.body);
    expect(body.store).toBe(false);
    expect(body.model).toBe("m-test");
    expect(body.max_completion_tokens).toBeGreaterThan(0);
    expect(body.tools).toHaveLength(1);
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(init.signal).toBeDefined();
    expect(result.message.content).toBe("Szia");
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5 });
  });

  it("defaults the model and omits tools when none are given", async () => {
    const fetcher = jest.fn().mockResolvedValue(okResponse(completion));
    await chatCompletion({ messages: [] }, { env: { OPENAI_API_KEY: "k" }, fetcher });
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.model).toBe(DEFAULT_OPENAI_MODEL);
    expect(body.tools).toBeUndefined();
  });

  it("does not leak the provider error body or the key on failure", async () => {
    const fetcher = jest.fn().mockResolvedValue({ ok: false, status: 429, text: async () => "secret-detail test-key" });
    const err = await chatCompletion({ messages: [] }, { env: { OPENAI_API_KEY: "test-key" }, fetcher }).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(String(err.message)).not.toContain("test-key");
    expect(String(err.message)).toContain("429");
  });

  it("turns an abort (timeout) into a clear error", async () => {
    const fetcher = jest.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await expect(
      chatCompletion({ messages: [] }, { env: { OPENAI_API_KEY: "k" }, fetcher, timeoutMs: 5 }),
    ).rejects.toThrow(/timed out/i);
  });
});
