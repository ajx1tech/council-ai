import fs from "node:fs";
import path from "node:path";
import { runCouncil } from "@/lib/agents/engine";
import { PackIdSchema, type CallMeta, type PackId, type RunEvent } from "@/lib/contracts";
import { getPack } from "@/lib/packs";

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  magenta: "\x1b[35m",
  blue: "\x1b[34m",
};

function loadDotEnvIfNeeded(): void {
  const root = process.cwd();
  for (const filename of [".env", ".env.local"]) {
    const filePath = path.join(root, filename);
    if (!fs.existsSync(filePath)) continue;

    const content = fs.readFileSync(filePath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
      const eqIdx = normalized.indexOf("=");
      if (eqIdx <= 0) continue;

      const key = normalized.slice(0, eqIdx).trim();
      let value = normalized.slice(eqIdx + 1).trim();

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

      if (!(key in process.env) && value.length > 0) {
        process.env[key] = value;
      }
    }
  }
}

interface CliArgs {
  packId: PackId;
  scenarioArg: string;
  mock: boolean;
}

function parseCliArgs(argv: string[]): CliArgs {
  let packRaw = "public-policy";
  let scenarioArg = "0";
  let mock = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--mock") {
      mock = true;
      continue;
    }
    if (arg === "--pack" && i + 1 < argv.length) {
      packRaw = argv[++i];
      continue;
    }
    if (arg === "--scenario" && i + 1 < argv.length) {
      scenarioArg = argv[++i];
      continue;
    }
  }

  const parsedPack = PackIdSchema.safeParse(packRaw);
  if (!parsedPack.success) {
    throw new Error(
      `Invalid --pack "${packRaw}". Expected one of: public-policy, healthcare-ops, supply-chain`
    );
  }

  return {
    packId: parsedPack.data,
    scenarioArg,
    mock,
  };
}

function formatMeta(meta: CallMeta): string {
  const tokens = `${meta.inputTokens}in/${meta.outputTokens}out`;
  const fb = meta.fallbackFrom
    ? ` ${ANSI.yellow}[fallback from ${meta.fallbackFrom}]${ANSI.reset}`
    : "";
  return `${ANSI.cyan}${meta.provider}/${meta.model}${ANSI.reset} ${ANSI.dim}| ${meta.latencyMs}ms | ${tokens} | $${meta.estCostUsd.toFixed(5)}${ANSI.reset}${fb}`;
}

