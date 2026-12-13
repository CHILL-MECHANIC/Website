// The customer's location arrives from the browser or app: keep it only if it is a real coordinate.
export function parseLocation(value: unknown) {
  const { latitude, longitude, accuracy } = (value || {}) as Record<string, unknown>;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return null;
  return {
    latitude,
    longitude,
    location_accuracy: typeof accuracy === 'number' && accuracy >= 0 && Number.isFinite(accuracy) ? accuracy : null,
  };
}
