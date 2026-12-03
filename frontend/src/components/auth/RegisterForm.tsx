"use client";

import Link from "next/link";
import { useState } from "react";
import { ApiError } from "@/services/api/client";
import { register } from "@/services/api/auth";
import { PasswordField, TextField } from "./AuthFields";

type RegisterFormErrors = {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

function validateRegisterInput(
  name: string,
  email: string,
  password: string,
  confirmPassword: string,
): RegisterFormErrors {
  const errors: RegisterFormErrors = {};

  if (!name.trim()) {
    errors.name = "Name is required.";
  }

  if (!email.trim()) {
    errors.email = "Email is required.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  if (!password) {
    errors.password = "Password is required.";
  } else if (password.length < 8) {
    errors.password = "Use at least 8 characters.";
  }

  if (!confirmPassword) {
    errors.confirmPassword = "Confirm your password.";
  } else if (confirmPassword !== password) {
    errors.confirmPassword = "Passwords do not match.";
  }

  return errors;
}

export function RegisterForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [errors, setErrors] = useState<RegisterFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setIsNetworkError(false);
    setIsSuccess(false);

    const validationErrors = validateRegisterInput(
      name,
      email,
      password,
      confirmPassword,
    );
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      await register({
        name: name.trim(),
        email: email.trim(),
        password,
      });

      setIsSuccess(true);
      setName("");
      setEmail("");
      setPassword("");
      setConfirmPassword("");
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message);
        setIsNetworkError(error.isNetworkError);
      } else if (error instanceof Error) {
        setSubmitError(error.message);
      } else {
        setSubmitError("Unable to create account right now. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      <TextField
        label="Full name"
        value={name}
        autoComplete="name"
        placeholder="Alex Johnson"
        onChange={(value) => {
          setName(value);
          if (errors.name) {
            setErrors((prev) => ({ ...prev, name: undefined }));
          }
        }}
        error={errors.name}
      />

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
        placeholder="At least 8 characters"
        autoComplete="new-password"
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

      <PasswordField
        label="Confirm password"
        value={confirmPassword}
        placeholder="Re-enter your password"
        autoComplete="new-password"
        onChange={(value) => {
          setConfirmPassword(value);
          if (errors.confirmPassword) {
            setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
          }
        }}
        error={errors.confirmPassword}
        visible={showConfirmPassword}
        onToggleVisibility={() => setShowConfirmPassword((value) => !value)}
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
            {isNetworkError ? "Backend unavailable" : "Registration failed"}
          </p>
          <p className="mt-1 text-xs leading-5 opacity-90">{submitError}</p>
          {isNetworkError ? (
            <p className="mt-2 text-xs text-amber-200/90">
              No account was created locally. Retry when the API is online, or{" "}
              <Link
                href="/dashboard?mode=mock"
                className="font-medium underline underline-offset-2 hover:text-white"
              >
                open Demo Replay
              </Link>
              .
            </p>
          ) : null}
        </div>
      ) : null}

      {isSuccess ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-3 text-sm text-emerald-100"
        >
          <p className="font-medium">Account created successfully</p>
          <p className="mt-1 text-xs text-emerald-200/90">
            Your FocusMirror account is ready.
          </p>
          <Link
            href="/login"
            className="mt-2.5 inline-flex items-center text-xs font-semibold text-emerald-200 underline underline-offset-2 hover:text-white"
          >
            Continue to Sign in →
          </Link>
        </div>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="fm-btn-primary inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting ? "Creating account..." : "Create account"}
      </button>
    </form>
  );
}
