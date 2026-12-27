export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if ((process.env.DATABASE_URL?.trim() ?? "") === "") return;
  // Give the server a moment to finish starting, then clean up runs interrupted by the restart.
  setTimeout(() => {
    import("./lib/recovery")
      .then((m) => m.recoverInterruptedRuns())
      .catch((error: unknown) => {
        console.error("startup recovery failed:", error instanceof Error ? error.message : error);
      });
  }, 3000).unref?.();
}
