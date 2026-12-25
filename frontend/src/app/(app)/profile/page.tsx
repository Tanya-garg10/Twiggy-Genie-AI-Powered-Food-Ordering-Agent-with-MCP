"use client";
import { Copy, Eye, EyeOff, LogOut } from "lucide-react";
import { useState } from "react";
import { API, api, ApiError, getToken } from "@/lib/api";
import { useSession } from "@/lib/session";

export default function ProfilePage() {
  const { user, setUser, logout, toast } = useSession();
  const [name, setName] = useState(user!.name);
  const [show, setShow] = useState(false);
  const token = getToken() ?? "";
  const mcpUrl = `${API}/mcp`;

  async function saveName() {
    try {
      setUser((await api.updateMe({ name })).user);
      toast("Profile updated");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not save", "err");
    }
  }
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast("Copied"));

  return (
    <div className="mx-auto max-w-2xl px-5 py-6 sm:px-8">
      <h1 className="font-display text-3xl font-extrabold">Profile</h1>
      <section className="glass mt-6 space-y-3 rounded-3xl p-5">
        <div className="text-sm text-mute">{user!.email}</div>
        <div className="flex gap-2">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Name" />
          <button onClick={saveName} className="btn-lime rounded-2xl px-5">Save</button>
        </div>
      </section>

      <section className="glass mt-4 space-y-3 rounded-3xl p-5">
        <h2 className="font-display text-lg font-bold">Use Genie tools in other AI apps (MCP)</h2>
        <p className="text-xs text-mute">
          Add this endpoint to MCP Inspector, Claude Desktop or any Streamable HTTP MCP client, with your token as a bearer token. The token gives full
          access to your cart and orders. Keep it private.
        </p>
        <div className="flex items-center gap-2 rounded-xl bg-black/30 p-2.5 text-xs">
          <code className="flex-1 truncate">{mcpUrl}</code>
          <button onClick={() => copy(mcpUrl)} aria-label="Copy MCP URL"><Copy size={14} /></button>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-black/30 p-2.5 text-xs">
          <code className="flex-1 truncate">{show ? token : "•".repeat(28)}</code>
          <button onClick={() => setShow(!show)} aria-label="Toggle token">{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          <button onClick={() => copy(token)} aria-label="Copy token"><Copy size={14} /></button>
        </div>
      </section>

      <button onClick={logout} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 py-3 font-semibold transition hover:bg-white/15">
        <LogOut size={16} /> Sign out
      </button>
    </div>
  );
}
