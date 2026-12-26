import type { SupabaseClient } from '@supabase/supabase-js';

export const ANALYTICS_TZ = 'Asia/Kolkata';
const OPEN_STATUSES = ['assigned', 'accepted', 'in_progress'];

export type AnalyticsFilters = {
  from: string;
  to: string;
  technicianId?: string;
  serviceType?: string;
  status?: string;
  trend?: 'month' | 'week';
};

type BookingRow = {
  id: string;
  user_id: string;
  status: string;
  payment_status: string;
  final_amount: number | null;
  technician_id: string | null;
  created_at: string;
  updated_at: string | null;
  assigned_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  collected_amount: number | null;
};

type ItemRow = { booking_id: string; service_name: string | null; price: number | null; quantity: number | null };
type PaymentRow = { booking_id: string | null; amount: number | null; status: string | null; paid_at: string | null; refund_amount: number | null; refunded_at: string | null };
type TechRow = { id: string; name: string };
type ServiceRow = { name: string; service_type: string | null };

const PAGE = 1000;

async function fetchAll<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await load(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

function kolkataParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ANALYTICS_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '';
  return { y: get('year'), m: get('month'), d: get('day') };
}

export function kolkataDayStart(ymd: string) {
  return new Date(`${ymd}T00:00:00+05:30`);
}

export function addDays(ymd: string, days: number) {
  const d = kolkataDayStart(ymd);
  d.setTime(d.getTime() + days * 86400000);
  const p = kolkataParts(d);
  return `${p.y}-${p.m}-${p.d}`;
}

export function todayKolkata() {
  const p = kolkataParts(new Date());
  return `${p.y}-${p.m}-${p.d}`;
}

function monthStart(ymd: string) {
  return `${ymd.slice(0, 7)}-01`;
}

function addMonths(ymd: string, months: number) {
  const [y, m] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function resolveRange(preset: string, customFrom?: string, customTo?: string) {
  const today = todayKolkata();
  const tomorrow = addDays(today, 1);
  if (preset === 'today') return { from: today, to: tomorrow };
  if (preset === '7d') return { from: addDays(today, -6), to: tomorrow };
  if (preset === '30d') return { from: addDays(today, -29), to: tomorrow };
  if (preset === 'this_month') return { from: monthStart(today), to: tomorrow };
  if (preset === 'last_month') {
    const start = addMonths(monthStart(today), -1);
    return { from: start, to: monthStart(today) };
  }
  if (preset === '3m') return { from: addMonths(monthStart(today), -2), to: tomorrow };
  if (preset === '6m') return { from: addMonths(monthStart(today), -5), to: tomorrow };
  if (preset === 'fy') {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const startYear = month >= 4 ? year : year - 1;
    return { from: `${startYear}-04-01`, to: tomorrow };
  }
  if (preset === 'custom' && customFrom && customTo) {
    const end = customTo < customFrom ? customFrom : customTo;
    return { from: customFrom, to: addDays(end, 1) };
  }
  return { from: addMonths(monthStart(today), -11), to: tomorrow };
}

function inRange(iso: string | null | undefined, from: Date, to: Date) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t < to.getTime();
}

function pctChange(current: number, previous: number) {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function averageHours(rows: BookingRow[], pick: (b: BookingRow) => number | null) {
  const values = rows.map(pick).filter((n): n is number => n != null && n >= 0);
  if (!values.length) return null;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

export function calendarMonthBounds() {
  const today = todayKolkata();
  const monthStartYmd = monthStart(today);
  const prevStart = addMonths(monthStartYmd, -1);
  const nextStart = addMonths(monthStartYmd, 1);
  return {
    monthStart: kolkataDayStart(monthStartYmd).toISOString(),
    monthEnd: kolkataDayStart(nextStart).toISOString(),
    prevMonthStart: kolkataDayStart(prevStart).toISOString(),
  };
}

function completedAt(b: BookingRow) {
  if (b.status !== 'completed') return null;
  return b.completed_at || b.updated_at;
}

function cancelledAt(b: BookingRow) {
  if (b.status !== 'cancelled') return null;
  return b.cancelled_at || b.updated_at;
}

function assignedAt(b: BookingRow) {
  if (!b.technician_id) return null;
  return b.assigned_at || b.created_at;
}

function monthKey(iso: string) {
  const p = kolkataParts(new Date(iso));
  return `${p.y}-${p.m}`;
}

function weekKey(iso: string) {
  const p = kolkataParts(new Date(iso));
  const ymd = `${p.y}-${p.m}-${p.d}`;
  const day = kolkataDayStart(ymd);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: ANALYTICS_TZ, weekday: 'short' }).format(day);
  const offset = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[weekday] ?? 0;
  const mondayOffset = offset === 0 ? -6 : 1 - offset;
  return addDays(ymd, mondayOffset);
}

