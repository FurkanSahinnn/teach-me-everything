import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  WebCitationChip,
  citationDomainLabel,
} from "./WebCitationChip";
import type { WebCitation } from "@/lib/ai/web-search/types";

const citation: WebCitation = {
  result: {
    url: "https://www.example.com/article?id=42",
    title: "Latest on quantum computing",
    snippet: "A breakthrough was announced this week …",
    provider: "anthropic",
    publishedAt: "2026-05-11",
  },
  messageBlockIndex: 0,
};

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("citationDomainLabel", () => {
  it("strips www. and trailing path", () => {
    expect(citationDomainLabel("https://www.example.com/x/y")).toBe(
      "example.com",
    );
  });

  it("leaves bare hosts untouched", () => {
    expect(citationDomainLabel("https://arxiv.org/abs/2401.12345")).toBe(
      "arxiv.org",
    );
  });

  it("falls back to the raw string on malformed input", () => {
    expect(citationDomainLabel("not a url")).toBe("not a url");
  });
});

describe("WebCitationChip", () => {
  it("renders the domain label and forwards click events", async () => {
    const onActivate = vi.fn();
    const user = userEvent.setup();
    render(<WebCitationChip citation={citation} onActivate={onActivate} />);

    const chip = screen.getByTestId("web-citation-chip");
    expect(chip).toHaveTextContent("example.com");
    expect(chip).toHaveAttribute(
      "data-citation-url",
      "https://www.example.com/article?id=42",
    );

    await user.click(chip);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledWith(citation);
  });

  it("renders the numeric index when provided", () => {
    render(
      <WebCitationChip
        citation={citation}
        onActivate={() => {}}
        index={3}
      />,
    );
    expect(screen.getByTestId("web-citation-chip")).toHaveTextContent("3");
  });

  it("omits the numeric index when not provided", () => {
    render(<WebCitationChip citation={citation} onActivate={() => {}} />);
    // Domain still rendered, but no 1/2/3 marker.
    const chip = screen.getByTestId("web-citation-chip");
    expect(chip).toHaveTextContent("example.com");
    expect(chip).not.toHaveTextContent(/^\d+/);
  });

  it("never requests a favicon from a third party", () => {
    const withIcon: WebCitation = {
      ...citation,
      result: { ...citation.result, faviconUrl: "https://example.com/favicon.ico" },
    };
    const { container } = render(
      <WebCitationChip citation={withIcon} onActivate={() => {}} />,
    );
    expect(container.querySelector("img")).toBeNull();
  });
});
