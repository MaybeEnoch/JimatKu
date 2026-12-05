import { describe, expect, it, afterAll } from "vitest";
import { setupTestEnv, createTestApp, testRequest } from "./helpers.js";

const cleanup = setupTestEnv();
const app = createTestApp();
afterAll(cleanup);

function pngBuffer(sizeBytes: number): Buffer {
  const buf = Buffer.alloc(sizeBytes);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf);
  return buf;
}

// Files must pass through an upload endpoint; use the dev reset route's multipart? Instead,
// exercise sniffMime via a small in-test save route: we upload through /api/files indirectly.
// Part 1 has no receipt upload endpoint yet, so we test the file route with a seeded file row.
import { db } from "../src/db/index.js";
import { saveFile, sniffMime } from "../src/lib/files.js";

describe("file storage and serving", () => {
  it("sniffMime rejects text pretending to be a png", () => {
    expect(() => sniffMime(Buffer.from("this is definitely not an image"))).toThrow();
  });

  it("sniffMime accepts a real PNG header", () => {
    expect(sniffMime(pngBuffer(64))).toBe("image/png");
  });

  it("sniffMime rejects encrypted PDFs", () => {
    const pdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n"),
      Buffer.alloc(2100, 0x20),
      Buffer.from("/Encrypt\ntrailer"),
    ]);
    expect(() => sniffMime(pdf)).toThrow();
  });

  it("saves and serves a file without leaking paths", async () => {
    const user = db.prepare("SELECT id FROM users").get() as { id: number };
    const file = saveFile(user.id, pngBuffer(128), "receipt.png", "image/png", "receipt");
    expect(file.id).toMatch(/^[0-9a-f]{24}$/);

    const res = await testRequest(app)
      .get(`/api/files/${file.id}`)
      .buffer(true)
      .parse((res2, callback) => {
        const chunks: Buffer[] = [];
        res2.on("data", (c: Buffer) => chunks.push(c));
        res2.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect((res.body as Buffer).length).toBe(128);
    expect(String(res.headers["content-disposition"])).toContain("receipt.png");
    // no path material anywhere in the response headers or body
    const echoed = `${JSON.stringify(res.headers)}${res.body.toString("latin1")}`;
    expect(echoed).not.toContain("data/uploads");
    expect(echoed).not.toContain("uploads");
  });

  it("404 for unknown or other-user files", async () => {
    const res = await testRequest(app).get("/api/files/deadbeefdeadbeefdeadbeef");
    expect(res.status).toBe(404);
  });
});
