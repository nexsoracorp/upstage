"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, Notice, message, request } from "./shared";
export function Auth({ mode }: { mode: "login" | "register" }) {
  const router = useRouter(),
    lock = useRef(false);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const register = mode === "register";
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await request(`/api/auth/${mode}`, { email, password, locale: "en-US" });
      router.replace(register ? "/onboarding" : "/workspace");
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <div className="page two-grid auth-grid">
      <div className="auth-intro anim-enter">
        <p className="eyebrow">Growth Operator · Account access</p>
        <h1>
          {register ? (
            <>
              Your next campaign
              <br />
              <em>starts here.</em>
            </>
          ) : (
            <>
              Welcome <em>back.</em>
            </>
          )}
        </h1>
        <p className="lead">
          {register
            ? "Create an account to save your business profile and review campaigns in one place."
            : "Pick up your profile, drafts, and measured outcomes."}
        </p>
        <div className="auth-pledge">
          <strong>No card required to sign up</strong>
          <p>
            Creating an account does not subscribe you or charge a card. Paid
            campaign generation requires confirmed subscription access.
          </p>
        </div>
        <Link className="text-link" href="/sample">
          Just exploring? Try the no-account sample ↗
        </Link>
      </div>
      <section className="card auth-card anim-enter delay-1">
        <h2>{register ? "Create an account" : "Log in"}</h2>
        <form onSubmit={submit}>
          <Field label="Email">
            <input
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field
            label="Password"
            hint={register ? "Use at least 12 characters." : undefined}
          >
            <input
              type={show ? "text" : "password"}
              required
              minLength={register ? 12 : 1}
              maxLength={128}
              autoComplete={register ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <button
            className="text-button"
            type="button"
            onClick={() => setShow(!show)}
            aria-pressed={show}
          >
            {show ? "Hide" : "Show"} password
          </button>
          {error && <Notice error>{error}</Notice>}
          <div className="actions">
            <button className="button" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Log in"}
            </button>
          </div>
        </form>
        <p>
          {register ? "Already have an account?" : "Need an account?"}{" "}
          <Link href={register ? "/login" : "/register"}>
            {register ? "Log in" : "Create one"}
          </Link>
        </p>
        {!register && (
          <p>
            <Link href="/forgot-password">Forgot password?</Link>
          </p>
        )}
        {register && (
          <p className="micro">
            By creating an account you agree to the{" "}
            <Link href="/terms">terms</Link>. Read our{" "}
            <Link href="/privacy">privacy notice</Link>.
          </p>
        )}
      </section>
    </div>
  );
}
export function Recovery({
  purpose,
}: {
  purpose: "reset" | "verify" | "request";
}) {
  const [token, setToken] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setToken(
        new URLSearchParams(window.location.hash.slice(1)).get("token") || "",
      );
      if (window.location.hash)
        history.replaceState(null, "", window.location.pathname);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (purpose === "request") {
        const data = await request<{ message: string }>("/api/account/email", {
          purpose: "reset",
          email,
        });
        setSuccess(data.message);
      } else {
        await request("/api/account/complete", {
          purpose,
          token,
          ...(purpose === "reset" ? { password } : {}),
        });
        setSuccess(
          purpose === "reset"
            ? "Password updated. Log in with your new password."
            : "Email verified. Return to Account to check billing availability.",
        );
        setToken("");
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page narrow">
      <p className="eyebrow">Account access</p>
      <h1 style={{ fontSize: 40 }}>
        {purpose === "request"
          ? "Reset your password"
          : purpose === "reset"
            ? "Choose a new password"
            : "Verify your email"}
      </h1>
      <p>
        {purpose === "request"
          ? "We’ll send a one-time reset link if this account exists and account email is configured."
          : purpose === "reset"
            ? "Use at least 12 characters. Existing sessions will be signed out."
            : "Open the link in your latest verification email to confirm ownership."}
      </p>
      {success ? (
        <Notice>{success}</Notice>
      ) : (
        <form className="card" onSubmit={submit}>
          {purpose === "request" && (
            <Field label="Email">
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          )}
          {purpose === "reset" && (
            <Field label="New password">
              <input
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          )}
          {purpose !== "request" && !token && (
            <Notice>
              This link is missing its token. Open your latest account email or
              request a new link.
            </Notice>
          )}
          {error && <Notice error>{error}</Notice>}
          <button
            className="button"
            disabled={busy || (purpose !== "request" && !token)}
          >
            {busy
              ? "Please wait…"
              : purpose === "request"
                ? "Send reset link"
                : purpose === "reset"
                  ? "Save password"
                  : "Verify email"}
          </button>
        </form>
      )}
      <div className="actions">
        <Link href="/login">Log in</Link>
        <Link href="/account">Account & billing</Link>
        {purpose === "reset" && (
          <Link href="/forgot-password">Request another link</Link>
        )}
      </div>
    </div>
  );
}
