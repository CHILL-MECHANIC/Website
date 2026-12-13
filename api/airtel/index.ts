import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { createHash, createHmac } from 'crypto';
import jwt from 'jsonwebtoken';

// Support number fallback
const SUPPORT_NUMBER = '+919211970031';
const SUPPORT_NAME = 'Support_Team';

// ===== BASIC AUTH VALIDATION =====
function validateAuth(req: VercelRequest): boolean {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Basic ')) {
    console.log('[Airtel] Missing or invalid Authorization header');
    return false;
  }

  const base64Credentials = authHeader.substring(6);
  const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
  const [username, password] = credentials.split(':');

  const expectedUsername = process.env.AIRTEL_WEBHOOK_USERNAME;
  const expectedPassword = process.env.AIRTEL_WEBHOOK_PASSWORD;

  if (!expectedUsername || !expectedPassword) {
    console.error('[Airtel] Missing AIRTEL_WEBHOOK_USERNAME or AIRTEL_WEBHOOK_PASSWORD env vars');
    return false;
  }

  const isValid = username === expectedUsername && password === expectedPassword;

  if (!isValid) {
    console.log('[Airtel] Invalid credentials provided');
  }

  return isValid;
}

// ===== NORMALIZE PHONE NUMBER =====
// Converts any phone format to 10-digit format (without country code)
function normalizePhone(phone: string): string {
  // Remove all non-digits
  let cleaned = phone.replace(/\D/g, '');

  // Remove leading 91 if 12 digits (Indian country code)
  if (cleaned.length === 12 && cleaned.startsWith('91')) {
    cleaned = cleaned.substring(2);
  }

  // Remove leading 0 if present (sometimes used in local format)
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.substring(1);
  }

  return cleaned;
}

// ===== GENERATE ALL PHONE VARIANTS =====
// Creates all possible formats that might be stored in the database
function generatePhoneVariants(normalizedPhone: string): string[] {
  // normalizedPhone is 10-digit format (e.g., "7987376613")
  return [
    normalizedPhone,              // "7987376613"
    `0${normalizedPhone}`,        // "07987376613" (local format with leading 0)
    `91${normalizedPhone}`,       // "917987376613" (with country code)
    `+91${normalizedPhone}`,      // "+917987376613" (international format)
  ];
}

// ===== SANITIZE PARTICIPANT NAME =====
function sanitizeParticipantName(name: string | null | undefined): string {
  if (!name) return SUPPORT_NAME;

  // Remove special characters, keep alphanumeric and spaces
  const cleaned = name.replace(/[^a-zA-Z0-9\s]/g, '').trim();

  // Get first name only and prefix with "Tech_"
  const firstName = cleaned.split(' ')[0] || 'Technician';

  return `Tech_${firstName}`;
}

// ===== BUILD AIRTEL RESPONSE =====
function buildAirtelResponse(
  participantName: string,
  participantAddress: string,
  callerId: string
) {
  return {
    client_add_participant: {
      participants: [{
        participantName,
        participantAddress,
        callerId: callerId || '7943444284',
        maxRetries: 2,
        audioId: 0,
        maxTime: 60,
        enableEarlyMedia: 'false'
      }],
      mergingStrategy: 'SEQUENTIAL',
      maxTime: 120
    }
  };
}

