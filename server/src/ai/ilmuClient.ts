import { aiConfigured, env } from "../config/env.js";

export interface AiAttachment {
  mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "application/pdf";
  data: Buffer;
  name: string;
}

export interface ChatJsonRequest {
  model: string;
  system: string;
  user: string;
  attachments?: AiAttachment[];
  stream?: boolean;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  maxTokens?: number;
  timeoutMs?: number;
}

export interface ChatJsonResult<T> {
  data: T;
  model: string;
  durationMs: number;
  usage?: { promptTokens: number; completionTokens: number };
}

export class IlmuError extends Error {
  status: number;
  code: string;
  retryable: boolean;

  constructor(status: number, code: string, message: string, retryable = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

const MAX_ATTACHMENTS = 20;
const MAX_PER_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const RETRYABLE_STATUS = new Set([429, 500, 503]);

function assertLimits(attachments: AiAttachment[]): void {
  if (attachments.length > MAX_ATTACHMENTS) {
    throw new IlmuError(413, "attachments_too_large", "more than 20 attachments per request");
  }
  let total = 0;
  for (const a of attachments) {
    if (a.data.length > MAX_PER_ATTACHMENT_BYTES) {
      throw new IlmuError(413, "attachments_too_large", `attachment ${a.name} exceeds 20 MB`);
    }
    total += a.data.length;
  }
  if (total > MAX_TOTAL_BYTES) {
    throw new IlmuError(413, "attachments_too_large", "attachments exceed 25 MB total");
  }
}

function stripCodeFence(text: string): string {
  return text
    .replace(/^\s*```(?:json)?\s*\n?/, "")
    .replace(/\n?```\s*$/, "")
    .trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildMessages(req: ChatJsonRequest) {
  const userContent: unknown[] = [{ type: "text", text: req.user }];
  for (const a of req.attachments ?? []) {
    userContent.push({
      type: "image_url",
      image_url: { url: `data:${a.mime};base64,${a.data.toString("base64")}`, detail: "high" },
    });
  }
  return [
    { role: "system", content: req.system },
    { role: "user", content: userContent },
  ];
}

function parseSseStream(chunkText: string): string {
  let content = "";
  for (const line of chunkText.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") break;
    try {
      const json = JSON.parse(payload);
      const delta = json.choices?.[0]?.delta?.content;
      if (typeof delta === "string") content += delta;
    } catch {
      // partial line across chunk boundaries; ignore
    }
  }
  return content;
}

async function callIlmu(req: ChatJsonRequest, extraUserMessage?: string): Promise<{ res: Response; done: () => void }> {
  const messages = buildMessages(req);
  if (extraUserMessage) messages.push({ role: "user", content: extraUserMessage });

  const body: Record<string, unknown> = {
    model: req.model,
    messages,
    response_format: { type: "json_object" },
    temperature: 0,
    stream: req.stream === true,
  };
  if (req.reasoningEffort) body.reasoning_effort = req.reasoningEffort;
  if (req.maxTokens) body.max_tokens = req.maxTokens;

  // The timer covers the WHOLE exchange, not just the headers: reading the JSON/SSE body
  // (and any repair call below) stays under the same deadline, so a provider that sends
  // headers and then stalls cannot hang the request or hold a receipt queue slot.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? env.ILMU_TIMEOUT_MS);
  const done = () => clearTimeout(timer);
  try {
    const res = await fetch(`${env.ILMU_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.ILMU_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { res, done };
  } catch (err) {
    done();
    throw err;
  }
}

async function extractContent(res: Response, req: ChatJsonRequest): Promise<string> {
  if (req.stream === true) {
    return parseSseStream(await res.text());
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = json.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new IlmuError(502, "ai_invalid_output", "ILMU returned no message content");
  }
  // stash usage on the response for the caller
  (res as Response & { __usage?: ChatJsonResult<unknown>["usage"] }).__usage = {
    promptTokens: json.usage?.prompt_tokens ?? 0,
    completionTokens: json.usage?.completion_tokens ?? 0,
  };
  return content;
}

/** ILMU reports its own error code in the JSON body ({ error: { code } }); older gateways used a header. */
async function ilmuErrorCode(res: Response): Promise<string | null> {
  const header = res.headers.get("x-ilmu-error-code");
  if (header) return header;
  try {
    const body = (await res.json()) as { error?: { code?: unknown; type?: unknown }; code?: unknown };
    const code = body.error?.code ?? body.error?.type ?? body.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

function mapStatusToCode(status: number, ilmuCode: string | null): { code: string; retryable: boolean } {
  if (ilmuCode === "image.pdf_pages_exceeded") return { code: "pdf_too_many_pages", retryable: false };
  if (status === 429 || ilmuCode === "rate_limit.exceeded") return { code: "rate_limit_exceeded", retryable: true };
  if (status === 401) return { code: "ai_auth_failed", retryable: false };
  if (status === 402) return { code: "ai_no_balance", retryable: false };
  if (status === 403) return { code: "ai_model_not_allowed", retryable: false };
  if (status === 413) return { code: "attachments_too_large", retryable: false };
  if (status === 503 || status === 500) return { code: "ai_upstream_error", retryable: true };
  return { code: "ai_bad_request", retryable: false };
}

/** One JSON-mode chat call to ILMU with limits, retries, streaming and a schema validator. */
export async function chatJson<T>(req: ChatJsonRequest, validate: (raw: unknown) => T): Promise<ChatJsonResult<T>> {
  if (!aiConfigured) throw new IlmuError(503, "ai_not_configured", "ILMU_API_KEY is not set");
  const attachments = req.attachments ?? [];
  assertLimits(attachments);

  const started = Date.now();
  const attemptCount = 3; // 1 initial + up to 2 retries for retryable upstream failures
  let lastError: IlmuError | null = null;

  for (let attempt = 0; attempt < attemptCount; attempt++) {
    let res: Response;
    let release: () => void;
    try {
      ({ res, done: release } = await callIlmu(req));
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        lastError = new IlmuError(503, "ai_timeout", "ILMU request timed out", true);
      } else {
        lastError = new IlmuError(502, "ai_network_error", err instanceof Error ? err.message : "network error", true);
      }
      continue;
    }

    try {
      if (!res.ok) {
        const mapped = mapStatusToCode(res.status, await ilmuErrorCode(res));
        lastError = new IlmuError(res.status, mapped.code, `ILMU ${res.status}`, mapped.retryable);
        if (!mapped.retryable) throw lastError;
        const retryAfter = Number(res.headers.get("Retry-After"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : attempt === 0 ? 1000 : 3000);
        continue;
      }

      let content: string;
      try {
        content = await extractContent(res, req);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          lastError = new IlmuError(503, "ai_timeout", "ILMU response body timed out", true);
        } else if (err instanceof IlmuError) lastError = err;
        else lastError = new IlmuError(502, "ai_invalid_output", "failed to read ILMU response");
        continue;
      }

      for (let validateAttempt = 0; validateAttempt < 2; validateAttempt++) {
        try {
          const parsed: unknown = JSON.parse(stripCodeFence(content));
          const data = validate(parsed);
          const durationMs = Date.now() - started;
          const usage = (res as Response & { __usage?: ChatJsonResult<unknown>["usage"] }).__usage;
          console.log(
            `[ai] model=${req.model} attachments=${attachments.length} kb=${Math.round(
              attachments.reduce((s, a) => s + a.data.length, 0) / 1024
            )} duration=${durationMs}ms status=200 tokens=${usage ? `${usage.promptTokens}/${usage.completionTokens}` : "?"}`
          );
          return { data, model: req.model, durationMs, usage };
        } catch (err) {
          if (err instanceof IlmuError) throw err;
          if (validateAttempt === 0) {
            // one retry with a corrective instruction, under its own deadline
            release();
            let res2: Response;
            let release2: () => void;
            try {
              ({ res: res2, done: release2 } = await callIlmu(req, "Your previous reply was not valid JSON for the schema. Return only the JSON object."));
            } catch (netErr) {
              const timedOut = netErr instanceof Error && netErr.name === "AbortError";
              throw new IlmuError(503, timedOut ? "ai_timeout" : "ai_network_error", "ILMU repair request failed", true);
            }
            try {
              if (!res2.ok) {
                const mapped = mapStatusToCode(res2.status, await ilmuErrorCode(res2));
                throw new IlmuError(res2.status, mapped.code, `ILMU ${res2.status}`, mapped.retryable);
              }
              content = await extractContent(res2, req);
            } finally {
              release2();
            }
            continue;
          }
          lastError = new IlmuError(502, "ai_invalid_output", "AI output failed schema validation");
        }
      }
      throw lastError ?? new IlmuError(502, "ai_invalid_output", "AI output failed schema validation");
    } finally {
      release();
    }
  }

  throw lastError ?? new IlmuError(502, "ai_upstream_error", "ILMU request failed after retries", true);
}
