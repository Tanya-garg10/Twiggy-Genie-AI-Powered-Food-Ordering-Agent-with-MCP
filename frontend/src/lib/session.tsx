"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, getToken, setToken } from "./api";
import type { Cart, User } from "./types";

interface Session {
  user: User | null;
  cart: Cart | null;
  refreshCart: () => Promise<void>;
  setUser: (u: User) => void;
  favs: Set<string>;
  setFav: (id: string, on: boolean) => void;
  logout: () => void;
  toast: (msg: string, tone?: "ok" | "err") => void;
}

const Ctx = createContext<Session>(null as unknown as Session);
export const useSession = () => useContext(Ctx);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [favs, setFavs] = useState<Set<string>>(new Set());
  const setFav = useCallback((id: string, on: boolean) => setFavs((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; }), []);
  const [toastMsg, setToastMsg] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const refreshCart = useCallback(async () => {
    try {
      setCart(await api.cart());
    } catch {
      /* unauthenticated handled elsewhere */
    }
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    localStorage.removeItem("tg_chat");
    router.replace("/login");
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    api
      .me()
      .then((r) => {
        setUser(r.user);
        refreshCart();
        api.memory().then((m) => setFavs(new Set(m.favourites.map((f) => f.dish_id)))).catch(() => {});
      })
      .catch(() => logout());
  }, [router, logout, refreshCart]);

  const toast = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToastMsg({ msg, tone });
    setTimeout(() => setToastMsg(null), 4000);
  }, []);

  if (!user) {
    return (
      <div className="grid min-h-screen place-items-center text-mute">
        <div className="flex gap-1.5">
          <span className="dot" />
          <span className="dot" />
          <span className="dot" />
        </div>
      </div>
    );
  }
  return (
    <Ctx.Provider value={{ user, cart, refreshCart, setUser, favs, setFav, logout, toast }}>
      {children}
      {toastMsg && (
        <div
          role="status"
          className={`rise glass fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-2xl px-4 py-2.5 text-sm shadow-xl lg:bottom-8 ${
            toastMsg.tone === "err" ? "border-red-400/40 text-red-200" : "border-lime/40 text-lime"
          }`}
        >
          {toastMsg.msg}
        </div>
      )}
    </Ctx.Provider>
  );
}

