import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { PolicyConfig, PolicyKind } from "../api/client";
import { catalogFor } from "../../../server/src/config/policyCatalog";
import PolicyEditor from "./PolicyEditor";
import company from "../../../server/src/config/defaults/acme-company-policy.json";
import insurance from "../../../server/src/config/defaults/myhealth-plus-policy.json";

vi.mock("./ui", async (importOriginal) => ({
  ...await importOriginal<typeof import("./ui")>(),
  Modal: () => null, // Closed portals do not affect policy field interactions.
}));

// Capture the actual native controls rendered by the editor so tests invoke its real handlers.
const captured = vi.hoisted(() => [] as { type: unknown; props: Record<string, unknown> }[]);
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  type Factory = (...args: unknown[]) => ReactElement<Record<string, unknown>>;
  const runtime = await importOriginal<{ jsxDEV: Factory }>();
  return { ...runtime, jsxDEV: (...args: unknown[]) => {
    const element = runtime.jsxDEV(...args);
    if (typeof element.type === "string") captured.push(element);
    return element;
  } };
});
vi.mock("react/jsx-runtime", async (importOriginal) => {
  type Factory = (...args: unknown[]) => ReactElement<Record<string, unknown>>;
  const runtime = await importOriginal<{ jsx: Factory; jsxs: Factory }>();
  const capture = (factory: Factory): Factory => (...args) => {
    const element = factory(...args);
    if (typeof element.type === "string") captured.push(element);
    return element;
  };
  return { ...runtime, jsx: capture(runtime.jsx), jsxs: capture(runtime.jsxs) };
});

function editor(kind: PolicyKind) {
  let config = structuredClone(kind === "company" ? company : insurance) as PolicyConfig;
  const render = () => {
    captured.length = 0;
    renderToStaticMarkup(<PolicyEditor kind={kind} catalog={catalogFor(kind)} config={config} onChange={next => { config = next; }} documents={[]} errors={new Map()} familyMembers={[]} />);
  };
  render();
  return { render, config: () => config };
}

function control(id: string) {
  const element = captured.find(element => element.props.id === id);
  if (!element) throw new Error(`Missing control ${id}`);
  return element.props;
}

function change(id: string, value: string) {
  (control(id).onChange as (event: unknown) => void)({ target: { value, valueAsNumber: Number(value) } });
}

it("preserves spaces and Enter while typing list fields and cleans them on blur", () => {
  const page = editor("insurance");
  const id = "field-claimRules.channels";
  change(id, "Email ");
  page.render();
  expect(control(id).value).toBe("Email ");
  change(id, "Email claims\n");
  page.render();
  expect(control(id).value).toBe("Email claims\n");
  change(id, "Email claims\nInsurer portal\n");
  page.render();
  (control(id).onBlur as (event: unknown) => void)({ target: { value: control(id).value } });
  page.render();
  expect(control(id).value).toBe("Email claims\nInsurer portal");
});

it("removes an optional co-payment only after both percentages are cleared", () => {
  const page = editor("insurance");
  const panel = "field-benefits.0.copay.panelPercent";
  const nonPanel = "field-benefits.0.copay.nonPanelPercent";
  change(panel, "0");
  page.render();
  change(nonPanel, "20");
  page.render();
  expect(control(panel).value).toBe("0");
  change(panel, "");
  page.render();
  expect(control(nonPanel).value).toBe("20");
  expect(page.config().benefits[0]).toMatchObject({ copay: { panelPercent: null, nonPanelPercent: 20 } });
  change(nonPanel, "");
  page.render();
  expect(page.config().benefits[0]).toMatchObject({ copay: null });
});
