export interface Profile {
  diet: "veg" | "egg" | "jain" | "nonveg";
  allergens: string[];
  city: string;
  budget: number | null;
  daily_budget: number | null;
  weekly_budget: number | null;
  spice: number | null;
  cuisines: string[];
  address: { text: string; lat: number; lng: number };
}
export interface User {
  id: string;
  is_demo: boolean;
  email: string;
  name: string;
  profile: Profile;
}
export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  is_open: boolean;
  open_hours: string;
  distance_km: number;
  description: string;
  description_flagged: boolean;
}
export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  why?: string[];
}
export interface SearchRestaurant extends Restaurant {
  best_eta_minutes: number;
  matching_dish_count: number;
  matching_dishes: Dish[];
}
export interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
}
export interface Cart {
  restaurant: Restaurant | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number | null;
  budget: number | null;
  budget_remaining: number | null;
  safety?: Safety;
}
export interface Preview {
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  restaurant: Restaurant;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  budget: number | null;
  requires_high_value_ack: boolean;
  high_value_threshold: number;
  safety?: Safety;
}
export interface Order {
  order_id: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  restaurant: { id: string; name: string };
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  estimated_delivery_at: string;
  delivery_address: string;
  placed_at: string;
  history: { status: string; at: string }[];
  can_cancel: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  args: any;
  status: "running" | "ok" | "error";
  result?: any;
  ms?: number;
}
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: ToolCall[];
  streaming?: boolean;
  decision?: string[];
  retry?: string;
  fallback?: any;
}

export interface SafetyCheck {
  id: string;
  label: string;
  status: "pass" | "fail" | "warn" | "pending";
  detail: string;
}
export interface Safety {
  ok: boolean;
  checks: SafetyCheck[];
  rejected_items: { dish_id: string; name: string; code: string; reason: string }[];
}

export interface RecoDish extends Dish {
  restaurant: { id: string; name: string; cuisine: string; rating: number };
  score?: number;
}
export interface Discover {
  city: string;
  moods: string[];
  popular_restaurants: Restaurant[];
  trending_dishes: RecoDish[];
  trending_basis: "orders_last_7_days" | "top_rated";
}
export interface Memory {
  frequent_dishes: { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; times_ordered: number; last_ordered_at: string }[];
  top_cuisines: { cuisine: string; orders: number }[];
  avg_spice: number | null;
  recent_orders: { order_id: string; placed_at: string; restaurant: string; items: { dish_id: string; name: string; quantity: number }[] }[];
  favourites: { dish_id: string; name: string; price: number; restaurant_id: string; restaurant_name: string }[];
  stated: { spice: number | null; cuisines: string[] };
  memory_reset_at: string | null;
}
export interface Insights {
  today: { label: string; spent: number; orders: number; limit: number | null; percent_used: number | null; remaining: number | null };
  this_week: { label: string; spent: number; orders: number; limit: number | null; percent_used: number | null; remaining: number | null };
  average_order_value: number | null;
  spend_by_cuisine: { cuisine: string; spent: number }[];
  alerts: { level: "info" | "warn" | "danger"; message: string }[];
  cheaper_swaps: { ordered: { dish_id: string; name: string; unit_price: number }; cheaper: RecoDish & { why: string[] }; saves: number }[];
  note: string;
}
export interface ToolLogRow {
  id: string;
  request_id: string;
  tool: string;
  args: any;
  ok: boolean;
  error_code: string | null;
  result_preview: string;
  ms: number;
  at: string;
}
export interface GroupView {
  code: string;
  status: "open" | "checked_out";
  owner_name: string;
  city: string;
  expires_at: string;
  restaurant: Restaurant | null;
  participants: { participant_id: string; name: string; diet: string; items: { dish_id: string; name: string; quantity: number; line_total: number }[]; subtotal: number }[];
  total: number;
  item_count: number;
  share_path?: string;
}
export interface Persona {
  id: string;
  label: string;
  profile: { diet: string; allergens: string[]; city: string; budget: number; spice: number; cuisines: string[] };
  sample_prompts: string[];
}
