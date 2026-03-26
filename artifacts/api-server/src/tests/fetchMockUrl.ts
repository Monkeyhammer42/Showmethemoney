/** Normalize fetch() first argument (string | URL | Request-like) to a URL string. */
export function fetchInputUrl(input: string | URL | { url: string }): string {
  if (typeof input === "string") return input;
  if (typeof URL !== "undefined" && input instanceof URL) return input.href;
  if (typeof input === "object" && input !== null && "url" in input) return input.url;
  return String(input);
}
