import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { ipv4Interfaces, rankInterfaces } = require("./lan-rank.js");

describe("ipv4Interfaces", () => {
  it("keeps the external IPv4 addresses only", () => {
    expect(ipv4Interfaces({
      "Wi-Fi": [{ family: "IPv6", address: "fe80::1", internal: false }, { family: "IPv4", address: "192.168.1.20", internal: false }],
      "Loopback Pseudo-Interface 1": [{ family: "IPv4", address: "127.0.0.1", internal: true }],
      Empty: undefined,
    })).toEqual([{ name: "Wi-Fi", address: "192.168.1.20" }]);
    expect(ipv4Interfaces(undefined)).toEqual([]);
  });
});

describe("rankInterfaces: the address the phone's QR code carries", () => {
  const names = (list: { name: string }[]) => list.map((i) => i.name);
  it("the default-route adapter first, then Wi-Fi, real Ethernet, the rest; virtual ones last", () => {
    const list = [
      { name: "vEthernet (WSL)", address: "172.20.0.1" },
      { name: "Ethernet", address: "192.168.1.5" },
      { name: "Other", address: "8.8.8.8" },
      { name: "Wi-Fi", address: "192.168.1.20" },
      { name: "VirtualBox Host-Only Network", address: "192.168.56.1" },
    ];
    expect(names(rankInterfaces(list, ""))).toEqual(["Wi-Fi", "Ethernet", "Other", "vEthernet (WSL)", "VirtualBox Host-Only Network"]);
    expect(names(rankInterfaces(list, "Ethernet")).slice(0, 2)).toEqual(["Ethernet", "Wi-Fi"]);
  });
  it("every kind of virtual adapter goes below zero", () => {
    for (const name of ["VMware Network Adapter VMnet8", "Bluetooth Network Connection", "vEthernet (Default Switch)", "Hyper-V Virtual Ethernet Adapter", "Docker NAT", "ZeroTier One", "WireGuard Tunnel", "OpenVPN TAP-Windows6", "Cisco AnyConnect", "Npcap Loopback Adapter"])
      expect(rankInterfaces([{ name, address: "192.168.1.9" }], "")[0].score, name).toBeLessThan(0);
  });
  it("scores: virtual and unreachable addresses go below zero (the menu marks them)", () => {
    const r = rankInterfaces([
      { name: "Wi-Fi", address: "192.168.1.20" },
      { name: "Tailscale", address: "100.101.1.2" },
      { name: "Ethernet 2", address: "169.254.3.4" },
    ], "Wi-Fi");
    expect(r.map((i: { name: string; score: number }) => [i.name, i.score])).toEqual([["Wi-Fi", 150], ["Ethernet 2", -180], ["Tailscale", -200]]);
  });
});
