import { lookup as dnsLookup } from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";

// Addresses a server must never be tricked into calling: loopback, private
// networks, link-local (cloud metadata), carrier-grade NAT, documentation,
// multicast and reserved ranges.
const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip);
  if (!family) return true;
  return blocked.check(ip, family === 6 ? "ipv6" : "ipv4");
}

type Lookup = (
  host: string,
  options: { all?: boolean },
  cb: (err: Error | null, address?: unknown, family?: number) => void,
) => void;

// Resolves the name and refuses it if ANY answer is internal. The address used
// to connect is the one checked here, so a second DNS answer cannot swap it.
const publicOnlyLookup: Lookup = (host, options, cb) => {
  dnsLookup(host, { all: true }, (err, answers) => {
    if (err) return cb(err);
    if (!answers.length || answers.some((a) => isBlockedAddress(a.address))) {
      return cb(new Error("Address is not allowed."));
    }
    if (options.all) return cb(null, answers);
    cb(null, answers[0].address, answers[0].family);
  });
};

export type PublicFetchOptions = { maxBytes?: number; timeoutMs?: number; maxRedirects?: number };

/**
 * Reads a public https page for text. Only https on the default port, no
 * credentials, no internal addresses (also after redirects), a size cap and a
 * time cap. Throws on anything else.
 */
export async function fetchPublicText(rawUrl: string, options: PublicFetchOptions = {}): Promise<string> {
  const { maxBytes = 1_000_000, timeoutMs = 8_000, maxRedirects = 3 } = options;
  const deadline = Date.now() + timeoutMs;
  let url = new URL(rawUrl);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.protocol !== "https:") throw new Error("Only https links are allowed.");
    if (url.username || url.password) throw new Error("Links with credentials are not allowed.");
    if (url.port && url.port !== "443") throw new Error("Only the default https port is allowed.");
    const bare = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(bare) && isBlockedAddress(bare)) throw new Error("Address is not allowed.");

    const result = await new Promise<{ status: number; location?: string; body: string }>((resolve, reject) => {
      const left = deadline - Date.now();
      if (left <= 0) return reject(new Error("Timed out."));
      const req = https.request(
        url,
        { method: "GET", lookup: publicOnlyLookup as never, timeout: left, headers: { "user-agent": "dynexa-verifier" } },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            return resolve({ status, location: res.headers.location, body: "" });
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (c: Buffer) => {
            size += c.length;
            if (size > maxBytes) return res.destroy(new Error("Response too large."));
            chunks.push(c);
          });
          res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
          res.on("error", reject);
        },
      );
      req.on("timeout", () => req.destroy(new Error("Timed out.")));
      req.on("error", reject);
      req.end();
    });
    if (result.location) {
      url = new URL(result.location, url);
      continue;
    }
    return result.body;
  }
  throw new Error("Too many redirects.");
}
