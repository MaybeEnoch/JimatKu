import { CATEGORIES, type ParsedReceipt } from "../types.js";
import { validateParsed, type ParserInput, type ReceiptParser } from "./index.js";

/**
 * Calls a vision-capable LLM with the actual image bytes (base64 data URL).
 * Configured via env vars:
 *   RECEIPT_AI_API_KEY  — required to enable this parser
 *   RECEIPT_AI_URL      — chat-completions compatible endpoint
 *   RECEIPT_AI_MODEL    — model name
 * The exact provider request format still needs verification against real docs.
 */
export class LlmReceiptParser implements ReceiptParser {
  private readonly url: string;
  private readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(env: NodeJS.ProcessEnv) {
    this.apiKey = env.RECEIPT_AI_API_KEY ?? "";
    this.url = env.RECEIPT_AI_URL ?? "";
    this.model = env.RECEIPT_AI_MODEL ?? "";
    this.timeoutMs = Number(env.RECEIPT_AI_TIMEOUT_MS ?? 30000);
    if (!this.apiKey || !this.url || !this.model) {
      throw new Error(
        "LlmReceiptParser requires RECEIPT_AI_API_KEY, RECEIPT_AI_URL and RECEIPT_AI_MODEL"
      );
    }
  }

  async parse(input: ParserInput): Promise<ParsedReceipt> {
    const systemPrompt = `You extract structured data from Malaysian receipts (clinics, pharmacies, shops).
Return ONLY a JSON object with keys: merchant (string), amount (number: the printed
total in Ringgit, may include cents), date (YYYY-MM-DD), category (one of:
${CATEGORIES.join(", ")}), confidence (0-1, your certainty in the extraction), and
items: one entry per printed line, each {description (string), amount (number,
Ringgit), category (one of the same), confidence (0-1)}. Use "cosmetic" for
cosmetic treatment such as whitening, and "other" for anything that is not
dental, medical, vaccination, optical or wellness (medicine, groceries). If a
field is unreadable, set its confidence below 0.5. No markdown, no explanation.`;

    const dataUrl = `data:${input.mimetype || "image/png"};base64,${input.imageBytes.toString("base64")}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: "POST",
        signal: controller.signal,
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
              content: [
                { type: "text", text: "Parse the receipt in this image." },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
          response_format: { type: "json_object" },
        }),
      });

      if (!res.ok) {
        throw new Error(`receipt AI request failed: ${res.status} ${await res.text()}`);
      }

      const body = (await res.json()) as { choices: { message: { content: string } }[] };
      return validateParsed(JSON.parse(body.choices[0].message.content));
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        throw new Error(`receipt AI request timed out after ${this.timeoutMs}ms`);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}
