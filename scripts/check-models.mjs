#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const DEFAULT_CHAINS = {
  GEMINI_CHAIN_FAST: "gemini-2.5-flash-lite,gemini-2.5-flash",
  GEMINI_CHAIN_REASON: "gemini-2.5-flash,gemini-2.5-pro",
  GEMINI_CHAIN_DEEP: "gemini-2.5-pro,gemini-2.5-flash",
  GROQ_CHAIN_FAST: "llama-3.1-8b-instant,llama-3.3-70b-versatile",
  GROQ_CHAIN_REASON: "deepseek-r1-distill-llama-70b,llama-3.3-70b-versatile",
  GROQ_CHAIN_DEEP: "llama-3.3-70b-versatile,qwen/qwen3-32b",
};

function parseDotEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) {
    return vars;
  }

  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIndex = normalized.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = normalized.slice(0, eqIndex).trim();
    let value = normalized.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      const hashIdx = value.indexOf(" #");
      if (hashIdx !== -1) {
        value = value.slice(0, hashIdx).trim();
      }
    }

    if (value.length > 0) {
      vars[key] = value;
    }
  }
  return vars;
}

function loadEnv() {
  const envFile = parseDotEnvFile(path.join(ROOT_DIR, ".env"));
  const envLocal = parseDotEnvFile(path.join(ROOT_DIR, ".env.local"));
  return { ...envFile, ...envLocal, ...process.env };
}

