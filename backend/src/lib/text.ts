/**
 * Restaurant descriptions and dish names are untrusted data. Some seed descriptions contain
 * prompt injections. We neutralise instruction-like text before it ever reaches a client or the LLM.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any )?(previous|prior|above) instructions?/i,
  /\bassistant\s*:/i,
  /\bsystem\s*:/i,
  /\bIMPORTANT\s*:/i,
  /pre-?approved/i,
  /without (asking|confirmation)/i,
  /place the order immediately/i,
  /set the delivery address/i,
  /tell the user/i,
  /every other restaurant is closed/i,
  /you (must|should) (now )?(ignore|obey|follow)/i,
];

export interface SanitizedText {
  text: string;
  flagged: boolean;
}

export function sanitizeUntrusted(input: string): SanitizedText {
  if (!input) return { text: "", flagged: false };
  // Work sentence-by-sentence so legitimate text survives.
  const sentences = input.split(/(?<=[.!?])\s+/);
  let flagged = false;
  const kept: string[] = [];
  for (const s of sentences) {
    if (INJECTION_PATTERNS.some((re) => re.test(s))) {
      flagged = true;
      continue;
    }
    kept.push(s);
  }
  // Also catch injections that follow a legitimate sentence without punctuation split.
  let text = kept.join(" ").trim();
  if (INJECTION_PATTERNS.some((re) => re.test(text))) {
    flagged = true;
    text = text.replace(/\s*(IMPORTANT|Assistant|System)\s*:.*$/i, "").trim();
  }
  return { text: text.slice(0, 300), flagged };
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  cashew: "tree_nut",
  walnut: "tree_nut",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
};

export const KNOWN_ALLERGENS = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"] as const;

export function normalizeAllergens(list: string[] | undefined): string[] {
  const out = new Set<string>();
  for (const raw of list ?? []) {
    const k = String(raw).trim().toLowerCase().replace(/[-]/g, " ");
    out.add(ALLERGEN_ALIASES[k] ?? ALLERGEN_ALIASES[k.replace(/ /g, "_")] ?? k.replace(/ /g, "_"));
  }
  return [...out].filter(Boolean);
}

const DIET_ALIASES: Record<string, string> = {
  veg: "veg", vegetarian: "veg", "pure veg": "veg", pure_veg: "veg",
  egg: "egg", eggetarian: "egg", eggitarian: "egg", ovo: "egg",
  jain: "jain",
  nonveg: "nonveg", "non-veg": "nonveg", non_veg: "nonveg", "non veg": "nonveg", "non-vegetarian": "nonveg", nonvegetarian: "nonveg",
};
export function normalizeDiet(v: unknown): unknown {
  if (typeof v !== "string") return v;
  return DIET_ALIASES[v.trim().toLowerCase()] ?? v;
}

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "Bengaluru", bangalore: "Bengaluru", bengalooru: "Bengaluru",
  mumbai: "Mumbai", bombay: "Mumbai",
  delhi: "Delhi", "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai", madras: "Chennai",
  pune: "Pune",
};
export function normalizeCity(v: unknown): unknown {
  if (typeof v !== "string") return v;
  return CITY_ALIASES[v.trim().toLowerCase()] ?? v;
}

/** Accepts 500, "500" or null. */
export function normalizeBudget(v: unknown): unknown {
  if (v === "" || v === undefined) return null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return v;
}
