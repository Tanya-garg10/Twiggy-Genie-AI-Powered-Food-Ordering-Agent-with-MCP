export interface Profile {
  diet: "veg" | "egg" | "jain" | "nonveg";
  allergens: string[];
  city: string;
  budget: number | null;
  address: { text: string; lat: number; lng: number };
}
export interface User {
  id: string;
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
}
