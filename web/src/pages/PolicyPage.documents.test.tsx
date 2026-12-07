import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import FileDropzone from "../components/FileDropzone";
import type { PolicyDocument, PolicyKind } from "../api/client";
import PolicyPage from "./PolicyPage";

// Run the page's real callbacks with persistent hook state, without mounting browser portals.
const harness = vi.hoisted(() => ({
  state: [] as unknown[], cursor: 0,
  confirm: vi.fn(), deleteDocument: vi.fn(), upload: vi.fn(), extract: vi.fn(),
  info: vi.fn(), error: vi.fn(),
}));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = harness.cursor++;
    if (!(index in harness.state)) harness.state[index] = typeof initial === "function" ? initial() : initial;
    return [harness.state[index], (next: unknown) => {
      harness.state[index] = typeof next === "function" ? next(harness.state[index]) : next;
    }];
  },
  useEffect: () => {}, useMemo: (factory: () => unknown) => factory(), useRef: (current: unknown) => ({ current }),
}));
vi.mock("../lib/appState", () => ({
  useAppState: () => ({ profile: null }),
  useLoad: () => ({ data: { documents: [], config: null, entries: [], groups: [] }, refresh: vi.fn() }),
}));
vi.mock("../components/ui", async original => ({
  ...await original<typeof import("../components/ui")>(),
  useToast: () => ({ info: harness.info, error: harness.error }),
  useConfirm: () => ({ confirm: harness.confirm, dialog: null }),
}));
vi.mock("../api/client", async original => ({
  ...await original<typeof import("../api/client")>(),
  policyApi: () => ({ deleteDocument: harness.deleteDocument, extract: harness.extract }),
}));
vi.mock("../api/upload", () => ({ uploadFiles: harness.upload }));

function page(kind: PolicyKind = "company") {
  harness.cursor = 0;
  const elements: ReactElement<Record<string, unknown>>[] = [];
  const visit = (node: ReactNode) => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (isValidElement<{ children?: ReactNode }>(node)) {
      elements.push(node as ReactElement<Record<string, unknown>>);
      visit(node.props.children);
    }
  };
  visit(PolicyPage({ kind }));
  return { elements, drop: elements.find(element => element.type === FileDropzone)!.props as unknown as ComponentProps<typeof FileDropzone> };
}

const doc = { id: "uploaded-handbook", title: "Handbook", fileName: "handbook.pdf", mime: "application/pdf", fileUrl: "/api/files/file1" } as PolicyDocument;
const file = { name: "handbook.pdf", type: "application/pdf", size: 20 } as File;

beforeEach(() => {
  harness.state = [];
  vi.clearAllMocks();
  harness.confirm.mockResolvedValue(true);
  harness.deleteDocument.mockResolvedValue({ deleted: true });
  harness.extract.mockResolvedValue({ jobId: "job1" });
  harness.upload.mockResolvedValue({ uploaded: [doc], documents: [doc] });
});

it.each(["company", "insurance"] as const)("removes an uploaded %s PDF from both lists and the AI selection", async kind => {
  await page(kind).drop.onFilesAdded([file], [], null);
  expect(page(kind).drop.items).toHaveLength(1);
  await page(kind).drop.onRemove(page(kind).drop.items[0].key);
  const after = page(kind);
  expect(harness.deleteDocument).toHaveBeenCalledWith(doc.id);
  expect(after.drop.items).toHaveLength(0);
  expect(after.elements.some(element => element.props["aria-label"] === `Delete ${doc.title}`)).toBe(false);
  const read = after.elements.find(element => Array.isArray(element.props.children) && element.props.children.includes(" Read with ILMU AI"))!;
  await (read.props.onClick as () => Promise<void>)();
  expect(harness.extract).toHaveBeenCalledWith([]);
});

it("keeps both lists when removal is cancelled or the server fails", async () => {
  await page().drop.onFilesAdded([file], [], null);
  harness.confirm.mockResolvedValueOnce(false);
  await page().drop.onRemove(page().drop.items[0].key);
  expect(harness.deleteDocument).not.toHaveBeenCalled();
  expect(page().drop.items).toHaveLength(1);
  harness.deleteDocument.mockRejectedValueOnce(new Error("Could not remove"));
  await page().drop.onRemove(page().drop.items[0].key);
  expect(page().drop.items).toHaveLength(1);
  expect(page().elements.some(element => element.props["aria-label"] === `Delete ${doc.title}`)).toBe(true);
  expect(harness.error).toHaveBeenCalledWith("Could not remove");
});

it("removes all duplicate cards when deleting from the precedence list", async () => {
  await page().drop.onFilesAdded([file], [], null);
  await page().drop.onFilesAdded([file], [], null);
  expect(page().drop.items).toHaveLength(2);
  const remove = page().elements.find(element => element.props["aria-label"] === `Delete ${doc.title}`)!;
  await (remove.props.onClick as () => Promise<void>)();
  expect(page().drop.items).toHaveLength(0);
  expect(harness.deleteDocument).toHaveBeenCalledTimes(1);
});

it("does not hide an in-flight upload that could later reappear in the precedence list", async () => {
  let finish!: (value: unknown) => void;
  harness.upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const uploading = page().drop.onFilesAdded([file], [], null);
  await page().drop.onRemove(page().drop.items[0].key);
  expect(page().drop.items).toHaveLength(1);
  expect(harness.info).toHaveBeenCalled();
  finish({ uploaded: [doc], documents: [doc] });
  await uploading;
  await page().drop.onRemove(page().drop.items[0].key);
  expect(page().drop.items).toHaveLength(0);
});
