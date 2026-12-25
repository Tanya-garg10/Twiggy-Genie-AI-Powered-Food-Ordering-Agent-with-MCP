"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Sidebar";
import { api, ApiError, setToken } from "@/lib/api";
import { cuisineImage } from "@/lib/images";
import type { Persona } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  useEffect(() => {
    api.personas().then((r) => r.enabled && setPersonas(r.personas)).catch(() => {});
  }, []);

  async function tryDemo(id: string) {
    setErr("");
    setDemoBusy(id);
    try {
      const r = await api.demoSession(id);
      setToken(r.token);
      sessionStorage.setItem("tg_prompts", JSON.stringify(r.sample_prompts));
      router.replace("/genie");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Cannot reach the server");
      setDemoBusy(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r =
        mode === "login"
          ? await api.login(email, password)
          : await api.register({ email, password, name: name || undefined, profile: { city } as any });
      setToken(r.token);
      router.replace(mode === "register" ? "/preferences" : "/genie");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Cannot reach the server");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <section
        className="relative hidden overflow-hidden lg:block"
        style={{ backgroundImage: `url(${cuisineImage("Biryani", 1200, 1400)})`, backgroundSize: "cover", backgroundPosition: "center" }}
      >
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/20" />
        <div className="absolute bottom-0 p-12">
          <p className="font-display text-5xl font-extrabold leading-[1.05] tracking-tight">
            Order smarter.
            <br />
            Eat better.
            <br />
            <span className="text-lime">Powered by AI.</span>
          </p>
          <p className="mt-5 max-w-md text-cream/80">
            Say it the way you would to a friend: “something spicy under ₹300, vegetarian, no peanuts.” Genie finds it,
            checks it against your diet and allergies, and only orders after you confirm.
          </p>
        </div>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
        {personas.length > 0 && (
          <div className="glass rise rounded-3xl border-lime/30 p-6">
            <div className="text-xs font-bold uppercase tracking-[0.18em] text-lime">For judges</div>
            <h2 className="mt-1 font-display text-2xl font-extrabold">Try Genie demo</h2>
            <p className="mt-1 text-xs text-mute">No sign-up. You get a fresh, isolated account with a real profile. Orders still need preview and your confirmation, and the account is deleted automatically.</p>
            <div className="mt-3 space-y-2">
              {personas.map((p) => (
                <button key={p.id} disabled={!!demoBusy} onClick={() => tryDemo(p.id)} className="flex w-full items-center justify-between rounded-2xl border border-line bg-white/5 px-4 py-3 text-left text-sm transition hover:border-lime/60 hover:bg-white/10">
                  <span><b>{p.label}</b><br /><span className="text-xs text-mute">{p.profile.diet}{p.profile.allergens.length ? `, avoids ${p.profile.allergens.join("/")}` : ""} · budget ₹{p.profile.budget}</span></span>
                  <span className="shrink-0 whitespace-nowrap pl-2 text-lime">{demoBusy === p.id ? "…" : "Start →"}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <form onSubmit={submit} className="glass rise w-full space-y-4 rounded-3xl p-8">
          <Logo />
          <h1 className="pt-3 font-display text-3xl font-extrabold">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          {mode === "register" && (
            <>
              <input className="input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
              <select className="input" value={city} onChange={(e) => setCity(e.target.value)} aria-label="City">
                {CITIES.map((c) => (
                  <option key={c} className="bg-char">
                    {c}
                  </option>
                ))}
              </select>
            </>
          )}
          <input className="input" type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          <input
            className="input"
            type="password"
            required
            minLength={8}
            placeholder="Password (8+ characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
          {err && <p role="alert" className="text-sm text-red-300">{err}</p>}
          <button disabled={busy} className="btn-ember w-full rounded-2xl py-3">
            {busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
          <button
            type="button"
            className="w-full text-center text-sm text-mute hover:text-cream"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setErr("");
            }}
          >
            {mode === "login" ? "New here? Create an account" : "Have an account? Sign in"}
          </button>
        </form>
        </div>
      </section>
    </div>
  );
}

