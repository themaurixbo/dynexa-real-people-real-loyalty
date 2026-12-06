import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/lib/errors.js";
import { limit, resetLimits } from "../src/lib/limits.js";
import { fetchPublicText, isBlockedAddress } from "../src/lib/net.js";

test("internal and reserved addresses are refused, public ones are not", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "not-an-ip",
  ]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"]) {
    assert.equal(isBlockedAddress(ip), false, ip);
  }
});

test("the verifier will not fetch internal, plain-http, credentialed or odd-port links", async () => {
  for (const url of [
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://169.254.169.254/latest/meta-data/",
    "https://localhost/",
    "http://example.com/",
    "https://user:pass@example.com/",
    "https://example.com:8443/",
    "file:///etc/passwd",
  ]) {
    await assert.rejects(fetchPublicText(url), undefined, url);
  }
});

test("a rate limit lets max calls through, then answers 429, then resets", () => {
  resetLimits();
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) limit("k", 3, 1000, t);
  assert.throws(() => limit("k", 3, 1000, t + 10), (e) => e instanceof HttpError && e.statusCode === 429);
  limit("other", 3, 1000, t + 10);
  limit("k", 3, 1000, t + 1001);
});
