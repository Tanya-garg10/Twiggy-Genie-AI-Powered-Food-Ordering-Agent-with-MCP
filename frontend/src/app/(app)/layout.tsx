"use client";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { CartContent, CartPanel } from "@/components/CartPanel";
import { CartBadge, Sidebar } from "@/components/Sidebar";
import { SessionProvider, useSession } from "@/lib/session";

function DemoBanner() {
  const { user } = useSession();
  // Tell full-height panels how tall the banner is so nothing is clipped at the bottom.
  useEffect(() => {
    document.documentElement.style.setProperty("--banner", user?.is_demo ? "29px" : "0px");
    return () => {
      document.documentElement.style.removeProperty("--banner");
    };
  }, [user?.is_demo]);
  if (!user?.is_demo) return null;
  return (
    <div className="bg-lime/90 px-4 py-1.5 text-center text-[11px] font-semibold text-black">
      Demo account: isolated test data, deleted automatically. All safety checks and confirmations are still enforced.
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [sheet, setSheet] = useState(false);
  return (
    <SessionProvider>
      <DemoBanner />
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="min-w-0 flex-1 pb-20 lg:pb-0">{children}</main>
        <CartPanel />
      </div>
      <CartBadge onClick={() => setSheet(true)} />
      {sheet && (
        <div className="fixed inset-0 z-50 xl:hidden" onClick={() => setSheet(false)}>
          <div className="absolute inset-0 bg-black/60" />
          <div
            className="glass rise absolute inset-x-0 bottom-0 max-h-[85vh] min-h-[50vh] rounded-t-3xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between font-display text-lg font-extrabold">
              Live cart
              <button onClick={() => setSheet(false)} aria-label="Close cart" className="rounded-lg p-1 hover:bg-white/10">
                <X size={18} />
              </button>
            </div>
            <div className="h-[60vh]">
              <CartContent />
            </div>
          </div>
        </div>
      )}
    </SessionProvider>
  );
}

