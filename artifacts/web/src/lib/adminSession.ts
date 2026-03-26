/** Session value equals ADMIN_API_KEY on the server (sent as Bearer token). */
export const ADMIN_SESSION_KEY = "admin_api_key";

export function getAdminSession(): string | null {
  if (typeof sessionStorage === "undefined") return null;
  return sessionStorage.getItem(ADMIN_SESSION_KEY);
}

export function setAdminSession(token: string): void {
  sessionStorage.setItem(ADMIN_SESSION_KEY, token);
}

export function clearAdminSession(): void {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
}
