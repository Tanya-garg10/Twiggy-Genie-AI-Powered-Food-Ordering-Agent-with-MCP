"use client";
import { X } from "lucide-react";
import { useState } from "react";
import { CartContent, CartPanel } from "@/components/CartPanel";
import { CartBadge, Sidebar } from "@/components/Sidebar";
import { SessionProvider } from "@/lib/session";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [sheet, setSheet] = useState(false);
  return (
    <SessionProvider>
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
