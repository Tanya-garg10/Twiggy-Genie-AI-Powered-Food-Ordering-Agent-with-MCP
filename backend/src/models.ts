import mongoose, { Schema, InferSchemaType } from "mongoose";

export const DIETS = ["veg", "egg", "jain", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, default: "Foodie" },
    passwordHash: { type: String, default: null },
    isEval: { type: Boolean, default: false },
    profile: {
      diet: { type: String, enum: DIETS, default: "nonveg" },
      allergens: { type: [String], default: [] },
      city: { type: String, default: "Bengaluru" },
      budget: { type: Number, default: null }, // max total per order, rupees
      address: {
        label: { type: String, default: "Home" },
        text: { type: String, default: "" },
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
      },
    },
  },
  { timestamps: true }
);

const tokenSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  kind: { type: String, default: "session" },
});

const restaurantSchema = new Schema({
  _id: String, // R001...
  name: String,
  city: { type: String, index: true },
  cuisine: String,
  description: String,
  lat: Number,
  lng: Number,
  rating: Number,
  open_hours: String,
  is_open: Boolean,
  price_band: Number,
});

const dishSchema = new Schema({
  _id: String, // D0001...
  restaurant_id: { type: String, index: true },
  name: String,
  veg_type: { type: String, enum: ["veg", "egg", "nonveg"] },
  jain_friendly: Boolean,
  spice_level: Number,
  allergens: [String],
  price: Number,
  prep_minutes: Number,
  rating: Number,
});

const cartSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    restaurantId: { type: String, default: null },
    items: [{ _id: false, dishId: String, quantity: Number }],
  },
  { timestamps: true }
);

const confirmationSchema = new Schema({
  _id: String, // confirmation id
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  cartFingerprint: { type: String, required: true },
  total: Number,
  highValue: Boolean,
  expiresAt: { type: Date, required: true, index: { expires: 3600 } },
  usedAt: { type: Date, default: null },
  supersededAt: { type: Date, default: null },
  orderId: { type: String, default: null },
});

const orderSchema = new Schema(
  {
    _id: String, // ORD-xxxx
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    restaurantId: String,
    restaurantName: String,
    items: [
      {
        _id: false,
        dishId: String,
        name: String,
        quantity: Number,
        unitPrice: Number,
        veg_type: String,
        spice_level: Number,
      },
    ],
    subtotal: Number,
    deliveryFee: Number,
    total: Number,
    etaMinutes: Number,
    distanceKm: Number,
    address: { text: String, lat: Number, lng: Number },
    status: { type: String, enum: ORDER_STATUSES, default: "PLACED" },
    history: [{ _id: false, status: String, at: Date }],
    placedAt: Date,
    nextTransitionAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    confirmationId: String,
  },
  { timestamps: true }
);

const conversationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    title: { type: String, default: "New chat" },
    // Gemini "Content" history, stored as plain JSON.
    contents: { type: [Schema.Types.Mixed], default: [] },
    // Confirmation IDs issued in earlier turns; place_order is only allowed for these.
    previewedConfirmations: { type: [String], default: [] },
    turn: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const User = mongoose.models.User || mongoose.model("User", userSchema);
export const Token = mongoose.models.Token || mongoose.model("Token", tokenSchema);
export const Restaurant = mongoose.models.Restaurant || mongoose.model("Restaurant", restaurantSchema);
export const Dish = mongoose.models.Dish || mongoose.model("Dish", dishSchema);
export const Cart = mongoose.models.Cart || mongoose.model("Cart", cartSchema);
export const Confirmation = mongoose.models.Confirmation || mongoose.model("Confirmation", confirmationSchema);
export const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
export const Conversation = mongoose.models.Conversation || mongoose.model("Conversation", conversationSchema);

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };
