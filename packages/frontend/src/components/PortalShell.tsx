"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { useAuth, type UserRole } from "@/context/AuthContext";

interface NavItem {
  href: string;
  label: string;
  active?: boolean;
}

export function PortalShell({
  requiredRole,
  navItems,
  primaryAction,
  children,
}: {
  requiredRole: UserRole;
  navItems: NavItem[];
  primaryAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, token, clearSession } = useAuth();

  useEffect(() => {
    if (!token || !user) {
      router.replace("/auth/login");
      return;
    }
    if (user.role !== requiredRole) {
      if (user.role === "ADMIN") router.replace("/admin/dashboard");
      else if (user.role === "BUYER") router.replace("/buyer/dashboard");
      else router.replace("/seller/dashboard");
    }
  }, [token, user, requiredRole, router]);

  if (!token || !user || user.role !== requiredRole) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
        <Link
          href={requiredRole === "BUYER" ? "/buyer/dashboard" : "/seller/dashboard"}
          className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
        >
          AMINIA
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                item.active
                  ? "text-slate-900 underline underline-offset-4"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-4 shrink-0">
          <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
            {user.displayName}
          </span>
          {primaryAction}
          <button
            type="button"
            onClick={() => {
              clearSession();
              router.push("/auth/login");
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-6 max-w-6xl w-full mx-auto">{children}</main>
    </div>
  );
}
