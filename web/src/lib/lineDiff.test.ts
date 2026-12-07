import { expect, it } from "vitest";
import { lineDiff } from "./lineDiff";

it("puts a changed line next to its replacement", () => {
  expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
    { left: "a", right: "a", changed: false },
    { left: "b", right: "x", changed: true },
    { left: "c", right: "c", changed: false },
  ]);
});

it("leaves the other side empty for added and removed lines", () => {
  expect(lineDiff("a\nb\nc\nd", "a\nc\nnew\nd").filter((r) => r.changed)).toEqual([
    { left: "b", right: null, changed: true },
    { left: null, right: "new", changed: true },
  ]);
});

it("marks nothing for equal texts", () => {
  expect(lineDiff("a\nb", "a\nb").some((r) => r.changed)).toBe(false);
});
