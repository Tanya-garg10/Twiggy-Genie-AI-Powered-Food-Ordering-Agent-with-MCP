"use client";
import { ArrowUp, Mic, MicOff, PackageCheck, RotateCcw, Sparkles, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { RestaurantCard } from "@/components/Cards";
import { PreviewModal } from "@/components/PreviewModal";
import { ToolTrace } from "@/components/ToolTrace";
import { api, ApiError, streamChat } from "@/lib/api";
import { useSession } from "@/lib/session";
import { speak, startListening, stopSpeaking, voiceSupport } from "@/lib/voice";
import type { ChatMessage, Preview, ToolCall } from "@/lib/types";

const SUGGESTIONS = [
  "Order something spicy under ₹300 that arrives within 30 minutes. I'm vegetarian and allergic to peanuts.",
  "Ek light dinner chahiye under ₹250, kuch mild sa",
  "Best-rated dessert near me, under ₹200",
  "Track my last order",
];

const uid = () => Math.random().toString(36).slice(2);

function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((ln, i) => {
        const bullet = /^\s*[-*•]\s+/.test(ln);
        const body = ln.replace(/^\s*[-*•]\s+/, "");
        const parts = body.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") ? (
            <strong key={j} className="font-semibold text-white">
              {p.slice(2, -2)}
            </strong>
          ) : (
            <span key={j}>{p}</span>
          )
        );
        if (!ln.trim()) return <div key={i} className="h-1" />;
        return bullet ? (
          <div key={i} className="flex gap-2 pl-1">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ember" />
            <span>{parts}</span>
          </div>
        ) : (
          <p key={i}>{parts}</p>
        );
      })}
    </div>
  );
}

