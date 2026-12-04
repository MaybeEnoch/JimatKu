import type { ParsedReceipt } from "../types.js";
import type { ReceiptParser } from "./index.js";

/**
 * Calls a vision-capable LLM to extract receipt fields.
 * Configured via env vars:
 *   RECEIPT_AI_API_KEY  — required to enable this parser
 *   RECEIPT_AI_URL      — endpoint (default: ILMU-compatible /chat/completions)
 *   RECEIPT_AI_MODEL    — model name
 */
export class LlmReceiptParser implements ReceiptParser {
  private readonly url: string;
  private readonly model: string;
  private readonly apiKey: string;

  constructor(env: NodeJS.ProcessEnv) {
    this.apiKey = env.RECEIPT_AI_API_KEY ?? "";
    this.url = env.RECEIPT_AI_URL ?? "";
    this.model = env.RECEIPT_AI_MODEL ?? "";
    if (!this.apiKey || !this.url || !this.model) {
      throw new Error(
        "LlmReceiptParser requires RECEIPT_AI_API_KEY, RECEIPT_AI_URL and RECEIPT_AI_MODEL"
      );
    }
  }

  async parse(originalFilename: string): Promise<ParsedReceipt> {
    const systemPrompt = `You extract structured data from Malaysian medical/dental receipts.
Return ONLY a JSON object with keys: merchant (string), amount (number, whole Ringgit),
date (YYYY-MM-DD), category (one of: dental, medical, optical, wellness),
confidence (0-1). No markdown, no explanation.`;

    const res = await fetch(this.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Parse the receipt in this upload: "${originalFilename}".`,
          },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (!res.ok) {
      throw new Error(`Receipt AI request failed: ${res.status} ${await res.text()}`);
    }

    const body = (await res.json()) as { choices: { message: { content: string } }[] };
    return this.validate(JSON.parse(body.choices[0].message.content));
  }

  private validate(raw: unknown): ParsedReceipt {
    const o = (raw ?? {}) as Record<string, unknown>;
    const amount = Number(o.amount);
    const confidence = Number(o.confidence);
    const category = String(o.category ?? "");
    if (!o.merchant || !Number.isFinite(amount) || amount < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.date))) {
      throw new Error("Receipt AI returned incomplete data");
    }
    const validCategories = ["dental", "medical", "optical", "wellness"];
    return {
      merchant: String(o.merchant),
      amount: Math.round(amount),
      date: String(o.date),
      category: validCategories.includes(category) ? category : "medical",
      confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.5,
    };
  }
}
