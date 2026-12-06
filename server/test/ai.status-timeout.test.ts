import { afterAll, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

process.env.ILMU_API_KEY = "status-test-key";
const { aiRouter } = await import("../src/routes/ai.js");
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.ILMU_API_KEY;
});

it("times out a stalled models body, then recovers after the reachability cache expires", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  let observedSignal: AbortSignal | undefined;
  let started!: () => void;
  const fetched = new Promise<void>((resolve) => { started = resolve; });
  const fetchMock = vi.fn(async (_url, init) => {
    observedSignal = init.signal;
    started();
    return new Response(new ReadableStream({
      start(controller) {
        init.signal.addEventListener("abort", () => controller.error(new Error("aborted")));
      },
    }));
  });
  vi.stubGlobal("fetch", fetchMock);
  const app = express();
  app.use("/api/ai", aiRouter);
  const pending = request(app).get("/api/ai/status").then((r) => r);
  await fetched;
  await vi.advanceTimersByTimeAsync(5000);
  expect(observedSignal!.aborted).toBe(true);
  const timedOut = await pending;
  expect(timedOut.status).toBe(200);
  expect(timedOut.body).toMatchObject({ configured: true, reachable: false, availableModels: [] });
  expect(vi.getTimerCount()).toBe(0);

  await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "test-model" }] })));
  const recovered = await request(app).get("/api/ai/status");
  expect(recovered.status).toBe(200);
  expect(recovered.body).toMatchObject({ reachable: true, availableModels: ["test-model"] });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
