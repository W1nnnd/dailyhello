import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";

import { apiFetch, postJson, TOKEN_KEY, UNAUTHORIZED_EVENT } from "../api/client";
import type { LoginIn, SeniorLoginIn, TokenOut, UpdateMeIn, UserOut } from "../api/types";
import { Lang, useAccountLanguage } from "../i18n";

interface AuthState {
  user: UserOut | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserOut>;
  loginSenior: (phone: string, pin: string) => Promise<UserOut>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserOut | null>(null);
  const [loading, setLoading] = useState(() => sessionStorage.getItem(TOKEN_KEY) !== null);

  useEffect(() => {
    if (!sessionStorage.getItem(TOKEN_KEY)) return;
    apiFetch<UserOut>("/api/auth/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const signIn = useCallback(async (path: string, body: LoginIn | SeniorLoginIn) => {
    const res = await postJson<TokenOut>(path, body);
    sessionStorage.setItem(TOKEN_KEY, res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const login = useCallback((email: string, password: string) => signIn("/api/auth/login", { email, password }), [signIn]);

  const loginSenior = useCallback((phone: string, pin: string) => signIn("/api/auth/senior-login", { phone, pin }), [signIn]);

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }, []);

  // A switch while signed in is saved to the account. If the save fails, the new language stays on screen and
  // nothing more is said: the browser keeps the choice until the next sign-in.
  const saveLanguage = useCallback((language: Lang) => {
    setUser((u) => u && { ...u, language });
    const body: UpdateMeIn = { language };
    postJson<UserOut>("/api/auth/me", body, "PATCH").catch(() => undefined);
  }, []);

  // Signed in, the account's language wins.
  useAccountLanguage(user?.language, user ? saveLanguage : null);

  return <AuthContext.Provider value={{ user, loading, login, loginSenior, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
