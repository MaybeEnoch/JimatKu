import { afterAll, describe, expect, it } from "vitest";
import http from "node:http";

/**
 * Review finding 7: callIlmu used to clear its abort timer as soon as fetch() returned
 * headers, so a provider that sent headers and then stalled the body could hang a
 * request (and hold a receipt extraction worker) forever. The deadline must cover the
 * whole exchange: headers, body, validation and repair calls.
 *
 * No static imports of source modules above: env.ts would load before the base URL is
 * pointed at the stalling server (same pattern as demo.unreachable.test.ts).
 */

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.write('{"choices":'); // headers + a partial body, then stall forever
});

const started = new Promise<number>((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
});

// The client reads the key and base URL when config/env.ts loads, so set both first.
process.env.ILMU_API_KEY = "sk-test-not-a-real-key";
const port = await started;
process.env.ILMU_BASE_URL = `http://127.0.0.1:${port}`;

const { chatJson, IlmuError } = await import("../src/ai/ilmuClient.js");

describe("review finding 7: stalled response body", () => {
  it("a provider that sends headers but stalls the body still times out", async () => {
    const t0 = Date.now();
    const err = await chatJson({ model: "m", system: "s", user: "u", timeoutMs: 300 }, (raw) => raw).catch((e) => e);
    const elapsed = Date.now() - t0;
    expect(err).toBeInstanceOf(IlmuError);
    expect(err.code).toBe("ai_timeout");
    // The deadline bounded the whole exchange, not just the headers.
    expect(elapsed).toBeLessThan(5000);
  }, 20000);

  afterAll(() => {
    server.close();
    server.closeAllConnections();
    delete process.env.ILMU_API_KEY;
  });
});
