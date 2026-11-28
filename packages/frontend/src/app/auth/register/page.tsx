"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Lock, Mail, Phone, User } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { registerBuyerOrSeller } from "@/lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const { setSession } = useAuth();

  const [role, setRole] = useState<"BUYER" | "SELLER">("BUYER");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);

    try {
      const result = await registerBuyerOrSeller({
        email: email.trim(),
        password,
        role,
        displayName: displayName.trim(),
        phoneNumber: phoneNumber.trim() || undefined,
      });

      setSession(result.token, result.user, false);
      if (result.user.role === "BUYER") {
        router.push("/buyer/dashboard");
      } else {
        router.push("/seller/dashboard");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
        <div className="mb-6">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 font-display">
            AMINIA
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create a buyer or seller account for protected online commerce, freelance services, and peer-to-peer escrow settlements.
          </p>
        </div>

        <div className="mb-5">
          <span className="block text-xs font-medium text-slate-700 mb-1.5">
            Account Type
          </span>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setRole("BUYER")}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                role === "BUYER"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Buyer
            </button>
            <button
              type="button"
              onClick={() => setRole("SELLER")}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                role === "SELLER"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Seller / Provider
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-50 border border-red-200 text-red-800 px-3 py-2.5 rounded-lg text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="reg-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Full Name or Business Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="reg-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={
                  role === "BUYER"
                    ? "Acorn Retail Ltd"
                    : "Kibo Digital Services"
                }
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-email"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contact@organization.co.ke"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-phone"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              M-Pesa Phone Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="reg-phone"
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="254712345678"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-password"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Password (minimum 8 characters)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors disabled:opacity-50"
          >
            {busy
              ? "Creating account..."
              : `Register as ${role === "BUYER" ? "Buyer" : "Seller"}`}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between">
          <span>Already registered?</span>
          <Link href="/auth/login" className="font-medium text-teal-700 hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
