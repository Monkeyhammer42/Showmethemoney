import React, { useState } from "react";
import { Link, useLocation } from "wouter";
import { Container } from "@/components/shared";
import { setAdminSession } from "@/lib/adminSession";
import { Loader2, Shield } from "lucide-react";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

export default function AdminLogin() {
  const [, setLocation] = useLocation();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Login failed");
        return;
      }
      setAdminSession(password);
      setLocation("/admin/watchlist");
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="border-b border-border bg-white">
        <Container className="py-4">
          <Link href="/" className="text-sm font-medium text-muted-foreground hover:text-foreground">
            ← Back to site
          </Link>
        </Container>
      </div>
      <Container className="flex-1 flex items-center justify-center py-16">
        <div className="w-full max-w-md rounded-xl border border-border bg-white p-8 shadow-sm">
          <div className="flex items-center gap-2 mb-2">
            <Shield className="w-6 h-6 text-primary" />
            <h1 className="text-xl font-semibold text-foreground">Admin sign-in</h1>
          </div>
          <p className="text-sm text-muted-foreground mb-6">
            Enter the admin key configured as <code className="text-xs bg-slate-100 px-1 rounded">ADMIN_API_KEY</code> on the API
            server.
          </p>
          <form onSubmit={onSubmit} className="space-y-4">
            <label className="block">
              <span className="text-sm font-medium text-foreground">Admin key</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
                required
              />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Sign in
            </button>
          </form>
        </div>
      </Container>
    </div>
  );
}
