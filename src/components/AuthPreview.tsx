import React, { useState } from "react";
import { AlertTriangle, Lock, Mail, Phone, User } from "lucide-react";

export type PreviewRole = "ADMIN" | "BUYER" | "SELLER";

export function AuthPreview({
  onAuthenticated,
}: {
  onAuthenticated: (role: PreviewRole, email: string, displayName: string) => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginRoleHint, setLoginRoleHint] = useState<PreviewRole>("BUYER");

  const [regRole, setRegRole] = useState<"BUYER" | "SELLER">("BUYER");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!loginEmail.includes("@") || !loginPassword.trim()) {
      setErrorMsg("Enter a valid email address and password.");
      return;
    }
    const inferredRole: PreviewRole = loginEmail.toLowerCase().includes("admin")
      ? "ADMIN"
      : loginEmail.toLowerCase().includes("seller") ||
          loginEmail.toLowerCase().includes("studio")
        ? "SELLER"
        : loginRoleHint;
    onAuthenticated(
      inferredRole,
      loginEmail.trim(),
      loginEmail.split("@")[0] || "AMINIA User"
    );
  }

  function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (regPassword.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }
    onAuthenticated(regRole, regEmail.trim(), regName.trim() || regEmail.split("@")[0]);
  }

  return (
    <div className="py-8 flex justify-center">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
        <div className="mb-6">
          <h2 className="text-xl font-bold tracking-tight text-slate-900 font-display">
            AMINIA
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {mode === "login"
              ? "Sign in with email and password (Admin, Buyer, or Seller)."
              : "Register as a Buyer or Seller. Admin accounts are seeded only."}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === "login"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMsg(null);
            }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === "register"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Register
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-50 border border-red-200 text-red-800 px-3 py-2 rounded-lg text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {mode === "login" ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="buyer@acornstudio.co.ke"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Preview Destination Role
              </span>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(["BUYER", "SELLER", "ADMIN"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setLoginRoleHint(r)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md ${
                      loginRoleHint === r
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
            >
              Sign in
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Account Role (Buyer or Seller only)
              </span>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(["BUYER", "SELLER"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRegRole(r)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md ${
                      regRole === r
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600"
                    }`}
                  >
                    {r === "BUYER" ? "Buyer" : "Seller"}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Full Name or Business Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder={regRole === "BUYER" ? "Acorn Studio Ltd" : "Kibo Digital Services"}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="orders@acornstudio.co.ke"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                M-Pesa Phone Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="254712345678"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Password (min 8 characters)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a password"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
            >
              Register as {regRole === "BUYER" ? "Buyer" : "Seller"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
