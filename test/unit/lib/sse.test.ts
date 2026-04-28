import { describe, it, expect } from "vitest";
import { createSSEStream } from "../../../src/lib/sse";

async function readStream(stream: ReadableStream): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let result = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

function parseSSEEvents(raw: string): string[] {
  return raw
    .split("\n\n")
    .filter((s) => s.trim().length > 0)
    .map((s) => s.replace(/^data: /, ""));
}

describe("SSE stream", () => {
  it("produces valid SSE events for each word", async () => {
    const stream = createSSEStream({
      messageId: "msg_test",
      model: "dynamic/fast",
      content: "Hello world",
      promptTokens: 5,
      completionTokens: 3,
      cost: 0.00001,
    });

    const raw = await readStream(stream);
    const events = parseSSEEvents(raw);

    // 2 words + 1 final + 1 [DONE] = 4 events
    expect(events.length).toBe(4);

    // First word event
    const first = JSON.parse(events[0]);
    expect(first.id).toBe("msg_test");
    expect(first.object).toBe("chat.completion.chunk");
    expect(first.model).toBe("dynamic/fast");
    expect(first.choices[0].delta.content).toBe("Hello");
    expect(first.choices[0].finish_reason).toBeNull();

    // Second word event
    const second = JSON.parse(events[1]);
    expect(second.choices[0].delta.content).toBe(" world");

    // Final event
    const final = JSON.parse(events[2]);
    expect(final.choices[0].finish_reason).toBe("stop");
    expect(final.choices[0].delta).toEqual({});
    expect(final.usage).toEqual({
      prompt_tokens: 5,
      completion_tokens: 3,
      total_tokens: 8,
    });
    expect(final.cost).toBe(0.00001);

    // Done sentinel
    expect(events[3]).toBe("[DONE]");
  });

  it("handles single word content", async () => {
    const stream = createSSEStream({
      messageId: "msg_single",
      model: "dynamic/normal",
      content: "Hello",
      promptTokens: 1,
      completionTokens: 1,
      cost: 0,
    });

    const raw = await readStream(stream);
    const events = parseSSEEvents(raw);

    // 1 word + 1 final + 1 [DONE] = 3 events
    expect(events.length).toBe(3);
    const first = JSON.parse(events[0]);
    expect(first.choices[0].delta.content).toBe("Hello");
  });
});
