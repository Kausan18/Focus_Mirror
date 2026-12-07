import { findJwtInUnknownPayload, saveJwt } from "@/lib/auth/jwt";
import type { LoginResponse, RegisterResponse, UserResponse } from "@/types/api";
import { apiRequest } from "./client";

export type LoginFormPayload = {
  email: string;
  password: string;
};

export type RegisterFormPayload = {
  name: string;
  email: string;
  password: string;
};

const AUTH_FIELD_ENV = {
  NEXT_PUBLIC_AUTH_LOGIN_EMAIL_FIELD:
    process.env.NEXT_PUBLIC_AUTH_LOGIN_EMAIL_FIELD,
  NEXT_PUBLIC_AUTH_LOGIN_PASSWORD_FIELD:
    process.env.NEXT_PUBLIC_AUTH_LOGIN_PASSWORD_FIELD,
  NEXT_PUBLIC_AUTH_REGISTER_NAME_FIELD:
    process.env.NEXT_PUBLIC_AUTH_REGISTER_NAME_FIELD,
  NEXT_PUBLIC_AUTH_REGISTER_EMAIL_FIELD:
    process.env.NEXT_PUBLIC_AUTH_REGISTER_EMAIL_FIELD,
  NEXT_PUBLIC_AUTH_REGISTER_PASSWORD_FIELD:
    process.env.NEXT_PUBLIC_AUTH_REGISTER_PASSWORD_FIELD,
} as const;

type AuthFieldEnvName = keyof typeof AUTH_FIELD_ENV;

function getRequiredFieldName(envName: AuthFieldEnvName): string {
  const fieldName = AUTH_FIELD_ENV[envName];

  if (!fieldName) {
    throw new Error(
      `Missing ${envName}. Set this env variable to the exact backend request field name from Build_Log.`,
    );
  }

  return fieldName;
}

function mapLoginRequestBody(payload: LoginFormPayload): Record<string, string> {
  const emailField = getRequiredFieldName("NEXT_PUBLIC_AUTH_LOGIN_EMAIL_FIELD");
  const passwordField = getRequiredFieldName(
    "NEXT_PUBLIC_AUTH_LOGIN_PASSWORD_FIELD",
  );

  return {
    [emailField]: payload.email,
    [passwordField]: payload.password,
  };
}

function mapRegisterRequestBody(
  payload: RegisterFormPayload,
): Record<string, string> {
  const nameField = getRequiredFieldName("NEXT_PUBLIC_AUTH_REGISTER_NAME_FIELD");
  const emailField = getRequiredFieldName(
    "NEXT_PUBLIC_AUTH_REGISTER_EMAIL_FIELD",
  );
  const passwordField = getRequiredFieldName(
    "NEXT_PUBLIC_AUTH_REGISTER_PASSWORD_FIELD",
  );

  return {
    [nameField]: payload.name,
    [emailField]: payload.email,
    [passwordField]: payload.password,
  };
}

export async function login(payload: LoginFormPayload): Promise<LoginResponse> {
  const response = await apiRequest<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: mapLoginRequestBody(payload),
  });

  const token = findJwtInUnknownPayload(response);
  if (!token) {
    throw new Error(
      "Login succeeded but JWT token was not found in the response payload.",
    );
  }

  saveJwt(token);
  return response;
}

export async function register(
  payload: RegisterFormPayload,
): Promise<RegisterResponse> {
  return apiRequest<RegisterResponse>("/api/auth/register", {
    method: "POST",
    body: mapRegisterRequestBody(payload),
  });
}

export async function getCurrentUser(jwt: string): Promise<UserResponse> {
  return apiRequest<UserResponse>("/api/auth/me", {
    method: "GET",
    jwt,
  });
}
