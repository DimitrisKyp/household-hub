import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));
const { imageTypeOf } = await import("@/lib/services/avatars");

describe("imageTypeOf", () => {
  it("knows JPEG, PNG and WebP by their first bytes", () => {
    expect(imageTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageTypeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(imageTypeOf(new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 ")]))).toBe("image/webp");
  });

  it("refuses everything else, SVG and HTML included", () => {
    expect(imageTypeOf(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(imageTypeOf(Buffer.from("<html><body>hi</body></html>"))).toBeNull();
    expect(imageTypeOf(Buffer.from("GIF89a"))).toBeNull();
    expect(imageTypeOf(Buffer.from("RIFF0000WAVE"))).toBeNull();
    expect(imageTypeOf(new Uint8Array())).toBeNull();
  });
});
