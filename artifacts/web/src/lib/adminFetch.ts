import { ADMIN_SESSION_KEY } from "./adminSession";

/** Fetch with admin Bearer token for `/api/admin` routes (except login). */
export function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (input.includes("/api/admin") && !input.includes("/api/admin/auth/login")) {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(ADMIN_SESSION_KEY) : null;
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }
  return fetch(input, { ...init, headers });
}
