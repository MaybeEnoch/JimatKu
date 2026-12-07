import { describe, expect, it } from "vitest";
import { policyFeedbackMessage, policyFieldLabel } from "./policyFeedback";

const entries = [
  { path: "employer.name", label: "Company name" },
  { path: "benefits[].annualLimitSen", label: "Annual limit" },
  { path: "insuredPersons[].dob", label: "Date of birth" },
];
const config = { benefits: [{ id: "dental", name: "Dental" }], insuredPersons: [{ name: "Aina" }] };

describe("policy field feedback", () => {
  it("identifies which benefit or insured person needs attention", () => {
    expect(policyFieldLabel(entries, config, "benefits.0.annualLimitSen")).toBe("Dental: Annual limit");
    expect(policyFieldLabel(entries, config, "benefits.dental.annualLimitSen")).toBe("Dental: Annual limit");
    expect(policyFieldLabel(entries, config, "insuredPersons.0.dob")).toBe("Aina: Date of birth");
    expect(policyFieldLabel(entries, config, "employer.name")).toBe("Company name");
  });
  it("provides readable names when a catalogue entry or item name is absent", () => {
    expect(policyFieldLabel(entries, {}, "claimRules.yearEndCutoff")).toBe("Year End Cutoff");
    expect(policyFieldLabel(entries, { benefits: [{}] }, "benefits.0.annualLimitSen")).toBe("Benefits 1: Annual limit");
  });
  it("cleans up messages in previously saved extraction jobs", () => {
    expect(policyFeedbackMessage("Expected string, received null")).toBe("Enter this information from your document.");
    expect(policyFeedbackMessage("Expected number, received null")).toBe("Enter a valid number.");
    expect(policyFeedbackMessage("Expected boolean, received null")).toBe("Choose Yes or No.");
    expect(policyFeedbackMessage("Required")).toBe("Enter this information from your document.");
    expect(policyFeedbackMessage("Not stated in the document.")).toBe("Not stated in the document.");
  });
});
