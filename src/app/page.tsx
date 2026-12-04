import { PACK_LIST } from "@/lib/packs";

export default function Home() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center px-6 py-16">
      <div className="max-w-3xl w-full space-y-8">
        <div className="space-y-3">
          <p className="text-xs font-mono uppercase tracking-widest text-emerald-400">
            BUILD 2036 • Autonomous Decision Council
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-white">
            CouncilAI
          </h1>
          <p className="text-zinc-400 text-base leading-relaxed">
            Multi-agent planning, adversarial 2036 stress-testing, cross-provider
            grounding audit, and interactive decision synthesis.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {PACK_LIST.map((pack) => (
            <div
              key={pack.id}
              className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2"
            >
              <div className="text-xs font-mono text-zinc-500">{pack.id}</div>
              <h2 className="text-sm font-medium text-zinc-100">{pack.name}</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {pack.tagline}
              </p>
            </div>
          ))}
        </div>

        <p className="text-xs font-mono text-zinc-500">
          Foundation active • Health endpoint: /api/health
        </p>
      </div>
    </main>
  );
}
