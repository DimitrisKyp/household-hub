// A rough "which browser on which system" from a User-Agent header, for the list of signed-in
// devices. Pure, no dependencies: a label to recognise your own devices by, not a security check
// (the header is whatever the browser, or anyone, sends).

export type DeviceInfo = { browser: string | null; os: string | null; mobile: boolean };

// Order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
const BROWSERS: [name: string, pattern: RegExp][] = [
  ["Edge", /\bEdg(e|A|iOS)?\//],
  ["Opera", /\b(OPR|Opera)\//],
  ["Samsung Internet", /\bSamsungBrowser\//],
  ["Firefox", /\b(Firefox|FxiOS)\//],
  ["Chrome", /\b(Chrome|CriOS)\//],
  ["Safari", /\bVersion\/[\d.]+.*\bSafari\//],
];

const SYSTEMS: [name: string, pattern: RegExp][] = [
  ["iOS", /\b(iPhone|iPad|iPod)\b/],
  ["Android", /\bAndroid\b/],
  ["Windows", /\bWindows\b/],
  ["macOS", /\bMac OS X\b|\bMacintosh\b/],
  ["ChromeOS", /\bCrOS\b/],
  ["Linux", /\bLinux\b/],
];

export function describeUserAgent(userAgent: string | null | undefined): DeviceInfo {
  const ua = userAgent ?? "";
  return {
    browser: BROWSERS.find(([, pattern]) => pattern.test(ua))?.[0] ?? null,
    os: SYSTEMS.find(([, pattern]) => pattern.test(ua))?.[0] ?? null,
    mobile: /\bMobile\b|\biPhone\b|\bAndroid\b.*\bMobile\b/.test(ua),
  };
}

/**
 * An IP address to show next to a device, or null when it says nothing useful (this machine, or
 * none). IPv6 is shortened the standard way ("0000:…:0001" → "::1") by the URL parser.
 */
export function displayIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  let shown = ip;
  if (ip.includes(":")) {
    try {
      shown = new URL(`http://[${ip}]`).hostname.slice(1, -1);
    } catch {
      return null;
    }
  }
  return ["::", "::1", "127.0.0.1", "0.0.0.0"].includes(shown) ? null : shown;
}