// ===== HANDLE INBOUND CALL =====
async function handleInbound(req: VercelRequest, res: VercelResponse) {
  const { callingParticipant, callerId } = req.body || {};

  console.log('========================================');
  console.log('[Airtel Inbound] NEW INBOUND CALL');
  console.log('[Airtel Inbound] Raw Request:', JSON.stringify({ callingParticipant, callerId }));

  // Validate required fields
  if (!callingParticipant) {
    console.log('[Airtel Inbound] ERROR: Missing callingParticipant in request body');
    return res.status(400).json({ error: 'Missing callingParticipant' });
  }

  // ===== STEP 1: NORMALIZE INCOMING PHONE =====
  const rawPhone = String(callingParticipant);
  const customerPhone = normalizePhone(rawPhone);
  console.log('[Airtel Inbound] STEP 1 - Phone Normalization:');
  console.log('  - Raw phone:', rawPhone);
  console.log('  - Normalized phone:', customerPhone);

  // Generate all possible variants to search for in database
  const phoneVariants = generatePhoneVariants(customerPhone);
  console.log('  - Phone variants to search:', phoneVariants);

  // Default to support number
  let participantName = SUPPORT_NAME;
  let participantAddress = SUPPORT_NUMBER;

  try {
    // Initialize Supabase
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      console.error('[Airtel Inbound] ERROR: Missing Supabase configuration (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY)');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (config error)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // ===== STEP 2: FIND CUSTOMER PROFILE =====
    console.log('[Airtel Inbound] STEP 2 - Profile Lookup:');
    console.log('  - Querying profiles table with phone variants...');

    // Build OR condition properly for Supabase
    // We need to check if the phone column exactly matches any of our variants
    // Using .in() for exact matching across multiple values
    // IMPORTANT: Select user_id (not id) because bookings.user_id references profiles.user_id
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, user_id, phone')
      .in('phone', phoneVariants);

    // Log the query result
    if (profileError) {
      console.log('  - Profile query ERROR:', JSON.stringify(profileError, null, 2));
      console.log('  - Error message:', profileError.message);
      console.log('  - Error details:', profileError.details);
      console.log('  - Error hint:', profileError.hint);
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (profile query error)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    if (!profiles || profiles.length === 0) {
      console.log('  - Profile query SUCCESS but NO MATCH found');
      console.log('  - Searched for variants:', phoneVariants);
      console.log('  - This means the customer phone is not in the profiles table');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (no profile found)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    // If multiple profiles found, use the first one
    const profile = profiles[0];
    console.log('  - Profile query SUCCESS');
    console.log('  - Found profile.id:', profile.id);
    console.log('  - Found profile.user_id:', profile.user_id);
    console.log('  - Profile phone format in DB:', profile.phone);
    if (profiles.length > 1) {
      console.log('  - WARNING: Multiple profiles found for this phone (', profiles.length, ')');
      console.log('  - Using first profile with user_id:', profile.user_id);
    }

    // CRITICAL: Use profile.user_id (not profile.id) because bookings.user_id references auth.users
    // The profiles table has: id (profile's own UUID) and user_id (reference to auth.users)
    // The bookings table has: user_id (reference to auth.users, matching profiles.user_id)
    const profileUserId = profile.user_id;

    if (!profileUserId) {
      console.log('  - ERROR: Profile has no user_id set (profile.user_id is null/undefined)');
      console.log('  - This profile may not be linked to an auth user');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (profile missing user_id)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    // ===== STEP 3: FIND ACTIVE BOOKING =====
    console.log('[Airtel Inbound] STEP 3 - Booking Lookup:');
    console.log('  - Querying bookings table for user_id:', profileUserId);
    console.log('  - Looking for status in: [confirmed, assigned, accepted, in_progress]');

    const { data: bookings, error: bookingError } = await supabase
      .from('bookings')
      .select(`
        id,
        status,
        booking_date,
        booking_time,
        technician_id,
        created_at
      `)
      .eq('user_id', profileUserId)
      .in('status', ['confirmed', 'assigned', 'accepted', 'in_progress'])
      .order('booking_date', { ascending: false })
      .order('created_at', { ascending: false });

    // Log the query result
    if (bookingError) {
      console.log('  - Booking query ERROR:', JSON.stringify(bookingError, null, 2));
      console.log('  - Error message:', bookingError.message);
      console.log('  - Error details:', bookingError.details);
      console.log('  - Error hint:', bookingError.hint);
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (booking query error)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    if (!bookings || bookings.length === 0) {
      console.log('  - Booking query SUCCESS but NO ACTIVE BOOKING found');
      console.log('  - User has no bookings with status: confirmed, assigned, accepted, or in_progress');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (no active booking)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    // Use the most recent booking
    const booking = bookings[0];
    console.log('  - Booking query SUCCESS');
    console.log('  - Found', bookings.length, 'active booking(s)');
    console.log('  - Using most recent booking ID:', booking.id);
    console.log('  - Booking status:', booking.status);
    console.log('  - Booking date:', booking.booking_date);
    console.log('  - Booking time:', booking.booking_time);
    console.log('  - Technician ID:', booking.technician_id || 'NULL');

    // ===== STEP 4: CHECK TECHNICIAN ASSIGNMENT =====
    console.log('[Airtel Inbound] STEP 4 - Technician Assignment Check:');

    if (!booking.technician_id) {
      console.log('  - Booking has NO TECHNICIAN ASSIGNED (technician_id is null)');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (no technician assigned)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    console.log('  - Booking HAS technician assigned, ID:', booking.technician_id);

    // ===== STEP 5: FETCH TECHNICIAN DETAILS =====
    console.log('[Airtel Inbound] STEP 5 - Technician Lookup:');
    console.log('  - Querying technicians table for ID:', booking.technician_id);

    const { data: technician, error: techError } = await supabase
      .from('technicians')
      .select('id, name, phone')
      .eq('id', booking.technician_id)
      .single();

    // Log the query result
    if (techError) {
      console.log('  - Technician query ERROR:', JSON.stringify(techError, null, 2));
      console.log('  - Error message:', techError.message);
      console.log('  - Error details:', techError.details);
      console.log('  - Error hint:', techError.hint);
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (technician query error)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    if (!technician) {
      console.log('  - Technician query SUCCESS but TECHNICIAN NOT FOUND');
      console.log('  - Technician ID', booking.technician_id, 'does not exist in technicians table');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (technician not found)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    console.log('  - Technician query SUCCESS');
    console.log('  - Technician ID:', technician.id);
    console.log('  - Technician name:', technician.name);
    console.log('  - Technician phone (raw):', technician.phone);

    // ===== STEP 6: VALIDATE TECHNICIAN PHONE =====
    console.log('[Airtel Inbound] STEP 6 - Technician Phone Validation:');

    if (!technician.phone) {
      console.log('  - ERROR: Technician phone is NULL or EMPTY');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (technician has no phone)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    const techPhone = normalizePhone(String(technician.phone));

    if (techPhone.length !== 10) {
      console.log('  - ERROR: Technician phone is invalid after normalization');
      console.log('  - Raw:', technician.phone);
      console.log('  - Normalized:', techPhone);
      console.log('  - Length:', techPhone.length, '(expected 10)');
      const response = buildAirtelResponse(participantName, participantAddress, callerId);
      console.log('[Airtel Inbound] RESULT: Returning support (technician phone invalid)');
      console.log('========================================');
      return res.status(200).json(response);
    }

    console.log('  - Technician phone is VALID');
    console.log('  - Normalized phone:', techPhone);

    // ===== SUCCESS: ROUTE TO TECHNICIAN =====
    participantName = sanitizeParticipantName(technician.name);
    participantAddress = techPhone;

    console.log('[Airtel Inbound] ✓ SUCCESS - ROUTING TO TECHNICIAN');
    console.log('  - Technician name (sanitized):', participantName);
    console.log('  - Technician phone:', participantAddress);
    console.log('  - Booking ID:', booking.id);
    console.log('  - Customer user_id:', profileUserId);

  } catch (error) {
    console.error('[Airtel Inbound] UNEXPECTED ERROR in try-catch block:');
    console.error('  - Error type:', error instanceof Error ? error.constructor.name : typeof error);
    console.error('  - Error message:', error instanceof Error ? error.message : String(error));
    console.error('  - Error stack:', error instanceof Error ? error.stack : 'N/A');
    console.log('[Airtel Inbound] RESULT: Returning support (unexpected error)');
    // On any unexpected error, fall back to support number
  }

  // ===== FINAL RESPONSE =====
  const response = buildAirtelResponse(participantName, participantAddress, callerId);
  console.log('[Airtel Inbound] FINAL RESPONSE:', JSON.stringify(response, null, 2));
  console.log('========================================');
  return res.status(200).json(response);
}

// ===== HANDLE CALLBACK (CDR) =====
async function handleCallback(req: VercelRequest, res: VercelResponse) {
  const callbackData = req.body || {};

  console.log('[Airtel Callback] Received:', JSON.stringify(callbackData, null, 2));

  // Extract key fields for logging
  const {
    eventType,
    vmSessionId,
    clientCorrelationId,
    callerId,
    callingParticipant,
    callType,
    startTime,
    endTime,
    duration,
    recordingUrl,
    status,
    participants
  } = callbackData;

  console.log('[Airtel Callback] Summary:', {
    eventType,
    vmSessionId,
    callerId,
    callingParticipant,
    callType,
    duration,
    status,
    recordingUrl: recordingUrl ? 'present' : 'none'
  });

  // Optionally store in call_logs table
  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey);

      // Try to insert into call_logs table (if it exists)
      const { error } = await supabase
        .from('call_logs')
        .insert({
          event_type: eventType,
          session_id: vmSessionId,
          correlation_id: clientCorrelationId,
          caller_id: callerId,
          calling_participant: callingParticipant,
          call_type: callType,
          start_time: startTime ? new Date(startTime).toISOString() : null,
          end_time: endTime ? new Date(endTime).toISOString() : null,
          duration: duration,
          recording_url: recordingUrl,
          status: status,
          participants: participants,
          raw_data: callbackData,
          created_at: new Date().toISOString()
        });

      if (error) {
        // Table might not exist, that's okay
        console.log('[Airtel Callback] Could not store in call_logs:', error.message);
      } else {
        console.log('[Airtel Callback] Stored in call_logs');
      }
    }
  } catch (error) {
    console.log('[Airtel Callback] Error storing callback:', error);
    // Don't fail the response
  }

  // Always acknowledge receipt
  return res.status(200).json({ success: true });
}

// ===== CUSTOMER -> TECHNICIAN MASKED CALL (Airtel C2C) =====
// Airtel rings the customer first, then the technician. Both see only the masked number.
// Same account and call flow as the technician app, but the keys stay on the server.
const C2C_URL = 'https://iqvoice.airtel.in/gateway/airtel-xchange/v2/adv/click-to-call';
const C2C_CALLER_ID = '7943444285';
const C2C_CALL_FLOW_ID = 'bf819594-8bf0-4c2b-8dac-148f7165739f';
const CALL_COOLDOWN_MS = 60_000;

async function handleCall(req: VercelRequest, res: VercelResponse) {
  const fail = (status: number, message: string) => res.status(status).json({ success: false, message });

  const secret = process.env.SUPABASE_JWT_SECRET || process.env.JWT_SECRET;
  const appId = process.env.AIRTEL_C2C_APP_ID;
  const apiKey = process.env.AIRTEL_C2C_API_KEY;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !appId || !apiKey || !supabaseUrl || !serviceKey) {
    console.error('[C2C] Missing server configuration');
    return fail(500, 'Calling is not set up yet. Please call support.');
  }

  let userId = '';
  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const decoded = jwt.verify(token, secret) as { sub: string; role?: string; aud?: string };
    if (decoded.role === 'authenticated' || decoded.aud === 'authenticated') userId = decoded.sub;
  } catch {
    // handled below
  }
  if (!userId) return fail(401, 'Please sign in again.');

  const bookingId = String(req.body?.bookingId || '');
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return fail(400, 'Invalid booking.');

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: booking } = await supabase
    .from('bookings').select('user_id, status, technician_id').eq('id', bookingId).maybeSingle();
  if (!booking || booking.user_id !== userId) return fail(404, 'Booking not found.');
  if (!booking.technician_id || ['completed', 'cancelled'].includes(booking.status)) {
    return fail(409, 'You can call once a technician is assigned to this booking.');
  }

  const [{ data: technician }, { data: profile }] = await Promise.all([
    supabase.from('technicians').select('phone').eq('id', booking.technician_id).maybeSingle(),
    supabase.from('profiles').select('phone').eq('user_id', userId).maybeSingle(),
  ]);
  const from = normalizePhone(String(profile?.phone || ''));
  const to = normalizePhone(String(technician?.phone || ''));
  if (from.length !== 10) return fail(409, 'Add your mobile number to your profile first.');
  if (to.length !== 10) return fail(409, "The technician's number is not available. Please call support.");

  // Each call costs money: one per booking per minute.
  // ponytail: read-then-insert, two simultaneous taps can both pass. Needs a unique key if abused.
  const { data: recent } = await supabase
    .from('activity_logs').select('id')
    .eq('entity_id', bookingId).eq('action', 'customer_call')
    .gte('created_at', new Date(Date.now() - CALL_COOLDOWN_MS).toISOString()).limit(1);
  if (recent?.length) return fail(429, 'We just placed a call. Please wait a minute and try again.');
  const { error: logError } = await supabase.from('activity_logs').insert({
    user_type: 'customer', user_id: userId, action: 'customer_call', entity_type: 'booking', entity_id: bookingId,
  });
  if (logError) console.error('[C2C] activity log failed:', logError.message);

  const body = JSON.stringify({
    from: { number: from },
    to: [{ number: to }],
    caller_id: C2C_CALLER_ID,
    to_caller_id: C2C_CALLER_ID,
    call_flow_id: C2C_CALL_FLOW_ID,
    record: true,
    early_media: true,
    retry: { count: 1 },
  });
  const date = new Date().toUTCString();
  const digest = `SHA-256=${createHash('sha256').update(body).digest('base64')}`;
  const signature = createHmac('sha256', apiKey).update(`x-date: ${date}\ndigest: ${digest}`).digest('base64');

  try {
    const response = await fetch(C2C_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Date': date,
        Digest: digest,
        Authorization: `hmac username="${appId}", algorithm="hmac-sha256", headers="x-date digest", signature="${signature}"`,
      },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      console.error('[C2C] Airtel rejected the call:', response.status, (await response.text()).slice(0, 300));
      return fail(502, "We couldn't place the call. Please try again or call support.");
    }
  } catch (error) {
    console.error('[C2C] request failed:', error instanceof Error ? error.message : error);
    return fail(502, "We couldn't place the call. Please try again or call support.");
  }

  return res.status(200).json({ success: true, message: 'Your phone will ring in a few seconds. Answer it to reach your technician.' });
}

// ===== MAIN HANDLER =====
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  // Handle preflight
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Only allow POST
  if (req.method !== 'POST') {
    console.log('[Airtel] Method not allowed:', req.method);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Validate Basic Auth (temporarily disabled for testing)
  // if (!validateAuth(req)) {
  //   return res.status(401).json({ error: 'Unauthorized' });
  // }

  // Get action from query param
  const action = req.query.action as string;
  console.log('[Airtel] Action:', action);

  // Route based on action
  switch (action) {
    case 'call':
      return handleCall(req, res);
    case 'inbound':
      return handleInbound(req, res);
    case 'callback':
      return handleCallback(req, res);
    default:
      console.log('[Airtel] Invalid action:', action);
      return res.status(400).json({ error: 'Invalid action. Use ?action=inbound or ?action=callback' });
  }
}