function logEvent(event: RunEvent): void {
  switch (event.type) {
    case "run_started":
      console.log(
        `${ANSI.bold}${ANSI.blue}▶ Council Run Started${ANSI.reset} ${ANSI.dim}(id=${event.runId.slice(0, 8)} pack=${event.packId} mode=${event.mode})${ANSI.reset}`
      );
      break;
    case "plan_ready":
      console.log(
        `  ${ANSI.green}✓${ANSI.reset} ${ANSI.bold}orchestrator${ANSI.reset}   ${formatMeta(event.meta)}`
      );
      break;
    case "agent_started":
      console.log(
        `  ${ANSI.dim}• ${event.agent.padEnd(13)} R${event.round} (${event.tier}) started...${ANSI.reset}`
      );
      break;
    case "agent_completed":
      console.log(
        `  ${ANSI.green}✓${ANSI.reset} ${ANSI.bold}${(event.agent + " R" + event.round).padEnd(14)}${ANSI.reset} ${formatMeta(event.meta)}`
      );
      break;
    case "critiques_ready": {
      const h2036 = event.critiques.filter((c) => c.horizon_2036_flag).length;
      console.log(
        `  ${ANSI.magenta}✓${ANSI.reset} ${ANSI.bold}${"redteam".padEnd(14)}${ANSI.reset} ${formatMeta(event.meta)} ${ANSI.dim}(${event.critiques.length} critiques, ${h2036} 2036-flagged)${ANSI.reset}`
      );
      break;
    }
    case "brief_ready":
      console.log(
        `  ${ANSI.green}✓${ANSI.reset} ${ANSI.bold}${`chair (rev ${event.revision})`.padEnd(14)}${ANSI.reset} ${formatMeta(event.meta)}`
      );
      break;
    case "audit_ready": {
      const statusColor = event.audit.passed ? ANSI.green : ANSI.yellow;
      console.log(
        `  ${statusColor}✓${ANSI.reset} ${ANSI.bold}${`auditor (r${event.revision})`.padEnd(14)}${ANSI.reset} ${formatMeta(event.meta)} ${statusColor}[passed=${event.audit.passed} grounding=${event.audit.grounding_score}]${ANSI.reset}`
      );
      break;
    }
    case "repair_started":
      console.log(
        `  ${ANSI.yellow}↻ repair_started${ANSI.reset} ${ANSI.dim}${event.reason}${ANSI.reset}`
      );
      break;
    case "notice": {
      const color = event.level === "warn" ? ANSI.yellow : ANSI.dim;
      console.log(`  ${color}! [${event.level}] ${event.message}${ANSI.reset}`);
      break;
    }
    case "run_completed":
      console.log(
        `${ANSI.bold}${ANSI.green}■ Run Completed${ANSI.reset} ${ANSI.dim}(${event.metrics.totalLatencyMs}ms, ${event.metrics.llmCalls} LLM calls, ${event.metrics.fallbacks} fallbacks)${ANSI.reset}`
      );
      break;
    case "run_failed":
      console.error(
        `${ANSI.bold}${ANSI.red}✖ Run Failed${ANSI.reset} ${ANSI.red}${event.message}${ANSI.reset}`
      );
      break;
  }
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (!args.mock) {
    loadDotEnvIfNeeded();
  }

  const pack = getPack(args.packId);
  let scenarioText = args.scenarioArg;
  let scenarioTitle = "Custom Scenario";

  if (/^\d+$/.test(args.scenarioArg)) {
    const idx = Number.parseInt(args.scenarioArg, 10);
    const sample = pack.sampleScenarios[idx];
    if (!sample) {
      throw new Error(
        `Scenario index ${idx} out of range for pack "${pack.id}" (0..${pack.sampleScenarios.length - 1})`
      );
    }
    scenarioText = sample.text;
    scenarioTitle = sample.title;
  }

  console.log(`${ANSI.bold}CouncilAI CLI${ANSI.reset} — ${pack.name}`);
  console.log(`${ANSI.dim}Scenario: ${scenarioTitle}${ANSI.reset}\n`);

  const result = await runCouncil({
    packId: pack.id,
    scenario: scenarioText,
    mode: args.mock ? "mock" : "live",
    onEvent: logEvent,
  });

  console.log("\n" + "=".repeat(64));
  console.log(`${ANSI.bold}Headline:${ANSI.reset}       ${result.brief.headline}`);
  console.log(
    `${ANSI.bold}Recommendation:${ANSI.reset} ${ANSI.green}${result.brief.recommendation.choice}${ANSI.reset}`
  );
  console.log(`${ANSI.dim}Rationale:      ${result.brief.recommendation.rationale}${ANSI.reset}`);
  console.log(
    `${ANSI.bold}Confidence:${ANSI.reset}     ${result.brief.confidence.score}/100`
  );
  console.log(
    `${ANSI.bold}Grounding:${ANSI.reset}      ${result.audit.grounding_score}/100 (passed=${result.audit.passed}, repaired=${result.repaired})`
  );
  console.log(
    `${ANSI.bold}Total Cost:${ANSI.reset}     $${result.metrics.estCostUsd.toFixed(6)} (${result.metrics.inputTokens} in / ${result.metrics.outputTokens} out tokens)`
  );
  console.log("=".repeat(64));
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`${ANSI.red}CLI error:${ANSI.reset} ${msg}`);
  process.exit(1);
});
