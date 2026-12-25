// Unsplash photos, chosen per cuisine (dataset has no images). Each URL was checked to load.
const u = (id: string, w = 640, h = 420) =>
  `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&auto=format&fit=crop&q=70`;

const BY_CUISINE: Record<string, string> = {
  "South Indian": "1563379926898-05f4575a45d8",
  "North Indian": "1565557623262-b51c2513a641",
  Biryani: "1589302168068-964664d93dc0",
  "Street Food": "1585937421612-70a008356fbe",
  Healthy: "1601050690597-df0568f70950",
  Desserts: "1630383249896-424e482df921",
  Seafood: "1567188040759-fb8a883dc6d8",
  Chinese: "1585032226651-759b368d7246",
};

export const cuisineImage = (cuisine: string, w?: number, h?: number) =>
  u(BY_CUISINE[cuisine] ?? BY_CUISINE["North Indian"], w, h);

export const CUISINES = Object.keys(BY_CUISINE);