function collectedFor(booking: BookingRow, payments: PaymentRow[]) {
  const received = payments.filter(p => p.status === 'paid' || p.status === 'partially_refunded' || p.status === 'refunded');
  if (received.length) {
    return received.reduce((sum, p) => sum + Number(p.amount || 0) - Number(p.refund_amount || 0), 0);
  }
  if (booking.payment_status === 'refunded') return 0;
  if (booking.payment_status === 'paid') return Number(booking.collected_amount || booking.final_amount || 0);
  return Number(booking.collected_amount || 0);
}

export async function buildAnalytics(supabase: SupabaseClient, filters: AnalyticsFilters) {
  const from = kolkataDayStart(filters.from);
  const to = kolkataDayStart(filters.to);
  const span = to.getTime() - from.getTime();
  const prevTo = from;
  const prevFrom = new Date(from.getTime() - span);

  const [bookings, items, payments, technicians, services] = await Promise.all([
    fetchAll<BookingRow>((a, b) => supabase.from('bookings').select('id, user_id, status, payment_status, final_amount, technician_id, created_at, updated_at, assigned_at, completed_at, cancelled_at, collected_amount').range(a, b)),
    fetchAll<ItemRow>((a, b) => supabase.from('booking_items').select('booking_id, service_name, price, quantity').range(a, b)),
    fetchAll<PaymentRow>((a, b) => supabase.from('payments').select('booking_id, amount, status, paid_at, refund_amount, refunded_at').range(a, b)),
    fetchAll<TechRow>((a, b) => supabase.from('technicians').select('id, name').range(a, b)),
    fetchAll<ServiceRow>((a, b) => supabase.from('services').select('name, service_type').range(a, b)),
  ]);

  const categoryByName = new Map<string, string>();
  for (const s of services) {
    if (s.name && !categoryByName.has(s.name)) categoryByName.set(s.name, s.service_type || 'other');
  }
  const itemsByBooking = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = itemsByBooking.get(item.booking_id) || [];
    list.push(item);
    itemsByBooking.set(item.booking_id, list);
  }
  const paymentsByBooking = new Map<string, PaymentRow[]>();
  for (const p of payments) {
    if (!p.booking_id) continue;
    const list = paymentsByBooking.get(p.booking_id) || [];
    list.push(p);
    paymentsByBooking.set(p.booking_id, list);
  }
  const techName = new Map(technicians.map(t => [t.id, t.name]));

  const categoryOf = (name: string | null) => categoryByName.get(name || '') || 'other';
  const matches = (b: BookingRow) => {
    if (filters.technicianId && b.technician_id !== filters.technicianId) return false;
    if (filters.status && filters.status !== 'all') {
      if (filters.status === 'assigned') {
        if (b.status !== 'assigned' && b.status !== 'accepted') return false;
      } else if (b.status !== filters.status) return false;
    }
    if (filters.serviceType && filters.serviceType !== 'all') {
      const lines = itemsByBooking.get(b.id) || [];
      if (!lines.some(line => categoryOf(line.service_name) === filters.serviceType)) return false;
    }
    return true;
  };

  const scoped = bookings.filter(matches);
  const missingCompletedAt = scoped.filter(b => b.status === 'completed' && !b.completed_at).length;
  const missingCancelledAt = scoped.filter(b => b.status === 'cancelled' && !b.cancelled_at).length;
  const missingAssignedAt = scoped.filter(b => b.technician_id && !b.assigned_at).length;

  const createdIn = (start: Date, end: Date) => scoped.filter(b => inRange(b.created_at, start, end));
  const completedIn = (start: Date, end: Date) => scoped.filter(b => b.status === 'completed' && b.payment_status !== 'refunded' && inRange(completedAt(b), start, end));
  const cancelledIn = (start: Date, end: Date) => scoped.filter(b => b.status === 'cancelled' && inRange(cancelledAt(b), start, end));

  const revenueOf = (rows: BookingRow[]) => rows.reduce((sum, b) => sum + Number(b.final_amount || 0), 0);

  const currentCreated = createdIn(from, to);
  const prevCreated = createdIn(prevFrom, prevTo);
  const currentCompleted = completedIn(from, to);
  const prevCompleted = completedIn(prevFrom, prevTo);
  const currentCancelled = cancelledIn(from, to);
  const prevCancelled = cancelledIn(prevFrom, prevTo);

  const completedRevenue = revenueOf(currentCompleted);
  const prevRevenue = revenueOf(prevCompleted);
  const collectedRevenue = currentCompleted.reduce((sum, b) => sum + collectedFor(b, paymentsByBooking.get(b.id) || []), 0);
  const outstanding = currentCompleted.reduce((sum, b) => {
    const due = Number(b.final_amount || 0) - collectedFor(b, paymentsByBooking.get(b.id) || []);
    return sum + Math.max(0, due);
  }, 0);

  const awaiting = currentCreated.filter(b => b.status === 'pending').length;
  const assignedOpen = currentCreated.filter(b => OPEN_STATUSES.includes(b.status)).length;

  const cancelRate = currentCreated.length ? (currentCancelled.length / currentCreated.length) * 100 : 0;
  const prevCancelRate = prevCreated.length ? (prevCancelled.length / prevCreated.length) * 100 : 0;

  const monthMap = new Map<string, { month: string; revenue: number; bookings: number; collected: number }>();
  for (const b of currentCompleted) {
    const key = monthKey(completedAt(b)!);
    const row = monthMap.get(key) || { month: key, revenue: 0, bookings: 0, collected: 0 };
    row.revenue += Number(b.final_amount || 0);
    row.bookings += 1;
    row.collected += collectedFor(b, paymentsByBooking.get(b.id) || []);
    monthMap.set(key, row);
  }
  const monthCursor = monthStart(filters.from);
  const lastIncluded = addDays(filters.to, -1);
  const filledMonths: { month: string; revenue: number; bookings: number; collected: number; previousRevenue: number }[] = [];
  for (let cursor = monthCursor; cursor <= monthStart(lastIncluded); cursor = addMonths(cursor, 1)) {
    const key = cursor.slice(0, 7);
    const row = monthMap.get(key) || { month: key, revenue: 0, bookings: 0, collected: 0 };
    const prevKey = addMonths(cursor, -1).slice(0, 7);
    const prevRow = monthMap.get(prevKey);
    const prevOutside = scoped.filter(b => b.status === 'completed' && b.payment_status !== 'refunded' && completedAt(b) && monthKey(completedAt(b)!) === prevKey);
    filledMonths.push({
      ...row,
      previousRevenue: prevRow ? prevRow.revenue : revenueOf(prevOutside),
    });
  }
  const revenueByMonth = filledMonths;
  const currentMonthKey = todayKolkata().slice(0, 7);
  const previousMonthKey = addMonths(`${currentMonthKey}-01`, -1).slice(0, 7);
  const calendarCompleted = (key: string) => scoped.filter(b => b.status === 'completed' && b.payment_status !== 'refunded' && completedAt(b) && monthKey(completedAt(b)!) === key);
  const currentMonthRevenue = revenueOf(calendarCompleted(currentMonthKey));
  const previousMonthRevenue = revenueOf(calendarCompleted(previousMonthKey));
  const momGrowth = previousMonthRevenue === 0 ? null : ((currentMonthRevenue - previousMonthRevenue) / previousMonthRevenue) * 100;

  const trendMode = filters.trend || (span <= 45 * 86400000 ? 'week' : 'month');
  const trendMap = new Map<string, { period: string; revenue: number; bookings: number }>();
  for (const b of currentCompleted) {
    const key = trendMode === 'week' ? weekKey(completedAt(b)!) : monthKey(completedAt(b)!);
    const row = trendMap.get(key) || { period: key, revenue: 0, bookings: 0 };
    row.revenue += Number(b.final_amount || 0);
    row.bookings += 1;
    trendMap.set(key, row);
  }

  const techIds = new Set<string>();
  for (const b of scoped) if (b.technician_id) techIds.add(b.technician_id);
  const technicianRows = [...techIds].map(id => {
    const assigned = scoped.filter(b => b.technician_id === id && inRange(assignedAt(b), from, to));
    const completed = scoped.filter(b => b.technician_id === id && b.status === 'completed' && b.payment_status !== 'refunded' && inRange(completedAt(b), from, to));
    const cancelled = scoped.filter(b => b.technician_id === id && b.status === 'cancelled' && inRange(cancelledAt(b), from, to));
    const pending = assigned.filter(b => b.status !== 'completed' && b.status !== 'cancelled');
    const revenue = revenueOf(completed);
    const eligible = assigned.length;
    return {
      id,
      name: techName.get(id) || 'Unknown technician',
      assigned: assigned.length,
      completed: completed.length,
      pending: pending.length,
      cancelled: cancelled.length,
      completionPct: eligible ? (completed.filter(b => assigned.some(a => a.id === b.id)).length / eligible) * 100 : 0,
      cancellationPct: eligible ? (cancelled.filter(b => b.technician_id === id).length / eligible) * 100 : 0,
      revenue,
      avgTicket: completed.length ? revenue / completed.length : 0,
    };
  }).sort((a, b) => b.revenue - a.revenue).map((row, index) => ({ ...row, rank: index + 1 }));

  // Cancellation rate uses cancelled tickets that still carry this technician, over tickets assigned in the period.
  // Completions can fall in the period even if assignment was earlier, so completion % uses assigned-in-period as the base
  // only for tickets that were assigned in the period. Revenue stays on completed-in-period.
  for (const row of technicianRows) {
    const assignedIds = new Set(scoped.filter(b => b.technician_id === row.id && inRange(assignedAt(b), from, to)).map(b => b.id));
    const completedAssigned = scoped.filter(b => assignedIds.has(b.id) && b.status === 'completed').length;
    const cancelledAssigned = scoped.filter(b => assignedIds.has(b.id) && b.status === 'cancelled').length;
    row.completionPct = assignedIds.size ? (completedAssigned / assignedIds.size) * 100 : 0;
    row.cancellationPct = assignedIds.size ? (cancelledAssigned / assignedIds.size) * 100 : 0;
    row.pending = scoped.filter(b => assignedIds.has(b.id) && b.status !== 'completed' && b.status !== 'cancelled').length;
  }

  const matrixMap = new Map<string, { technicianId: string; technician: string; month: string; assigned: number; completed: number; cancelled: number; pending: number; revenue: number }>();
  const bump = (technicianId: string, month: string, patch: Partial<{ assigned: number; completed: number; cancelled: number; pending: number; revenue: number }>) => {
    const key = `${technicianId}|${month}`;
    const row = matrixMap.get(key) || {
      technicianId, technician: techName.get(technicianId) || 'Unknown technician', month,
      assigned: 0, completed: 0, cancelled: 0, pending: 0, revenue: 0,
    };
    row.assigned += patch.assigned || 0;
    row.completed += patch.completed || 0;
    row.cancelled += patch.cancelled || 0;
    row.pending += patch.pending || 0;
    row.revenue += patch.revenue || 0;
    matrixMap.set(key, row);
  };
  for (const b of scoped) {
    if (!b.technician_id) continue;
    const assigned = assignedAt(b);
    if (assigned && inRange(assigned, from, to)) {
      bump(b.technician_id, monthKey(assigned), { assigned: 1, pending: b.status !== 'completed' && b.status !== 'cancelled' ? 1 : 0 });
    }
    const done = completedAt(b);
    if (b.status === 'completed' && b.payment_status !== 'refunded' && done && inRange(done, from, to)) {
      bump(b.technician_id, monthKey(done), { completed: 1, revenue: Number(b.final_amount || 0) });
    }
    const cancelled = cancelledAt(b);
    if (b.status === 'cancelled' && cancelled && inRange(cancelled, from, to)) {
      bump(b.technician_id, monthKey(cancelled), { cancelled: 1 });
    }
  }
  const technicianMonths = [...matrixMap.values()].sort((a, b) => a.month.localeCompare(b.month) || a.technician.localeCompare(b.technician));

  const serviceMap = new Map<string, { category: string; revenue: number; jobs: number; lines: number }>();
  for (const b of currentCompleted) {
    const lines = itemsByBooking.get(b.id) || [];
    const seen = new Set<string>();
    for (const line of lines) {
      const category = categoryOf(line.service_name);
      if (filters.serviceType && filters.serviceType !== 'all' && category !== filters.serviceType) continue;
      const row = serviceMap.get(category) || { category, revenue: 0, jobs: 0, lines: 0 };
      row.revenue += Number(line.price || 0) * Number(line.quantity || 1);
      row.lines += Number(line.quantity || 1);
      if (!seen.has(category)) { row.jobs += 1; seen.add(category); }
      serviceMap.set(category, row);
    }
  }

  const firstBooking = new Map<string, string>();
  for (const b of bookings) {
    const prev = firstBooking.get(b.user_id);
    if (!prev || b.created_at < prev) firstBooking.set(b.user_id, b.created_at);
  }
  const customers = new Set(currentCreated.map(b => b.user_id));
  let newCustomers = 0;
  let returningCustomers = 0;
  for (const userId of customers) {
    const first = firstBooking.get(userId);
    if (first && inRange(first, from, to)) newCustomers += 1;
    else returningCustomers += 1;
  }
  const repeatCustomers = [...customers].filter(userId => currentCreated.filter(b => b.user_id === userId).length > 1).length;

  const statusMix = ['pending', 'assigned', 'accepted', 'in_progress', 'completed', 'cancelled'].map(status => ({
    status,
    count: currentCreated.filter(b => b.status === status).length,
  }));

  const serviceTypes = [...new Set(services.map(s => s.service_type || 'other'))].sort();

  return {
    timezone: ANALYTICS_TZ,
    range: { from: filters.from, to: filters.to, prevFrom: prevFrom.toISOString(), prevTo: prevTo.toISOString() },
    definitions: {
      completedRevenue: 'Sum of final_amount on completed bookings whose completion time falls in the selected range. Cancelled and refunded bookings are excluded.',
      collectedRevenue: 'Payments received on those completed bookings, minus recorded refunds. Offline paid bookings with no payment rows use collected_amount, or final_amount when that is empty.',
      outstanding: 'Completed booking total minus collected amount, never below zero.',
      revenueDate: 'completed_at. If an older completed booking has no completed_at, updated_at is used.',
      assignment: 'Current technician_id only. There is no assignment-history table, and reassignment overwrites assigned_at.',
    },
    limitations: [
      'Ticket reassignment history is not stored. Revenue, assignment, and cancellation are attributed to the technician currently on the booking.',
      'Cancellations with no technician are excluded from technician cancellation rates.',
      missingCompletedAt ? `${missingCompletedAt} completed bookings have no completed_at; updated_at was used.` : '',
      missingCancelledAt ? `${missingCancelledAt} cancelled bookings have no cancelled_at; updated_at was used.` : '',
      missingAssignedAt ? `${missingAssignedAt} assigned bookings have no assigned_at; created_at was used.` : '',
      'Service revenue uses booking line price × quantity. Tax, travel, and discounts stay on the booking total, so category revenue may not equal completed booking revenue.',
    ].filter(Boolean),
    kpis: {
      revenue: completedRevenue,
      revenueChange: pctChange(completedRevenue, prevRevenue),
      previousRevenue: prevRevenue,
      collectedRevenue,
      outstanding,
      bookings: currentCreated.length,
      bookingsChange: pctChange(currentCreated.length, prevCreated.length),
      previousBookings: prevCreated.length,
      completed: currentCompleted.length,
      completionPct: currentCreated.length ? (currentCompleted.length / currentCreated.length) * 100 : 0,
      cancelled: currentCancelled.length,
      cancellationPct: cancelRate,
      cancellationChange: pctChange(cancelRate, prevCancelRate),
      previousCancelled: prevCancelled.length,
      avgTicket: currentCompleted.length ? completedRevenue / currentCompleted.length : 0,
      pending: awaiting + assignedOpen,
      awaitingAssignment: awaiting,
      assignedOpen,
    },
    revenueByMonth,
    mom: {
      currentMonth: currentMonthKey,
      currentRevenue: currentMonthRevenue,
      previousMonth: previousMonthKey,
      previousRevenue: previousMonthRevenue,
      difference: currentMonthRevenue - previousMonthRevenue,
      growthPct: momGrowth,
    },
    efficiency: {
      avgAssignHours: averageHours(currentCompleted, b => b.assigned_at && b.created_at ? (new Date(b.assigned_at).getTime() - new Date(b.created_at).getTime()) / 3600000 : null),
      avgCompleteHours: averageHours(currentCompleted, b => b.completed_at && b.assigned_at ? (new Date(b.completed_at).getTime() - new Date(b.assigned_at).getTime()) / 3600000 : null),
    },
    revenueTrend: [...trendMap.values()].sort((a, b) => a.period.localeCompare(b.period)),
    trendMode,
    technicians: technicianRows,
    technicianMonths,
    services: [...serviceMap.values()].sort((a, b) => b.revenue - a.revenue),
    customers: {
      customers: customers.size,
      newCustomers,
      returningCustomers,
      repeatCustomers,
      repeatRate: customers.size ? (repeatCustomers / customers.size) * 100 : 0,
    },
    statusMix,
    filterOptions: {
      technicians: technicians.map(t => ({ id: t.id, name: t.name })).sort((a, b) => a.name.localeCompare(b.name)),
      serviceTypes,
    },
  };
}

