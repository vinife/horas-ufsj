"use client";

import * as React from "react";
import type { AdminPermissions } from "@/lib/auth/permissions";

export type AuthStatus = "loading" | "authed" | "guest";

export type AuthUser = {
  id: string;
  name?: string;
  email?: string;
  provider: "google" | "institucional" | "demo";
  role: "student" | "admin";
  accessStatus: "PENDING" | "APPROVED" | "REJECTED";
  permissions: AdminPermissions;
  hasAnyAdminPermission: boolean;
  responsibleEmails: string[];
  /** Chaves de onboarding já vistas (ver lib/schemas/onboarding.schema.ts). */
  onboardingSeen: string[];
};

type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
};

const GUEST_STATE: AuthState = { status: "guest", user: null };

const AuthContext = React.createContext<AuthState>(GUEST_STATE);

type AuthProviderProps = {
  user: AuthUser;
  children: React.ReactNode;
};

/**
 * Disponibiliza para os componentes cliente o usuário carregado no Server
 * Component da página. Usa Context (e não uma store global) para que o valor
 * venha pronto no primeiro render, sem setState durante a renderização e sem
 * vazar estado entre requests no servidor.
 */
export function AuthProvider({ user, children }: AuthProviderProps) {
  const value = React.useMemo<AuthState>(
    () => ({ status: "authed", user }),
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return React.useContext(AuthContext);
}
