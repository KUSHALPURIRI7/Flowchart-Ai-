/** Only allow returning to our own payment or admin pages after sign-in. */
export function safeNext(value: string | null): string {
  if (!value) return "/app";
  if (!/^\/(pay|admin|app|pricing)(\/|\?|$)/.test(value)) return "/app";
  if (value.startsWith("//") || value.includes("\\")) return "/app";
  return value;
}
