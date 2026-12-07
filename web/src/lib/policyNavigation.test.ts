import { expect, it, vi } from "vitest";
import { revealPolicyField } from "./policyFeedback";
import { resolvePath } from "./paths";

it("does not redirect a removed item or an out-of-range index to another item", () => {
  const config = { benefits: [{ id: "remaining" }] };
  expect(resolvePath(config, "benefits.deleted.annualLimitSen")).toBeNull();
  expect(resolvePath(config, "benefits.1.annualLimitSen")).toBeNull();
  const root = { querySelectorAll: vi.fn() } as unknown as ParentNode;
  expect(revealPolicyField(root, config, "benefits.deleted.annualLimitSen")).toBe(false);
  expect(root.querySelectorAll).not.toHaveBeenCalled();
  expect(resolvePath(config, "benefits.remaining.annualLimitSen")).toEqual(["benefits", 0, "annualLimitSen"]);
});

it("opens a collapsed section before focusing and scrolling to its input", () => {
  const section = { open: false, parentElement: null };
  const input = { focus: vi.fn(() => expect(section.open).toBe(true)) };
  const field = { dataset: { policyField: "insuredPersons.0.dob" }, closest: () => section, querySelector: () => input, scrollIntoView: vi.fn() };
  const root = { querySelectorAll: () => [field] } as unknown as ParentNode;
  expect(revealPolicyField(root, { insuredPersons: [{ name: "Aina" }] }, "insuredPersons[0].dob")).toBe(true);
  expect(input.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(field.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
});

it("opens an empty list's section and focuses its summary instead of doing nothing", () => {
  const summary = { focus: vi.fn() };
  const section = { dataset: { policyPaths: '["insuredPersons"]' }, open: false, parentElement: null, querySelector: () => summary, scrollIntoView: vi.fn() };
  const root = { querySelectorAll: (selector: string) => selector === "[data-policy-field]" ? [] : [section] } as unknown as ParentNode;
  expect(revealPolicyField(root, { insuredPersons: [] }, "insuredPersons")).toBe(true);
  expect(section.open).toBe(true);
  expect(summary.focus).toHaveBeenCalled();
});
