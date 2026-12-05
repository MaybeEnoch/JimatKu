import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("policyTypes contract", () => {
  it("server and web copies are byte-identical", () => {
    const server = readFileSync(new URL("../src/config/policyTypes.ts", import.meta.url));
    const web = readFileSync(new URL("../../web/src/api/policyTypes.ts", import.meta.url));
    expect(server.equals(web)).toBe(true);
  });
});
