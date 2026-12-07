/**
 * Receipts differ too much for one prompt, so each is read in two steps: a small call says
 * what kind it is, then the normal extraction gets the extra rules for that kind.
 */
import { chatJson, type AiAttachment } from "./ilmuClient.js";

export const RECEIPT_KINDS = ["fuel", "pharmacy", "clinic_hospital", "retail", "restaurant", "education", "other"] as const;
export type ReceiptKind = (typeof RECEIPT_KINDS)[number];

export const KIND_RULES: Record<ReceiptKind, string> = {
  fuel: `This is a petrol station receipt.
- Exactly one line item per fuel purchase, with the gross amount printed beside the fuel name. Keep the whole printed name, including the pump number.
- Lines such as "26.270ltr@RM3.420/ltr" give litres and unit price. They are never line items.
- A subsidy line (BUDI95, "Subsidy -RM37.57") goes into discountSen (3757), never into lineItems.
- totalSen = items - discountSen: the amount actually paid.
- Ignore the "SUBSIDY INFORMATION" block.
- All of the above is normal for fuel receipts: never add a warning about the subsidy line or that block.`,
  pharmacy: `This is a pharmacy receipt.
- Medicine bought over the counter is otc_medication. Use prescribed_medication (flags.prescribed=true) only when a prescription or prescribing doctor is printed.`,
  clinic_hospital: `This is a clinic or hospital bill.
- Fill patientName when it is printed.
- Fill merchant.registrationNo with the clinic or hospital registration number when it is printed.`,
  retail: `This is a shop receipt.
- A line such as "2 x 5.00" gives the quantity and unit price of the item above it. It is not another item.
- Member discounts go into discountSen.`,
  restaurant: `This is a restaurant receipt.
- Service charge and SST go into taxSen, never into lineItems.`,
  education: `This is an education or childcare receipt.
- Kindergarten and childcare charges (tuition, meals, activities) are childcare_fee.`,
  other: "",
};

export function kindRules(kind: ReceiptKind | null): string {
  return kind ? KIND_RULES[kind] : "";
}

const CLASSIFY_TIMEOUT_MS = 30000;

const SYSTEM = `You sort Malaysian receipts by kind. Return JSON only: {"kind": "..."} where kind is one of: ${RECEIPT_KINDS.join(", ")}.
fuel = petrol station fuel purchase; pharmacy = pharmacy or drugstore; clinic_hospital = clinic, dental or hospital; retail = other shops; restaurant = food and drink; education = school, childcare or course fees; other = anything else.`;

function parseKind(raw: unknown): ReceiptKind {
  const kind = (raw as { kind?: unknown } | null)?.kind;
  const hit = RECEIPT_KINDS.find((k) => k === kind);
  if (!hit) throw new Error("unknown receipt kind");
  return hit;
}

/** Never throws: without a kind the receipt is read with the general rules only. */
export async function classifyReceipt(attachment: AiAttachment, model: string): Promise<{ kind: ReceiptKind | null }> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const call = chatJson(
      {
        model,
        system: SYSTEM,
        user: "What kind of receipt is this?",
        attachments: [attachment],
        reasoningEffort: "low",
        stream: false,
        maxTokens: 200,
        timeoutMs: CLASSIFY_TIMEOUT_MS,
      },
      parseKind
    );
    // chatJson retries, so cap the whole step as well as each request.
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("classification timed out")), CLASSIFY_TIMEOUT_MS);
    });
    return { kind: (await Promise.race([call, limit])).data };
  } catch (err) {
    console.log(`[receipt] not classified, using the general rules: ${err instanceof Error ? err.message : String(err)}`);
    return { kind: null };
  } finally {
    clearTimeout(timer);
  }
}
