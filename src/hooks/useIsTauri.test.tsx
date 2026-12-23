// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { _setTauriEnvForTests } from "@/lib/tauri/env";
import { useIsTauri } from "./useIsTauri";

function Probe() {
  return <p>{useIsTauri() ? "desktop" : "web"}</p>;
}

afterEach(() => _setTauriEnvForTests(null));

it("matches the exported page first, then shows the desktop version", async () => {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<Probe />);
  expect(container.textContent).toBe("web");

  _setTauriEnvForTests(true);
  const onRecoverableError = vi.fn();
  await act(async () => {
    hydrateRoot(container, <Probe />, { onRecoverableError });
  });
  expect(container.textContent).toBe("desktop");
  expect(onRecoverableError).not.toHaveBeenCalled();
});
