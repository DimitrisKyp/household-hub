// The theme cookie, and the household currencies and timezones the settings form offers.
// Saving a theme or language to the account is in lib/services/users.ts.
import "server-only";
import { cookies } from "next/headers";
import { THEMES, type Theme } from "@/db/schema";

export { THEMES };
export type { Theme };

/** Type guard: narrows an unknown value (a cookie, a form field) to a Theme. */
export const isTheme = (value: unknown): value is Theme => (THEMES as readonly unknown[]).includes(value);
const THEME_COOKIE = "theme";

/** The theme to render, from the cookie (so pages before sign-in use it too). */
export async function currentTheme(): Promise<Theme> {
  const value = (await cookies()).get(THEME_COOKIE)?.value;
  return isTheme(value) ? value : "system";
}

/** Remembers the theme in this browser. Only callable from Server Actions. */
export async function rememberTheme(theme: Theme) {
  (await cookies()).set(THEME_COOKIE, theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
}

/** Currencies offered for a household (ISO 4217); amounts are always shown in this one currency. */
export const CURRENCIES = ["EUR", "GBP", "USD", "CHF", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "BGN", "CAD", "AUD"];

/** Every IANA timezone the server knows, e.g. "Europe/Athens". */
export const timezones = () => Intl.supportedValuesOf("timeZone");
