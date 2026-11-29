import { FormEvent, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button, Input } from "../components/ui";
import { useAuth } from "../hooks/useAuth";
import { useBranding } from "../lib/branding";
import { ApiError } from "../services/api";

export function LoginPage() {
  const { user, ready, login } = useAuth();
  const branding = useBranding();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (ready && user) return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextUsername = String(form.get("username") || username).trim();
    const nextPassword = String(form.get("password") || password);
    setUsername(nextUsername);
    setPassword(nextPassword);
    setPending(true);
    setError("");
    try {
      await login(nextUsername, nextPassword);
      navigate("/");
    } catch (caught) {
      setError(caught instanceof ApiError && caught.message ? caught.message : "نام کاربری یا رمز عبور نادرست است.");
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
      <div className="w-full max-w-[420px] rounded-[24px] bg-surface p-8 shadow-soft">
        <div className="flex flex-col items-center text-center">
          {branding.logo_data_url ? (
            <img
              src={branding.logo_data_url}
              alt={branding.brand_eyebrow}
              className="h-16 w-16 rounded-2xl border border-line bg-elevated object-contain p-1.5 shadow-sm"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-2xl font-black text-on-accent shadow-md">
              {branding.logo_text}
            </div>
          )}
          <div className="mt-3 text-[11px] font-semibold tracking-brand text-accent">{branding.brand_eyebrow}</div>
          <h1 className="mt-2 text-center text-2xl font-semibold tracking-tight text-ink">{branding.login_title}</h1>
        </div>
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <Input
            autoFocus
            name="username"
            autoComplete="username"
            placeholder="نام کاربری"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
          <Input
            type="password"
            name="password"
            autoComplete="current-password"
            placeholder="رمز عبور"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {error ? <div className="text-sm text-rose">{error}</div> : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "در حال ورود..." : "ورود"}
          </Button>
        </form>
      </div>
    </div>
  );
}