export default function GeniePage() {
  const { user, refreshCart, toast } = useSession();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [convId, setConvId] = useState<string | undefined>();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [lastOrder, setLastOrder] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [speakOn, setSpeakOn] = useState(false);
  const [vs, setVs] = useState({ stt: false, tts: false });
  const stopRef = useRef<null | (() => void)>(null);
  useEffect(() => setVs(voiceSupport()), []);
  const [suggestions, setSuggestions] = useState<string[]>(SUGGESTIONS);
  useEffect(() => {
    try {
      const p = JSON.parse(sessionStorage.getItem("tg_prompts") || "null");
      if (Array.isArray(p) && p.length) setSuggestions([...p, "Order my usual"]);
    } catch {
      /* ignore */
    }
  }, []);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("tg_chat") || "null");
      if (saved?.user === user?.id) {
        setMessages(saved.messages.map((m: ChatMessage) => ({ ...m, streaming: false })));
        setConvId(saved.convId);
      }
    } catch {
      /* ignore */
    }
  }, [user?.id]);

  useEffect(() => {
    if (!busy && messages.length) {
      localStorage.setItem("tg_chat", JSON.stringify({ user: user?.id, convId, messages }));
    }
  }, [messages, convId, busy, user?.id]);

  // G3: live order tracking inside the chat (polls the orders API every 4 s; not a push channel).
  const lastStatus = useRef<string>("");
  useEffect(() => {
    if (!lastOrder) return;
    lastStatus.current = "PLACED";
    const t = setInterval(async () => {
      try {
        const o = (await api.orders()).orders.find((x) => x.order_id === lastOrder);
        if (!o || o.status === lastStatus.current) return;
        lastStatus.current = o.status;
        const label = o.status.replaceAll("_", " ").toLowerCase();
        setMessages((ms) => [
          ...ms,
          { id: uid(), role: "assistant", text: `📍 Order **${o.order_id}** is now **${label}**.`, tools: [] },
        ]);
        if (o.status === "DELIVERED" || o.status === "CANCELLED") {
          clearInterval(t);
          setLastOrder(null);
        }
      } catch {
        /* transient */
      }
    }, 4000);
    return () => clearInterval(t);
  }, [lastOrder]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, preview]);

  const patchAssistant = (id: string, fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? fn(m) : m)));

  const send = useCallback(
    async (text: string) => {
      const msg = text.trim();
      if (!msg || busy) return;
      setInput("");
      setPreview(null);
      setBusy(true);
      const aId = uid();
      setMessages((ms) => [
        ...ms,
        { id: uid(), role: "user", text: msg, tools: [] },
        { id: aId, role: "assistant", text: "", tools: [], streaming: true },
      ]);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        await streamChat(
          msg,
          convId,
          (e) => {
            if (e.type === "conversation") setConvId(e.conversation_id);
            else if (e.type === "text") patchAssistant(aId, (m) => ({ ...m, text: m.text + e.delta, retry: undefined }));
            else if (e.type === "tool_call") {
              const t: ToolCall = { id: e.id, name: e.name, args: e.args, status: "running" };
              patchAssistant(aId, (m) => ({ ...m, tools: [...m.tools, t] }));
            } else if (e.type === "tool_result") {
              patchAssistant(aId, (m) => ({
                ...m,
                tools: m.tools.map((t) =>
                  t.id === e.id ? { ...t, status: e.ok ? "ok" : "error", result: e.result, ms: e.ms } : t
                ),
              }));
              if (["add_to_cart", "place_order", "cancel_order"].includes(e.name)) refreshCart();
              if (e.name === "preview_order" && e.ok) setPreview(e.result);
              if (e.name === "place_order" && e.ok) {
                setPreview(null);
                setLastOrder(e.result.order_id);
                toast(`Order ${e.result.order_id} placed`);
              }
            } else if (e.type === "retry") {
              patchAssistant(aId, (m) => ({ ...m, retry: `${e.reason}: retrying in ${e.wait_seconds}s (attempt ${e.attempt})` }));
            } else if (e.type === "decision") {
              patchAssistant(aId, (m) => ({ ...m, decision: e.summary, retry: undefined }));
            } else if (e.type === "fallback") {
              patchAssistant(aId, (m) => ({ ...m, fallback: e.results, retry: undefined }));
            } else if (e.type === "error") {
              patchAssistant(aId, (m) => ({ ...m, text: m.text || (e.message === "AI_UNAVAILABLE" ? "Genie's AI is unavailable right now." : e.message) }));
            }
          },
          ctrl.signal
        );
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          patchAssistant(aId, (m) => ({
            ...m,
            text: err instanceof ApiError ? err.message : "Could not reach Genie. Check your connection.",
          }));
        }
      } finally {
        patchAssistant(aId, (m) => {
          if (speakOn && m.text) speak(m.text);
          return { ...m, streaming: false };
        });
        setBusy(false);
        refreshCart();
      }
    },
    [busy, convId, refreshCart, toast, speakOn]
  );

  // A prompt chosen on the Home page (or a demo sample prompt) arrives through sessionStorage.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !user) return;
    const p = sessionStorage.getItem("tg_prefill");
    if (p) {
      prefilled.current = true;
      sessionStorage.removeItem("tg_prefill");
      setTimeout(() => send(p), 150);
    }
  }, [user, send]);

  function toggleMic() {
    if (listening) {
      stopRef.current?.();
      return;
    }
    stopSpeaking();
    setListening(true);
    stopRef.current = startListening(
      lang,
      (t, final) => {
        setInput(t);
        if (final && t.trim()) setTimeout(() => send(t), 200);
      },
      () => setListening(false),
      (m) => {
        setListening(false);
        toast(m, "err");
      }
    );
  }

  function reset() {
    abortRef.current?.abort();
    setMessages([]);
    setConvId(undefined);
    setPreview(null);
    localStorage.removeItem("tg_chat");
  }

  const first = user?.name?.split(" ")[0] ?? "";
  return (
    <div className="flex h-[calc(100vh-5rem-var(--banner,0px))] flex-col lg:h-[calc(100vh-var(--banner,0px))]">
      <header className="flex items-center justify-between px-5 pb-2 pt-5 max-xl:pr-32 sm:px-8">
        <div>
          <div className="flex items-center gap-2 font-display text-2xl font-extrabold">
            <Sparkles size={20} className="text-ember" /> Genie
          </div>
          <div className="text-xs text-mute">Tools run live on the Twiggy MCP server. Nothing is ordered without your yes.</div>
        </div>
        <div className="flex items-center gap-2">
        {vs.tts && (
          <button onClick={() => { setSpeakOn(!speakOn); stopSpeaking(); }} aria-pressed={speakOn} aria-label="Read replies aloud" className={`grid h-9 w-9 place-items-center rounded-xl ${speakOn ? "bg-lime text-black" : "bg-white/8 text-mute"}`}>
            {speakOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        )}
        {messages.length > 0 && (
          <button onClick={reset} className="flex items-center gap-1.5 rounded-xl bg-white/8 px-3 py-2 text-xs font-semibold hover:bg-white/15">
            <RotateCcw size={13} /> New chat
          </button>
        )}
        </div>
      </header>

      <div className="scroll-thin flex-1 overflow-y-auto px-5 sm:px-8">
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-2xl flex-col justify-center pb-10">
            <p className="font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              Namaste {first}.<br />
              <span className="bg-gradient-to-r from-ember to-lime bg-clip-text text-transparent">What are you craving?</span>
            </p>
            <p className="mt-3 text-mute">
              Tell me taste, budget, time and anything you avoid. I search real menus, respect your{" "}
              <b className="text-cream">{user?.profile.diet}</b> diet
              {user && user.profile.allergens.length > 0 && (
                <>
                  {" "}
                  and <b className="text-cream">{user.profile.allergens.join(", ")}</b> allergy
                </>
              )}
              , and show a preview before anything is ordered.
            </p>
            <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="glass rise rounded-2xl p-4 text-left text-sm leading-snug transition hover:-translate-y-0.5 hover:border-ember/50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6 py-4">
            {messages.map((m) => (
              <div key={m.id} className={`rise flex ${m.role === "user" ? "justify-end" : ""}`}>
                {m.role === "user" ? (
                  <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-gradient-to-br from-ember to-[#ff5a14] px-4 py-3 text-sm font-medium text-[#1a0d03]">
                    {m.text}
                  </div>
                ) : (
                  <div className="w-full max-w-[95%]">
                    <ToolTrace tools={m.tools} decision={m.decision} retry={m.retry} />
                    {m.tools
                      .filter((t) => t.name === "search_restaurants" && t.status === "ok" && t.result?.restaurants?.length)
                      .slice(-1)
                      .map((t) => (
                        <div key={t.id} className="scroll-thin -mx-1 mb-3 flex gap-3 overflow-x-auto px-1 pb-2">
                          {t.result.restaurants.slice(0, 4).map((r: any) => (
                            <div key={r.id} className="w-72 shrink-0">
                              <RestaurantCard r={r} compact />
                            </div>
                          ))}
                        </div>
                      ))}
                    {m.fallback?.restaurants?.length > 0 && (
                      <div className="scroll-thin -mx-1 mb-3 flex gap-3 overflow-x-auto px-1 pb-2">
                        {m.fallback.restaurants.map((r: any) => (
                          <div key={r.id} className="w-72 shrink-0"><RestaurantCard r={r} compact /></div>
                        ))}
                      </div>
                    )}
                    {m.text ? (
                      <div className="glass rounded-3xl rounded-tl-lg px-4 py-3 text-sm text-cream/95">
                        <RichText text={m.text} />
                      </div>
                    ) : (
                      m.streaming && (
                        <div className="flex gap-1.5 px-2 py-3">
                          <span className="dot" />
                          <span className="dot" />
                          <span className="dot" />
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
            {lastOrder && !busy && (
              <div className="rise glass flex items-center gap-3 rounded-2xl border-lime/30 p-4 text-sm">
                <PackageCheck className="text-lime" />
                <div className="flex-1">
                  Order <b>{lastOrder}</b> is on its way through the kitchen.
                </div>
                <Link href="/orders" className="btn-lime rounded-xl px-3 py-1.5 text-xs">
                  Track
                </Link>
              </div>
            )}
            {preview && !busy && (
              <div className="rise flex justify-center">
                <button onClick={() => setPreview({ ...preview })} className="btn-ember rounded-2xl px-5 py-2.5 text-sm" id="open-preview">
                  Review order · ₹{preview.total}
                </button>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="mx-auto w-full max-w-3xl px-5 pb-5 pt-2 sm:px-8"
      >
        <div className="glass flex items-end gap-2 rounded-3xl p-2 focus-within:border-ember/60">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            maxLength={2000}
            placeholder="Try: “veg biryani under ₹300, mild, within 40 min”, or in Hinglish"
            className="max-h-32 min-h-[44px] flex-1 resize-none bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-mute"
            aria-label="Message Genie"
          />
          {vs.stt && (
            <>
              <button type="button" onClick={() => setLang(lang === "en-IN" ? "hi-IN" : "en-IN")} aria-label="Switch voice language" className="h-11 rounded-2xl px-2 text-[11px] font-bold text-mute hover:text-cream">
                {lang === "en-IN" ? "EN" : "हिं"}
              </button>
              <button type="button" onClick={toggleMic} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak your order"} className={`grid h-11 w-11 place-items-center rounded-2xl transition ${listening ? "animate-pulse bg-red-500 text-white" : "bg-white/10 hover:bg-white/15"}`}>
                {listening ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
            </>
          )}
          <button disabled={busy || !input.trim()} className="btn-ember grid h-11 w-11 place-items-center rounded-2xl" aria-label="Send">
            <ArrowUp size={18} />
          </button>
        </div>
      </form>

      {preview && !busy && (
        <PreviewModal
          preview={preview}
          onClose={() => setPreview(null)}
          onConfirm={() =>
            send(
              preview.requires_high_value_ack
                ? `Yes, confirm the order. I understand the total ₹${preview.total} is above ₹${preview.high_value_threshold}.`
                : "Yes, confirm the order."
            )
          }
        />
      )}
    </div>
  );
}




