import fs from "node:fs/promises";
import path from "node:path";
import { PackId, RunRecord, RunRecordSchema } from "@/lib/contracts";

export const RECORDED_RUNS_DIR = path.join(
  process.cwd(),
  "data",
  "recorded-runs"
);

export interface ReplaySummary {
  id: string;
  packId: PackId;
  title: string;
  createdAt: string;
}

export interface LoadedReplay {
  id: string;
  record: RunRecord;
}

export async function listRecordedRuns(
  dir: string = RECORDED_RUNS_DIR
): Promise<LoadedReplay[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }

  const jsonFiles = entries
    .filter((name) => name.toLowerCase().endsWith(".json"))
    .sort((a, b) => a.localeCompare(b));

  const results: LoadedReplay[] = [];

  for (const filename of jsonFiles) {
    const filePath = path.join(dir, filename);
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsedJson = JSON.parse(raw) as unknown;
      const parsed = RunRecordSchema.safeParse(parsedJson);
      if (!parsed.success) {
        continue;
      }
      results.push({
        id: filename.replace(/\.json$/i, ""),
        record: parsed.data,
      });
    } catch {
      // Skip malformed files
    }
  }

  return results;
}

export async function getReplaySummaries(
  dir: string = RECORDED_RUNS_DIR
): Promise<ReplaySummary[]> {
  const loaded = await listRecordedRuns(dir);
  return loaded.map(({ id, record }) => ({
    id,
    packId: record.packId,
    title: record.title,
    createdAt: record.createdAt,
  }));
}

export async function findRecordedRun(
  params: { packId: PackId; replayId?: string },
  dir: string = RECORDED_RUNS_DIR
): Promise<LoadedReplay | null> {
  const loaded = await listRecordedRuns(dir);
  if (loaded.length === 0) return null;

  if (params.replayId) {
    const exact = loaded.find(
      (item) =>
        item.id === params.replayId || item.record.runId === params.replayId
    );
    return exact ?? null;
  }

  const preferredId = `${params.packId}-0`;
  const preferred = loaded.find((item) => item.id === preferredId);
  if (preferred) return preferred;

  return loaded.find((item) => item.record.packId === params.packId) ?? null;
}
