import { NextResponse } from "next/server";
import os from "node:os";
import { OLLAMA_URL } from "@/lib/decide/clef";
import { recommendProfile } from "@filow/core";
import { installedModels } from "@/lib/buddy/providers";
import { cpuPercent, gpuInfo, loadedModels, machineInfo, ramInfo } from "@/lib/sysinfo";

export const dynamic = "force-dynamic";

/** Live resources for the Settings dashboard: CPU, RAM, GPU memory and where each loaded model runs. */
export async function GET() {
  // The installed models count too: one already downloaded needs no free disk (R643).
  const [cpu, gpu, loaded, installed] = await Promise.all([cpuPercent(), gpuInfo(), loadedModels(OLLAMA_URL()), installedModels()]);
  const ram = ramInfo();
  return NextResponse.json({
    at: Date.now(),
    cpu: { pct: cpu, cores: os.cpus().length, model: os.cpus()[0]?.model ?? "" },
    ram,
    gpu,
    loaded,
    setup: recommendProfile(machineInfo(gpu, installed)),
  });
}
