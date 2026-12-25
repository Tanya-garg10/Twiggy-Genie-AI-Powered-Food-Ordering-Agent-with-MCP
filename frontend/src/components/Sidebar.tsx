"use client";
import { Activity, Compass, Home, MessageCircle, PiggyBank, Receipt, ShoppingBag, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/lib/session";

const NAV = [
  { href: "/genie", label: "Home", icon: Home, mobile: true },
  { href: "/chat", label: "Chat", icon: MessageCircle, mobile: true },
  { href: "/explore", label: "Explore", icon: Compass, mobile: true },
  { href: "/cart", label: "Cart", icon: ShoppingBag, mobile: false },
  { href: "/orders", label: "Orders", icon: Receipt, mobile: true },
  { href: "/insights", label: "Budget", icon: PiggyBank, mobile: false },
  { href: "/observability", label: "MCP Trace", icon: Activity, mobile: false },
  { href: "/profile", label: "Profile", icon: UserRound, mobile: true },
];

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-ember to-[#ff4d00] text-lg shadow-lg shadow-ember/30">
        🧞
      </div>
      {!small && (
        <div className="leading-none">
          <div className="font-display text-lg font-extrabold tracking-tight">
            Twiggy <span className="text-lime">Genie</span>
          </div>
          <div className="mt-0.5 text-[10px] uppercase tracking-[0.18em] text-mute">order smarter</div>
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const path = usePathname();
  const { user, cart } = useSession();
  return (
    <>
      <aside className="glass sticky top-0 hidden h-[calc(100vh-var(--banner,0px))] w-64 shrink-0 flex-col justify-between border-y-0 border-l-0 p-5 lg:flex">
        <div>
          <Logo />
          <nav className="mt-9 space-y-1.5">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = path.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition ${active ? "bg-white/10 text-white" : "text-mute hover:bg-white/5 hover:text-white"
                    }`}
                >
                  <Icon
                    size={18}
                    className={active ? "text-ember" : "transition group-hover:text-ember-soft"}
                  />
                  {label}
                  {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-lime" />}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="space-y-3">
          <div className="rounded-2xl bg-white/5 p-3.5 text-xs text-mute">
            <div className="mb-1 font-semibold text-cream">{user?.name}</div>
            <div className="capitalize">
              {user?.profile.diet} · {user?.profile.city}
            </div>
            {user && user.profile.allergens.length > 0 && (
              <div className="mt-1 text-ember-soft">Avoids: {user.profile.allergens.join(", ")}</div>
            )}
          </div>
          <div className="text-[10px] text-mute">Order smarter. Eat better. Powered by AI.</div>
        </div>
      </aside>

      {/* mobile bottom nav */}
      <nav className="glass fixed inset-x-0 bottom-0 z-40 flex justify-around border-x-0 border-b-0 px-2 py-2 lg:hidden">
        {NAV.filter((n) => n.mobile).map(({ href, label, icon: Icon }) => {
          const active = path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10px] ${active ? "text-ember" : "text-mute"
                }`}
            >
              <Icon size={20} />
              {label}
            </Link>
          );
        })}
        <span className="sr-only">{cart?.item_count ?? 0} items in cart</span>
      </nav>
    </>
  );
}

export function CartBadge({ onClick }: { onClick: () => void }) {
  const { cart } = useSession();
  return (
    <button
      onClick={onClick}
      className="glass fixed right-4 top-[calc(1rem+var(--banner,0px))] z-40 flex items-center gap-2 rounded-2xl px-3.5 py-2 text-sm xl:hidden"
      aria-label="Open cart"
    >
      <ShoppingBag size={16} className="text-ember" />
      <span className="font-semibold">₹{cart?.total ?? 0}</span>
      {!!cart?.item_count && (
        <span className="rounded-full bg-ember px-1.5 text-[11px] font-bold text-black">{cart.item_count}</span>
      )}
    </button>
  );
}


