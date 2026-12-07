import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import PolicyEditor from "./PolicyEditor";
import type { Catalog, PolicyConfig } from "../api/client";
import { resolvePath } from "../lib/paths";

const catalog: Catalog = {
  kind: "insurance", groups: [{ id: "claims", label: "Claim rules" }, { id: "insured", label: "Insured persons", repeatable: "insuredPersons" }],
  entries: [
    { path: "claimRules.submissionWindowDays", label: "Submission window", help: "", control: "integer", group: "claims" },
    { path: "insuredPersons[].name", label: "Name", help: "", control: "text", group: "insured" },
    { path: "insuredPersons[].dob", label: "Date of birth", help: "", control: "date", group: "insured" },
  ], expenseTypes: [], relationships: [],
};
it("keeps fields inside collapsed insurance sections mounted for Fill in navigation", () => {
  const config = { claimRules: { submissionWindowDays: null }, insuredPersons: [{ name: "Aina", dob: "" }] } as unknown as PolicyConfig;
  const html = renderToStaticMarkup(<PolicyEditor kind="insurance" catalog={catalog} config={config} onChange={() => {}} documents={[]} errors={new Map()} familyMembers={[]} />);
  expect(html).toMatch(/<details[^>]*><summary/);
  expect(html).not.toMatch(/<details[^>]* open/);
  expect(html).toContain('id="field-claimRules.submissionWindowDays"');
  expect(html).toContain('data-policy-field="insuredPersons.0.dob"');
  expect(html).toContain('id="field-insuredPersons.0.dob"');
  expect(resolvePath(config, "insuredPersons[0].dob")).toEqual(["insuredPersons", 0, "dob"]);
});
