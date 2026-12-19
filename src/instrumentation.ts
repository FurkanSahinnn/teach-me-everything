export async function register() {
  if (process.env.NODE_ENV === "development" && process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureWorkspaceRoutes } = await import("./lib/utils/dev-workspace-routes");
    // Next's watcher needs server initialization to finish before it can
    // publish an updated route table. Awaiting the rescan here would block it.
    void ensureWorkspaceRoutes().catch((error) => {
      console.warn("[dev] Unable to verify workspace routes.", error);
    });
  }
}
