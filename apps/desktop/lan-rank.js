"use strict";
// Which network address the phone's QR code carries: the ranking of this PC's IPv4 interfaces.
// Pure: main.js gives it the interfaces (os.networkInterfaces) and the default-route adapter's name.

/** Adapter names that never carry the phone's Wi-Fi: VMs, Hyper-V/WSL switches, VPNs, Bluetooth. */
const VIRTUAL_IFACE = /virtual|vmware|vmnet|vethernet|hyper-v|wsl|docker|tailscale|zerotier|hamachi|loopback|bluetooth|npcap|host-only|virtualbox|vbox|tun|tap|wireguard|openvpn|cisco|anyconnect|globalprotect|fortissl|pulse/i;
/** Carrier-grade NAT, VirtualBox host-only and link-local addresses: a phone on the Wi-Fi cannot reach them. */
const CGNAT_OR_VBOX = /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.56\.|169\.254\.)/;

/** The external IPv4 addresses, as { name, address }, from what os.networkInterfaces() returns. */
function ipv4Interfaces(netIfaces) {
  const out = [];
  for (const [name, list] of Object.entries(netIfaces || {})) {
    for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push({ name, address: i.address });
  }
  return out;
}

/** Interfaces ranked for the phone: default-route adapter first, Wi-Fi next, real Ethernet, then the rest; virtual ones last. */
function rankInterfaces(list, def) {
  const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
  const score = (i) => {
    let s = 0;
    if (def && i.name === def) s += 100;
    if (/wi-?fi|wlan|wireless|en0/i.test(i.name)) s += 40;
    else if (/^ethernet\b|^eth|^en\d/i.test(i.name)) s += 20;
    if (isPrivate(i.address)) s += 10;
    if (VIRTUAL_IFACE.test(i.name) || CGNAT_OR_VBOX.test(i.address)) s -= 200;
    return s;
  };
  return list
    .map((i) => ({ ...i, score: score(i) }))
    .sort((a, b) => b.score - a.score);
}

module.exports = { VIRTUAL_IFACE, CGNAT_OR_VBOX, ipv4Interfaces, rankInterfaces };
