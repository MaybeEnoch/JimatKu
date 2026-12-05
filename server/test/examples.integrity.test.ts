import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The offline demo results are keyed by the SHA-256 of each file's bytes. If a file in
 * web/public/examples or web/public/demo is regenerated or re-saved, its hash changes and
 * the demo silently stops working without an API key. This test catches that.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_PUBLIC = path.resolve(here, "../../web/public");
const DEFAULTS = path.resolve(here, "../src/config/defaults");

type Listed = { url: string; sha256: string; sizeBytes?: number };
const read = <T>(file: string) => JSON.parse(readFileSync(path.join(DEFAULTS, file), "utf8")) as T;

const receipts = read<{ receipts: Listed[] }>("example-receipts.json").receipts;
const documents = read<{ company: Listed[]; insurance: Listed[] }>("demo-documents.json");
const listed: Listed[] = [...receipts, ...documents.company, ...documents.insurance];

describe("example and demo files", () => {
  it("lists 13 receipts (12 examples + the legacy demo) and 5 policy documents", () => {
    expect(receipts).toHaveLength(13);
    expect(documents.company).toHaveLength(3);
    expect(documents.insurance).toHaveLength(2);
  });

  it.each(listed.map((f) => [f.url, f] as const))("%s matches its recorded SHA-256", (_url, f) => {
    const file = path.join(WEB_PUBLIC, f.url);
    expect(existsSync(file), `${f.url} is missing from web/public`).toBe(true);
    const bytes = readFileSync(file);
    const actual = createHash("sha256").update(bytes).digest("hex");
    expect(
      actual,
      `${f.url} has changed (sha256 ${actual}, expected ${f.sha256}). Do not regenerate or re-save demo files: the offline results depend on their exact bytes.`
    ).toBe(f.sha256);
    if (f.sizeBytes != null) expect(bytes.length).toBe(f.sizeBytes);
  });
});
