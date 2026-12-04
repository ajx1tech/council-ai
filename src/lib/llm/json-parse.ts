import type { z } from "zod";

export type JsonExtractionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; kind: "parse" | "validation" };

/**
 * Formats Zod validation issues into a concise single-line string for LLM repair prompts.
 */
export function formatZodError(err: z.ZodError): string {
  if (err.issues.length === 0) {
    return err.message || "Schema validation failed";
  }
  return err.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

function stripThinkAndFences(rawText: string): string {
  let text = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "");
  text = text.replace(/<\/?think>/gi, "").trim();

  const fenceMatch = text.match(/```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?\s*```/i);
  if (fenceMatch && fenceMatch[1] !== undefined) {
    return fenceMatch[1].trim();
  }

  return text
    .replace(/^```(?:json)?\s*\r?\n?/i, "")
    .replace(/\r?\n?\s*```\s*$/i, "")
    .trim();
}

function findBalancedJsonSpan(text: string, startIndex: number): string | null {
  const openChar = text[startIndex];
  const closeChar = openChar === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIndex; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(startIndex, i + 1);
      }
    }
  }

  return null;
}

function extractJsonCandidate(cleaned: string): string | null {
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === "{" || ch === "[") {
      const span = findBalancedJsonSpan(cleaned, i);
      if (span !== null) {
        try {
          JSON.parse(span);
          return span;
        } catch {
          // Keep scanning in case earlier braces appeared in surrounding prose.
        }
      }
    }
  }

  const firstObj = cleaned.indexOf("{");
  const lastObj = cleaned.lastIndexOf("}");
  const firstArr = cleaned.indexOf("[");
  const lastArr = cleaned.lastIndexOf("]");

  const hasObj = firstObj !== -1 && lastObj > firstObj;
  const hasArr = firstArr !== -1 && lastArr > firstArr;

  if (hasObj && (!hasArr || firstObj < firstArr)) {
    return cleaned.slice(firstObj, lastObj + 1);
  }
  if (hasArr) {
    return cleaned.slice(firstArr, lastArr + 1);
  }

  return null;
}

/**
 * Strips thinking tags and markdown fences, extracts the outermost JSON object or array,
 * parses it, and validates it against the supplied Zod schema.
 */
export function extractAndValidateJSON<T>(
  rawText: string,
  schema: z.ZodType<T>
): JsonExtractionResult<T> {
  const cleaned = stripThinkAndFences(rawText);
  if (!cleaned) {
    return {
      ok: false,
      kind: "parse",
      error: "Empty model response; expected JSON output.",
    };
  }

  const candidate = extractJsonCandidate(cleaned) ?? cleaned;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch (err) {
    return {
      ok: false,
      kind: "parse",
      error: err instanceof Error ? err.message : "Failed to parse JSON",
    };
  }

  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    return {
      ok: false,
      kind: "validation",
      error: formatZodError(validated.error),
    };
  }

  return {
    ok: true,
    data: validated.data,
  };
}
