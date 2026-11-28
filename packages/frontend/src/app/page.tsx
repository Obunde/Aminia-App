"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

export default function HomePage() {
  const router = useRouter();
  const { user } = useAuth();

  useEffect(() => {
    if (!user) {
      router.replace("/auth/login");
      return;
    }
    if (user.role === "ADMIN") {
      router.replace("/admin/dashboard");
    } else if (user.role === "BUYER") {
      router.replace("/buyer/dashboard");
    } else {
      router.replace("/seller/dashboard");
    }
  }, [user, router]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
      Redirecting to AMINIA portal...
    </div>
  );
}
