import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));
vi.mock("@/i18n/server", () => ({ getLocale: async () => "en", getTranslations: async () => (key: string) => key }));
const { sendPasswordResetEmail } = await import("@/lib/email");

const recipient = { to: "maria@example.com", name: "Maria", url: "https://example.com/reset" };

describe("sending email", () => {
  const log = vi.spyOn(console, "error");
  beforeEach(() => {
    vi.stubEnv("SMTP_URL", "smtp://localhost");
    log.mockReset().mockImplementation(() => {});
    sendMail.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("logs a failed email as a server_error without the address, and still throws", async () => {
    const error = Object.assign(new Error("550 rejected <maria@example.com>"), { code: "EENVELOPE", responseCode: 550 });
    sendMail.mockRejectedValue(error);
    await expect(sendPasswordResetEmail(recipient)).rejects.toBe(error);

    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).not.toContain("maria@example.com");
    expect(JSON.parse(line)).toMatchObject({
      event: "server_error",
      source: "email",
      email: "reset",
      message: "550 rejected <[recipient]>",
      code: "EENVELOPE",
      responseCode: 550,
    });
  });

  it("logs nothing when the email is sent", async () => {
    sendMail.mockResolvedValue({});
    await sendPasswordResetEmail(recipient);
    expect(sendMail).toHaveBeenCalledOnce();
    expect(log).not.toHaveBeenCalled();
  });
});
