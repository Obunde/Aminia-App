"use client";

import React, { createContext, useCallback, useContext, useState } from "react";

export type UserRole = "ADMIN" | "BUYER" | "SELLER";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
  phoneNumberMasked?: string | null;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  isAdminTokenMode: boolean;
  setSession: (token: string, user: AuthUser, isAdminTokenMode?: boolean) => void;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Kept strictly in React memory (never persisted to localStorage or sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isAdminTokenMode, setIsAdminTokenMode] = useState(false);

  const setSession = useCallback(
    (nextToken: string, nextUser: AuthUser, adminTokenMode = false) => {
      setToken(nextToken);
      setUser(nextUser);
      setIsAdminTokenMode(adminTokenMode);
    },
    []
  );

  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
    setIsAdminTokenMode(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{ token, user, isAdminTokenMode, setSession, clearSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