export async function technicianTickets(supabase: SupabaseClient, technicianId: string, fromYmd: string, toYmd: string, page: number) {
  const from = kolkataDayStart(fromYmd).toISOString();
  const to = kolkataDayStart(toYmd).toISOString();
  const pageSize = 20;
  const start = page * pageSize;
  const { data, error, count } = await supabase
    .from('bookings')
    .select('id, booking_date, status, final_amount, created_at, assigned_at, completed_at, cancelled_at', { count: 'exact' })
    .eq('technician_id', technicianId)
    .or(`and(created_at.gte.${from},created_at.lt.${to}),and(assigned_at.gte.${from},assigned_at.lt.${to}),and(completed_at.gte.${from},completed_at.lt.${to}),and(cancelled_at.gte.${from},cancelled_at.lt.${to})`)
    .order('created_at', { ascending: false })
    .range(start, start + pageSize - 1);
  if (error) throw new Error(error.message);
  const ids = (data || []).map(b => b.id);
  const { data: lines } = ids.length
    ? await supabase.from('booking_items').select('booking_id, service_name').in('booking_id', ids)
    : { data: [] };
  return {
    total: count || 0,
    page,
    pageSize,
    tickets: (data || []).map(b => ({
      id: b.id,
      date: b.booking_date,
      status: b.status,
      amount: b.final_amount || 0,
      services: (lines || []).filter(l => l.booking_id === b.id).map(l => l.service_name).filter(Boolean),
    })),
  };
}
