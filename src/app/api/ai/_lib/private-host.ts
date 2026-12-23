// SSRF gate for the research proxy: literal private addresses, local names and
// public names that resolve to a private address. A name that changes its
// answer between this check and the fetch is not covered.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

// BlockList applies the IPv4 rules to IPv4-mapped IPv6 addresses as well.
const isBlockedAddress = (address: string): boolean =>
  blocked.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");

export async function isPrivateHost(hostname: string): Promise<boolean> {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host)) return isBlockedAddress(host);
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    return true;
  }
  try {
    const answers = await lookup(host, { all: true });
    return answers.some((a) => isBlockedAddress(a.address));
  } catch {
    // Unresolvable: let fetch report the real network error.
    return false;
  }
}
