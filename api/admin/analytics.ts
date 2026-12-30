import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import jwt from 'jsonwebtoken';
import { buildAnalytics, calendarMonthBounds, kolkataDayStart, resolveRange, technicianTickets } from '../_lib/analyticsAgg.js';

const verifyAdminToken = (authHeader: string | undefined): { userId: string | null; error: string } => {
  if (!authHeader?.startsWith('Bearer ')) return { userId: null, error: 'Authorization required' };
  const secret = process.env.SUPABASE_JWT_SECRET || process.env.JWT_SECRET;
  if (!secret) return { userId: null, error: 'Server configuration error' };
  try {
    const d = jwt.verify(authHeader.split(' ')[1], secret) as { sub?: string; role?: string; aud?: string };
    if (d.role !== 'authenticated' && d.aud !== 'authenticated') return { userId: null, error: 'Invalid token role' };
    return { userId: d.sub || null, error: d.sub ? '' : 'Invalid token' };
  } catch {
    return { userId: null, error: 'Invalid or expired token' };
  }
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const { userId, error: authError } = verifyAdminToken(req.headers.authorization);
  if (!userId) return res.status(401).json({ success: false, message: authError });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return res.status(500).json({ success: false, message: 'Server configuration error' });
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: role } = await supabase.from('user_roles').select('role').eq('user_id', userId).eq('role', 'admin').maybeSingle();
  if (!role) return res.status(403).json({ success: false, message: 'Admin access required' });

  // Analytics is limited to admins granted the permission. A failed lookup denies access.
  const { data: permission, error: permissionError } = await supabase
    .from('admin_permissions').select('permission').eq('user_id', userId).eq('permission', 'analytics').maybeSingle();
  if (permissionError) console.error('[Analytics] Permission lookup failed:', permissionError.message);
  if (permissionError || !permission) {
    return res.status(403).json({ success: false, code: 'ANALYTICS_ACCESS_DENIED', message: "You don't have access to this tab. Please request admin for access." });
  }

  try {
    const preset = String(req.query.preset || '12m');
    const range = resolveRange(preset, String(req.query.from || ''), String(req.query.to || ''));
    const technicianId = String(req.query.technicianId || '');
    const serviceType = String(req.query.serviceType || '');
    const status = String(req.query.status || '');
    const trend = req.query.trend === 'week' || req.query.trend === 'month' ? req.query.trend : undefined;

    const fromIso = kolkataDayStart(range.from).toISOString();
    const toIso = kolkataDayStart(range.to).toISOString();

    if (req.query.view === 'tickets') {
      if (!technicianId) return res.status(400).json({ success: false, message: 'Technician is required' });
      const page = Math.max(0, Number(req.query.page || 0) || 0);
      const rpcTickets = await supabase.rpc('admin_technician_tickets', {
        p_technician_id: technicianId,
        p_from: fromIso,
        p_to: toIso,
        p_page: page,
      });
      if (!rpcTickets.error && rpcTickets.data) {
        return res.status(200).json({ success: true, source: 'database', ...rpcTickets.data });
      }
      const tickets = await technicianTickets(supabase, technicianId, range.from, range.to, page);
      return res.status(200).json({ success: true, source: 'server', ...tickets });
    }

    const spanMs = kolkataDayStart(range.to).getTime() - kolkataDayStart(range.from).getTime();
    const months = calendarMonthBounds();
    const rpc = await supabase.rpc('admin_analytics', {
      p_from: fromIso,
      p_to: toIso,
      p_prev_from: new Date(kolkataDayStart(range.from).getTime() - spanMs).toISOString(),
      p_prev_to: fromIso,
      p_month_start: months.monthStart,
      p_month_end: months.monthEnd,
      p_prev_month_start: months.prevMonthStart,
      p_technician_id: technicianId || null,
      p_service_type: serviceType || null,
      p_status: status || null,
      p_trend: trend || (spanMs <= 45 * 86400000 ? 'week' : 'month'),
    });
    if (!rpc.error && rpc.data) {
      return res.status(200).json({
        success: true,
        source: 'database',
        range: { from: range.from, to: range.to },
        ...rpc.data,
      });
    }

    const analytics = await buildAnalytics(supabase, {
      from: range.from,
      to: range.to,
      technicianId: technicianId || undefined,
      serviceType: serviceType || undefined,
      status: status || undefined,
      trend,
    });
    return res.status(200).json({ success: true, source: 'server', ...analytics });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load analytics';
    console.error('[Analytics]', message);
    return res.status(500).json({ success: false, message });
  }
}
