import { afterEach, describe, expect, it, vi } from "vitest";

// The client reads the key when config/env.ts loads, so set it before any import.
vi.hoisted(() => {
  process.env.ILMU_API_KEY = "sk-test-not-a-real-key";
});

import { chatJson, IlmuError } from "../src/ai/ilmuClient.js";

const ok = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const base = { model: "ilmu-v3.1", system: "sys", user: "read this" };
const anyJson = (raw: unknown) => raw as Record<string, unknown>;

function mockFetch(...responses: (() => Response)[]) {
  const fn = vi.fn();
  for (const r of responses) fn.mockImplementationOnce(async () => r());
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ilmuClient.chatJson", () => {
  it("sends one image_url data URI per attachment", async () => {
    const fetch = mockFetch(() => ok('{"a":1}'));
    await chatJson(
      {
        ...base,
        attachments: [
          { mime: "application/pdf", data: Buffer.from("%PDF-1.7 test"), name: "a.pdf" },
          { mime: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]), name: "b.png" },
        ],
      },
      anyJson
    );
    const body = JSON.parse(fetch.mock.calls[0][1].body as string);
    const parts = body.messages[1].content as { type: string; image_url?: { url: string } }[];
    const images = parts.filter((p) => p.type === "image_url").map((p) => p.image_url!.url);
    expect(images).toHaveLength(2);
    expect(images[0].startsWith("data:application/pdf;base64,")).toBe(true);
    expect(images[1].startsWith("data:image/png;base64,")).toBe(true);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer sk-test-not-a-real-key");
  });

  it("retries a 429 after Retry-After", async () => {
    const fetch = mockFetch(
      () =>
        new Response(JSON.stringify({ error: { code: "rate_limit.exceeded" } }), {
          status: 429,
          headers: { "Retry-After": "1" },
        }),
      () => ok('{"a":2}')
    );
    const res = await chatJson(base, anyJson);
    expect(res.data).toEqual({ a: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 401 and maps it to ai_auth_failed", async () => {
    const fetch = mockFetch(() => new Response(JSON.stringify({ error: { code: "auth.invalid" } }), { status: 401 }));
    const err = await chatJson(base, anyJson).catch((e) => e);
    expect(err).toBeInstanceOf(IlmuError);
    expect(err.code).toBe("ai_auth_failed");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("maps ILMU's PDF page limit error to pdf_too_many_pages", async () => {
    mockFetch(() => new Response(JSON.stringify({ error: { code: "image.pdf_pages_exceeded" } }), { status: 413 }));
    const err = await chatJson(base, anyJson).catch((e) => e);
    expect(err.code).toBe("pdf_too_many_pages");
  });

  it("makes exactly one repair retry for invalid JSON", async () => {
    const fetch = mockFetch(() => ok("this is not json"), () => ok('{"fixed":true}'));
    const res = await chatJson(base, anyJson);
    expect(res.data).toEqual({ fixed: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    const repair = JSON.parse(fetch.mock.calls[1][1].body as string);
    expect(repair.messages.at(-1).content).toMatch(/not valid JSON/);

    const fetch2 = mockFetch(() => ok("nope"), () => ok("still nope"));
    const err = await chatJson(base, anyJson).catch((e) => e);
    expect(err.code).toBe("ai_invalid_output");
    expect(fetch2).toHaveBeenCalledTimes(2);
  });

  it("concatenates streamed SSE chunks", async () => {
    const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    const sse = chunk('{"benefits"') + chunk(':[{"id":') + chunk('"dental"}]}') + "data: [DONE]\n\n";
    const fetch = mockFetch(() => new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    const res = await chatJson({ ...base, stream: true }, anyJson);
    expect(res.data).toEqual({ benefits: [{ id: "dental" }] });
    expect(JSON.parse(fetch.mock.calls[0][1].body as string).stream).toBe(true);
  });
});
