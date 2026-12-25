import { config } from "../config";

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Travel minutes from distance (straight-line, constant average speed) plus a fixed handoff. */
export function travelMinutes(distanceKm: number): number {
  return Math.ceil((distanceKm / config.travelSpeedKmph) * 60) + config.handoffMinutes;
}

/** ETA = longest prep time among items + travel time. */
export function etaMinutes(prepMinutes: number, distanceKm: number): number {
  return Math.ceil(prepMinutes) + travelMinutes(distanceKm);
}