function splitChain(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function getChainModels(env, primaryKey, aliasKey, defaultKey) {
  if (env[primaryKey]?.trim()) return splitChain(env[primaryKey]);
  if (aliasKey && env[aliasKey]?.trim()) return splitChain(env[aliasKey]);
  return splitChain(DEFAULT_CHAINS[defaultKey]);
}

function extractOkJson(rawText) {
  let text = String(rawText || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim();

  const fence = text.match(/```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?\s*```/i);
  if (fence && fence[1]) {
    text = fence[1].trim();
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const candidate = start !== -1 && end > start ? text.slice(start, end + 1) : text;
  const parsed = JSON.parse(candidate);
  return parsed && parsed.ok === true;
}

function sanitizeError(err) {
  const status =
    typeof err?.status === "number"
      ? err.status
      : typeof err?.statusCode === "number"
      ? err.statusCode
      : undefined;
  const msg = err instanceof Error ? err.message : String(err);
  const compact = msg.replace(/\s+/g, " ").slice(0, 72);
  return status ? `HTTP ${status}: ${compact}` : compact;
}

async function probeGemini(apiKey, model) {
  if (!apiKey) {
    return { status: "SKIP", latencyMs: 0, note: "GEMINI_API_KEY not set" };
  }
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Timeout 20s")), 20000);
  try {
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
      model,
      contents: 'Return {"ok":true}',
      config: {
        systemInstruction: 'Respond ONLY with valid JSON: {"ok":true}',
        responseMimeType: "application/json",
        maxOutputTokens: 512,
        temperature: 0,
        abortSignal: controller.signal,
      },
    });
    const ok = extractOkJson(res.text ?? "");
    return {
      status: ok ? "OK" : "BAD_JSON",
      latencyMs: Date.now() - start,
      note: ok ? "valid JSON" : "unexpected JSON shape",
    };
  } catch (err) {
    return {
      status: "FAIL",
      latencyMs: Date.now() - start,
      note: sanitizeError(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeGroq(apiKey, model) {
  if (!apiKey) {
    return { status: "SKIP", latencyMs: 0, note: "GROQ_API_KEY not set" };
  }
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Timeout 20s")), 20000);
  try {
    const client = new Groq({ apiKey, maxRetries: 0 });
    const base = {
      model,
      messages: [
        { role: "system", content: 'Respond ONLY with valid JSON: {"ok":true}' },
        { role: "user", content: 'Return {"ok":true}' },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 512,
      temperature: 0,
    };

    let completion;
    if (model.startsWith("openai/gpt-oss")) {
      try {
        completion = await client.chat.completions.create(
          { ...base, reasoning_effort: "low" },
          { signal: controller.signal }
        );
      } catch (err) {
        if (err?.status === 400 && /reasoning_effort/i.test(String(err?.message))) {
          completion = await client.chat.completions.create(base, {
            signal: controller.signal,
          });
        } else {
          throw err;
        }
      }
    } else {
      completion = await client.chat.completions.create(base, {
        signal: controller.signal,
      });
    }

    const rawText = completion.choices?.[0]?.message?.content ?? "";
    const ok = extractOkJson(rawText);
    return {
      status: ok ? "OK" : "BAD_JSON",
      latencyMs: Date.now() - start,
      note: ok ? "valid JSON" : "unexpected JSON shape",
    };
  } catch (err) {
    return {
      status: "FAIL",
      latencyMs: Date.now() - start,
      note: sanitizeError(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function pad(str, width) {
  const s = String(str);
  return s.length >= width ? s.slice(0, width) : s + " ".repeat(width - s.length);
}

async function main() {
  const env = loadEnv();
  const geminiKey = env.GEMINI_API_KEY?.trim() || "";
  const groqKey = env.GROQ_API_KEY?.trim() || "";

  const chainDefs = [
    {
      label: "GEMINI_PRO_CHAIN",
      envVar: "GEMINI_CHAIN_DEEP",
      provider: "gemini",
      models: getChainModels(env, "GEMINI_PRO_CHAIN", "GEMINI_CHAIN_DEEP", "GEMINI_CHAIN_DEEP"),
    },
    {
      label: "GEMINI_FAST_CHAIN",
      envVar: "GEMINI_CHAIN_FAST",
      provider: "gemini",
      models: getChainModels(env, "GEMINI_FAST_CHAIN", "GEMINI_CHAIN_FAST", "GEMINI_CHAIN_FAST"),
    },
    {
      label: "GROQ_MAIN",
      envVar: "GROQ_CHAIN_DEEP",
      provider: "groq",
      models: getChainModels(env, "GROQ_MAIN", "GROQ_CHAIN_DEEP", "GROQ_CHAIN_DEEP"),
    },
    {
      label: "GROQ_REASON",
      envVar: "GROQ_CHAIN_REASON",
      provider: "groq",
      models: getChainModels(env, "GROQ_REASON", "GROQ_CHAIN_REASON", "GROQ_CHAIN_REASON"),
    },
    {
      label: "GROQ_TINY",
      envVar: "GROQ_CHAIN_FAST",
      provider: "groq",
      models: getChainModels(env, "GROQ_TINY", "GROQ_CHAIN_FAST", "GROQ_CHAIN_FAST"),
    },
  ];

  const uniqueTargets = new Map();
  for (const chain of chainDefs) {
    for (const model of chain.models) {
      const key = `${chain.provider}:${model}`;
      if (!uniqueTargets.has(key)) {
        uniqueTargets.set(key, { provider: chain.provider, model });
      }
    }
  }

  console.log("CouncilAI Model Probe");
  console.log(
    `Keys configured: Gemini=${geminiKey ? "yes" : "no"}, Groq=${groqKey ? "yes" : "no"}`
  );
  console.log("");

  const results = new Map();
  for (const [key, target] of uniqueTargets.entries()) {
    const res =
      target.provider === "gemini"
        ? await probeGemini(geminiKey, target.model)
        : await probeGroq(groqKey, target.model);
    results.set(key, res);
  }

  const header = `${pad("PROVIDER", 9)} ${pad("MODEL", 34)} ${pad("STATUS", 9)} ${pad("LATENCY", 9)} NOTE`;
  console.log(header);
  console.log("-".repeat(header.length + 24));

  for (const [key, target] of uniqueTargets.entries()) {
    const r = results.get(key);
    const lat = r.latencyMs > 0 ? `${r.latencyMs}ms` : "-";
    console.log(
      `${pad(target.provider, 9)} ${pad(target.model, 34)} ${pad(r.status, 9)} ${pad(lat, 9)} ${r.note}`
    );
  }

  console.log("\n# Ready-to-paste working .env.local lines:");
  for (const chain of chainDefs) {
    const working = chain.models.filter((m) => {
      const r = results.get(`${chain.provider}:${m}`);
      return r?.status === "OK";
    });
    const keyName = env[chain.label]?.trim() ? chain.label : chain.envVar;
    const finalList = working.length > 0 ? working : chain.models;
    console.log(`${keyName}=${finalList.join(",")}`);
  }
}

main().catch((err) => {
  console.error("check-models failed:", sanitizeError(err));
  process.exit(1);
});
