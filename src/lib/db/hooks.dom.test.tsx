// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { useCrossAnalysis } from "./hooks";

vi.mock("./cross-analyses", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./cross-analyses")>()),
  getCrossAnalysis: async (id: string) => (id === "x" ? { id } : undefined),
}));

afterEach(cleanup);

it("is loading, not missing, while another comparison is being read", async () => {
  const { result, rerender } = renderHook(({ id }: { id: string | undefined }) => useCrossAnalysis(id), {
    initialProps: { id: undefined as string | undefined },
  });
  await waitFor(() => expect(result.current).toBeNull());
  rerender({ id: "x" });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toEqual({ id: "x" }));
  rerender({ id: "gone" });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toBeNull());
});
