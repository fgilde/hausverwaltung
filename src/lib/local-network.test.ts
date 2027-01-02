import { describe, expect, it } from "vitest";
import { isLocalRequest, isPrivateIp } from "./local-network";

const h = (o: Record<string, string>) => new Headers(o);

describe("isPrivateIp", () => {
  it.each(["192.168.1.20", "10.0.0.5", "172.16.0.1", "172.31.255.1", "::ffff:192.168.1.20", "fd12:3456::1", "fe80::1"])("%s ist privat", (ip) => expect(isPrivateIp(ip)).toBe(true));
  it.each(["203.0.113.7", "172.15.0.1", "172.32.0.1", "192.169.0.1", "100.64.0.1", "127.0.0.1", "::1", "2001:db8::1", "::ffff:203.0.113.7", "192.168.1.20.example.test", "fd", ""])("%s ist es nicht", (ip) => expect(isPrivateIp(ip)).toBe(false));
});

describe("isLocalRequest", () => {
  it("nur wenn die ganze Kette privat ist", () => {
    expect(isLocalRequest(h({ "x-forwarded-for": "192.168.1.20" }))).toBe(true);
    expect(isLocalRequest(h({ "x-forwarded-for": "192.168.1.20, 10.0.0.2" }))).toBe(true);
    expect(isLocalRequest(h({ "x-forwarded-for": "192.168.1.20, 203.0.113.7" }))).toBe(false);
    expect(isLocalRequest(h({ "x-forwarded-for": "203.0.113.7, 192.168.1.20" }))).toBe(false);
  });
  it("nie über Cloudflare, auch wenn der Proxy nur sich selbst nennt", () => {
    expect(isLocalRequest(h({ "x-forwarded-for": "192.168.1.20", "cf-connecting-ip": "203.0.113.7" }))).toBe(false);
    expect(isLocalRequest(h({ "x-forwarded-for": "192.168.1.20", "cf-ray": "abc" }))).toBe(false);
  });
  it("ohne Adresse im Zweifel nein", () => {
    expect(isLocalRequest(undefined)).toBe(false);
    expect(isLocalRequest(h({}))).toBe(false);
  });
});
