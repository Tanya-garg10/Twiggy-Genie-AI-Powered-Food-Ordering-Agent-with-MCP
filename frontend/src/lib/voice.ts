/**
 * Voice ordering uses the browser's built-in Web Speech API (Chrome/Edge/Safari). Speech never reaches
 * the Twiggy server: the browser converts it to text, and that text goes through the normal chat path,
 * so every safety rule and confirmation step still applies.
 */
type Rec = any;

export const voiceSupport = () => {
  if (typeof window === "undefined") return { stt: false, tts: false };
  const w = window as any;
  return { stt: !!(w.SpeechRecognition || w.webkitSpeechRecognition), tts: "speechSynthesis" in window };
};

export function startListening(
  lang: "en-IN" | "hi-IN",
  onText: (text: string, final: boolean) => void,
  onEnd: () => void,
  onError: (msg: string) => void
): () => void {
  const w = window as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec: Rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e: any) => {
    let text = "";
    let final = false;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      final = final || e.results[i].isFinal;
    }
    onText(text, final);
  };
  rec.onerror = (e: any) =>
    onError(e.error === "not-allowed" ? "Microphone permission was denied." : e.error === "no-speech" ? "I did not hear anything." : "Voice input failed.");
  rec.onend = onEnd;
  rec.start();
  return () => {
    try {
      rec.stop();
    } catch {
      /* already stopped */
    }
  };
}

const clean = (t: string) =>
  t
    .replace(/\*\*/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/₹\s?(\d+)/g, "$1 rupees")
    .replace(/\s+/g, " ")
    .trim();

export function speak(text: string) {
  if (!voiceSupport().tts) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(clean(text).slice(0, 600));
  u.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  u.rate = 1.02;
  window.speechSynthesis.speak(u);
}

export const stopSpeaking = () => {
  if (voiceSupport().tts) window.speechSynthesis.cancel();
};
