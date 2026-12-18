// Server startup hook for Next.js (standalone and dev runs without Electron):
// installs the single-point offline guard so FILOW_OFFLINE=1 blocks outbound calls.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { installOfflineGuard } = await import("@/lib/offlineGuard");
    installOfflineGuard();
  }
}
