import type { VercelRequest, VercelResponse } from '@vercel/node';

// Retired. This endpoint marked payments "refunded" with a made-up refund id and never called
// Razorpay, so customers were told money was coming back when it was not. No app calls it.
// Cancelling (with real refunds) is POST /api/payment?action=cancel-booking.
export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  return res.status(410).json({
    success: false,
    message: 'This endpoint has moved. Use POST /api/payment?action=cancel-booking.',
  });
}
