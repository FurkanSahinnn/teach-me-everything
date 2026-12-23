import { describe, expect, it } from "vitest";
import { isRemoteUrl, remoteHost } from "./remote-url";

describe("isRemoteUrl", () => {
  it.each([
    "https://x.io/a.png",
    "HTTP://x.io",
    "//x.io/a.png",
    "  //x.io",
    "\\\\x.io\\a",
    "/\\x.io",
    "ht\ttps://x.io",
    "https:x.io",
    "ftp://x.io",
    "wss://x.io",
  ])("treats %j as remote", (url) => expect(isRemoteUrl(url)).toBe(true));

  it.each([
    "a.png",
    "./a.png",
    "/a.png",
    "#top",
    "data:image/png;base64,AAA",
    "blob:http://localhost/1",
    "http://asset.localhost/C%3A%2Fa.png",
    "asset://localhost/a.png",
    "mailto:a@b.c",
    "",
  ])("treats %j as local", (url) => expect(isRemoteUrl(url)).toBe(false));

  it("does not take a look-alike host for the asset protocol", () => {
    expect(isRemoteUrl("http://asset.localhost.evil.io/a")).toBe(true);
    expect(isRemoteUrl("http://asset.localhost@evil.io/a")).toBe(true);
  });

  it("names the host that would be contacted", () => {
    expect(remoteHost("//user@x.io:8080/a?q=secret")).toBe("x.io:8080");
  });
});
