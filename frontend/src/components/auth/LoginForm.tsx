"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ApiError } from "@/services/api/client";
import { login } from "@/services/api/auth";
import { PasswordField, TextField } from "./AuthFields";

type LoginFormErrors = {
  email?: string;
  password?: string;
};

type LoginFormProps = {
  reason?: string;
  redirectTo?: string;
};

function validateLoginInput(email: string, password: string): LoginFormErrors {
  const errors: LoginFormErrors = {};

  if (!email.trim()) {
    errors.email = "Email is required.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  if (!password) {
    errors.password = "Password is required.";
  }

  return errors;
}

function getSafeRedirectPath(rawRedirect?: string): string {
  if (!rawRedirect || !rawRedirect.startsWith("/") || rawRedirect.startsWith("//")) {
    return "/dashboard";
  }

  return rawRedirect;
}

function getReasonNotice(reason?: string): string | null {
  if (reason === "auth_required") {
    return "Live Session mode requires a local JWT token. Sign in below, or explore the platform in Demo Replay mode.";
  }

  if (reason === "session_expired") {
    return "Your locally stored token appears expired or invalid. Sign in again to resume live access.";
  }

  if (reason === "signed_out") {
    return "Your local session token has been cleared from this browser.";
  }

  return null;
}

export function LoginForm({ reason, redirectTo }: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<LoginFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const safeRedirect = getSafeRedirectPath(redirectTo);
  const reasonNotice = getReasonNotice(reason);

  const canSubmit = useMemo(
    () => !isSubmitting && !isSuccess,
    [isSubmitting, isSuccess],
  );

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setIsNetworkError(false);

    const validationErrors = validateLoginInput(email, password);
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      await login({
        email: email.trim(),
        password,
      });
      setIsSuccess(true);
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message);
        setIsNetworkError(error.isNetworkError);
      } else if (error instanceof Error) {
        setSubmitError(error.message);
      } else {
        setSubmitError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      {reasonNotice && !isSuccess ? (
        <div
          role="status"
          className="rounded-xl border border-sky-400/25 bg-sky-400/10 px-3.5 py-3 text-xs leading-5 text-sky-100"
        >
          {reasonNotice}
        </div>
      ) : null}

      <TextField
        label="Email"
        type="email"
        value={email}
        autoComplete="email"
        placeholder="you@company.com"
        onChange={(value) => {
          setEmail(value);
          if (errors.email) {
            setErrors((prev) => ({ ...prev, email: undefined }));
          }
        }}
        error={errors.email}
      />

      <PasswordField
        label="Password"
        value={password}
        placeholder="Enter your password"
        autoComplete="current-password"
        onChange={(value) => {
          setPassword(value);
          if (errors.password) {
            setErrors((prev) => ({ ...prev, password: undefined }));
          }
        }}
        error={errors.password}
        visible={showPassword}
        onToggleVisibility={() => setShowPassword((value) => !value)}
      />

      {submitError ? (
        <div
          role="alert"
          className={`rounded-xl border px-3.5 py-3 text-sm ${
            isNetworkError
              ? "border-amber-400/30 bg-amber-400/10 text-amber-100"
              : "border-rose-400/30 bg-rose-400/10 text-rose-100"
          }`}
        >
          <p className="font-medium">
            {isNetworkError ? "Backend unavailable" : "Sign-in failed"}
          </p>
          <p className="mt-1 text-xs leading-5 opacity-90">{submitError}</p>
          {isNetworkError ? (
            <p className="mt-2 text-xs text-amber-200/90">
              Need to inspect the UI offline?{" "}
              <Link
                href="/dashboard?mode=mock"
                className="font-medium underline underline-offset-2 hover:text-white"
              >
                Open Demo Replay
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      {isSuccess ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-3 text-sm text-emerald-100"
        >
          <p className="font-medium">Signed in successfully</p>
          <p className="mt-1 text-xs text-emerald-200/90">
            JWT token saved locally for authenticated API and WebSocket requests.
          </p>
          <Link
            href={safeRedirect}
            className="mt-2.5 inline-flex items-center text-xs font-semibold text-emerald-200 underline underline-offset-2 hover:text-white"
          >
            Continue to Dashboard →
          </Link>
        </div>
      ) : null}

      <button
        type="submit"
        disabled={!canSubmit}
        className="fm-btn-primary inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
