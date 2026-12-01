// Coupon codes, shared by the cart (via src/data/coupons.ts) and api/booking/create.ts.
// Pure data and functions, no imports. The server decides the discount; the client only sends the code.

export const COUPONS: Record<string, { percent?: number; flat?: number }> = {
  APP5: { percent: 5 },
  APP10: { percent: 10 },
  APP15: { percent: 15 },
  APP20: { percent: 20 },
  APP25: { percent: 25 },
  // Flat rupee codes, same values as the mobile app (src/coupons.ts).
  CM50: { flat: 50 },
  CM100: { flat: 100 },
  CMP150: { flat: 150 },
  CMP200: { flat: 200 },
  CMP250: { flat: 250 },
};

/** The flat CM/CMP codes never discount a ₹249 service (the check-ups); they only come off the rest of the bill. */
const NOT_ON_249 = new Set(['CM50', 'CM100', 'CMP150', 'CMP200', 'CMP250']);
export const NOT_ON_249_NOTE = 'These coupon codes do not apply to ₹249 services.';

/** "app 10", " APP-10 " and "APP10" are the same code. */
export const normalizeCoupon = (raw: unknown): string => String(raw ?? '').toUpperCase().replace(/[\s-]+/g, '');

export const getCoupon = (raw: unknown) => {
  const code = normalizeCoupon(raw);
  return COUPONS[code] ? { code, ...COUPONS[code] } : null;
};

/**
 * FIRST100: flat ₹100 off, only when an item costs ₹249 (the check-ups), prepaid orders only, once per customer.
 * Kept apart from COUPONS so the cart's percent-code logic is unchanged. api/booking/create.ts enforces the rules.
 */
export const FIRST100 = { code: 'FIRST100', off: 100, price: 249 };
export const first100Discount = (unitPrices: number[], base: number): number =>
  unitPrices.includes(FIRST100.price) ? Math.max(0, Math.min(base, FIRST100.off)) : 0;

/**
 * Rupees off for a code on an amount (items after any bundle saving). Whole rupees; 0 for unknown codes.
 * `unitPrices` has one entry per unit in the cart (a line of qty 2 appears twice); the flat CM/CMP codes need it.
 */
export const couponDiscount = (raw: unknown, base: number, unitPrices: number[] = []): number => {
  const c = getCoupon(raw);
  if (!c) return 0;
  if (NOT_ON_249.has(c.code)) {
    base -= unitPrices.filter((p) => p === FIRST100.price).length * FIRST100.price;
  }
  const off = c.flat ?? Math.round((base * (c.percent ?? 0)) / 100);
  return Math.max(0, Math.min(base, off));
};
