import { expect, it } from "vitest";
import type { ExtractionJob, PolicyConfig } from "../api/client";
import { refreshPolicyReview, stabilizePolicyReview } from "./policyFeedback";

it("refreshes feedback after a validated save without confusing zero or false with missing values", () => {
  const original = {
    benefits: [{ id: "first", name: null }, { id: "second", name: null }],
    claimRules: { submissionWindowDays: null, yearEndCutoff: null },
    benefitYear: { carryForward: null }, deductibleSen: null,
  } as unknown as PolicyConfig;
  const review: NonNullable<ExtractionJob["result"]> = {
    draftVersionId: 1, config: original, diff: [],
    conflicts: [{ path: "benefits.0.name", values: [], chosen: null, reason: "" }],
    missing: ["benefits.0.name", "benefits.1.name", "claimRules.submissionWindowDays", "claimRules.yearEndCutoff", "benefitYear.carryForward", "deductibleSen"].map(path => ({ path, message: "Missing" })),
    warnings: [{ path: "claimRules.submissionWindowDays", message: "Enter a valid number." }, { path: null, message: "Check your original documents." }],
  };
  const stable = stabilizePolicyReview(review);
  expect(stable.conflicts[0].path).toBe("benefits.first.name");
  const saved = {
    ...original, benefits: [{ id: "second", name: "Corrected" }],
    claimRules: { submissionWindowDays: 30, yearEndCutoff: null },
    benefitYear: { carryForward: false }, deductibleSen: 0,
  } as unknown as PolicyConfig;
  const diff = [{ path: "benefits.second.name", label: "Name", before: null, after: "Corrected" }];
  const refreshed = refreshPolicyReview(stable, saved, diff);
  expect(refreshed.missing.map(entry => entry.path)).toEqual(["claimRules.yearEndCutoff"]);
  expect(refreshed.warnings).toEqual([{ path: null, message: "Check your original documents." }]);
  expect(refreshed.conflicts).toEqual([]);
  expect(refreshed.diff).toEqual(diff);
  expect(review.missing).toHaveLength(6); // Do not mutate the saved extraction result.
});

it("keeps feedback on the same benefit after reordering", () => {
  const config = { benefits: [{ id: "a", name: "A" }, { id: "b", name: null }] } as unknown as PolicyConfig;
  const review = stabilizePolicyReview({ draftVersionId: 1, config, conflicts: [], diff: [], warnings: [], missing: [{ path: "benefits[1].name", message: "Missing" }] });
  const reordered = { benefits: [{ id: "b", name: null }, { id: "a", name: "A" }] } as unknown as PolicyConfig;
  expect(refreshPolicyReview(review, reordered, []).missing[0].path).toBe("benefits.b.name");
});
