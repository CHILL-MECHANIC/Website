import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useAdmin } from '@/hooks/useAdmin';
import { useToast } from '@/hooks/use-toast';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { adminApi } from '@/components/admin/adminApi';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from '@/components/ui/alert-dialog';
import {
  Card, CardContent
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger
} from '@/components/ui/tooltip';
import {
  Loader2, RefreshCw, UserPlus, Bell, Search,
  Calendar, Clock, IndianRupee, Phone,
  CheckCircle, XCircle, Play, AlertCircle, Plus, CheckSquare, RotateCcw, Shield, Pencil, Banknote, Smartphone, Globe
} from 'lucide-react';

interface Booking {
  id: string;
  user_id: string;
  booking_date: string;
  booking_time: string;
  status: string;
  payment_status: string;
  total_amount: number;
  service_tax: number;
  travel_charges: number;
  final_amount: number;
  special_instructions: string | null;
  notes: string | null;
  technician_id: string | null;
  latitude?: number | null;
  longitude?: number | null;
  created_at: string;
  assigned_at: string | null;
  service_address: string | null;
  is_recomplaint?: boolean;
  created_by_admin?: boolean;
  created_via?: 'admin' | 'website' | 'mobile' | null;
  collected_via?: 'cash' | 'upi' | null;
}

const COLLECT_METHODS = {
  cash: { label: 'Cash', Icon: Banknote },
  upi: { label: 'Online', Icon: Smartphone },
} as const;
type CollectMethod = keyof typeof COLLECT_METHODS;

interface Profile {
  user_id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  address_line2?: string | null;
  pincode?: string | null;
  alternate_phone?: string | null;
}

interface BookingItem {
  id: string;
  booking_id: string;
  service_name: string;
  price: number;
  quantity: number;
}

interface Technician {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  specialization: string[];
  status: string;
}

interface Service {
  id: string;
  name: string;
  price: number;
  service_type: string;
  description: string[] | null;
}

interface BookingWithDetails extends Booking {
  customer?: Profile;
  items?: BookingItem[];
  technician?: Technician;
}

type StatusFilter = 'all' | 'active' | 'pending' | 'assigned' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';
const ACTIVE_BOOKING_STATUSES = ['pending', 'assigned', 'accepted'];
type SourceFilter = 'all' | 'admin' | 'website' | 'mobile' | 'customer';

const bookingSource = (booking: { created_by_admin?: boolean; created_via?: string | null }) => {
  if (booking.created_by_admin || booking.created_via === 'admin') return 'admin';
  if (booking.created_via === 'website') return 'website';
  if (booking.created_via === 'mobile') return 'mobile';
  return null;
};

// Booking flows await the SMS call before clearing their loading state, so a stalled
// request must reject rather than hang the modal open forever.
const SMS_REQUEST_TIMEOUT_MS = 15000;

/** Smallest (fill '0') or largest (fill 'f') uuid starting with a hex prefix. */
const uuidFrom = (prefix: string, fill: '0' | 'f') => {
  const h = prefix.padEnd(32, fill);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export default function AdminBookings() {
  const { toast } = useToast();
  const { isAdmin, loading: adminLoading } = useAdmin();
  const navigate = useNavigate();
  
  // State
  const [bookings, setBookings] = useState<BookingWithDetails[]>([]);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [dateFilter, setDateFilter] = useState('');
  
  // Assign Modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<BookingWithDetails | null>(null);
  const [selectedTechnician, setSelectedTechnician] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [assigning, setAssigning] = useState(false);
  
  // Create Booking Modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newBooking, setNewBooking] = useState({
    customerId: '',
    customerName: '',
    customerPhone: '',
    serviceId: '',
    serviceName: '',
    servicePrice: 0,
    bookingDate: '',
    bookingTime: '',
    technicianId: '',
    specialInstructions: '',
    paymentMode: 'pending' as string,
    // Address fields
    flatNo: '',
    buildingName: '',
    streetArea: '',
    landmark: '',
    pincode: ''
  });

  // Create Booking: customer lookup by phone. Only the typed number is searched,
  // so the page never loads the whole customer table.
  const [customerMatches, setCustomerMatches] = useState<Profile[]>([]);
  const [customerLookup, setCustomerLookup] = useState<'idle' | 'loading' | 'done'>('idle');
  useEffect(() => {
    const digits = newBooking.customerPhone;
    if (newBooking.customerId || digits.length < 4) {
      setCustomerMatches([]);
      setCustomerLookup('idle');
      return;
    }
    let cancelled = false;
    setCustomerLookup('loading');
    // A full 10-digit number searches at once; a partial one waits for a pause in typing.
    const timer = setTimeout(async () => {
      const db = supabase as unknown as SupabaseClient;
      const { data, error } = await db
        .from('profiles')
        .select('user_id, full_name, phone, email, address, address_line2, pincode')
        .ilike('phone', `%${digits}%`)
        .limit(5);
      if (cancelled) return;
      if (error) console.error('Customer lookup failed:', error);
      setCustomerMatches((data || []) as Profile[]);
      setCustomerLookup('done');
    }, digits.length === 10 ? 0 : 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [newBooking.customerPhone, newBooking.customerId]);

  // Real-time state
  const [newBookingAlert, setNewBookingAlert] = useState(false);
  const [newBookingsCount, setNewBookingsCount] = useState(0);

  // Recomplaint modal state
  const [recomplaintModalOpen, setRecomplaintModalOpen] = useState(false);
  const [recomplaintBooking, setRecomplaintBooking] = useState<BookingWithDetails | null>(null);
  const [recomplaining, setRecomplaining] = useState(false);

  // Edit booking dialog (open when an id is set)

  // Stats
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    assigned: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    active: 0
  });

  // Redirect non-admins
  useEffect(() => {
    if (!adminLoading && !isAdmin) {
      navigate('/');
    }
  }, [isAdmin, adminLoading, navigate]);

  // ===== Loading =====
  // One page of PAGE_SIZE bookings, then its customers, lines and technicians in one parallel round.
  // Search runs on the server (debounced), so it covers every booking, not just the loaded page.
  const PAGE_SIZE = 50;
  const [page, setPage] = useState(0);
  const [totalMatching, setTotalMatching] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);
  // A new search or filter starts again at the first page.
  useEffect(() => { setPage(0); }, [debouncedSearch, statusFilter, sourceFilter, dateFilter]);

  // Header counts are unfiltered: load them on open and after changes, not on every filter or page change.
  const fetchStats = useCallback(async () => {
    const countFor = (status?: string | string[]) => {
      let q = supabase.from('bookings').select('id', { count: 'exact', head: true });
      if (Array.isArray(status)) q = q.in('status', status);
      else if (status) q = q.eq('status', status);
      return q;
    };
    const [total, pending, assigned, inProgress, completed, cancelled, active] = await Promise.all([
      countFor(), countFor('pending'), countFor('assigned'), countFor(['in_progress', 'accepted']), countFor('completed'), countFor('cancelled'),
      countFor(ACTIVE_BOOKING_STATUSES),
    ]);
    setStats({
      total: total.count || 0, pending: pending.count || 0, assigned: assigned.count || 0,
      inProgress: inProgress.count || 0, completed: completed.count || 0, cancelled: cancelled.count || 0,
      active: active.count || 0,
    });
  }, []);

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    try {
      // Untyped handle (as in AdminBookingEdit): the generated types lack created_by_admin and
      // reassigning the typed builder hits TS2589. Regenerate the types to drop this.
      const db = supabase as unknown as SupabaseClient;
      let orFilter = '';
      // A fresh builder per call: postgrest filters mutate the builder they're called on.
      const build = () => {
        let query = db.from('bookings').select('*', { count: 'exact' });
        if (statusFilter === 'active') query = query.in('status', ACTIVE_BOOKING_STATUSES);
        else if (statusFilter === 'in_progress') query = query.in('status', ['accepted', 'in_progress']);
        else if (statusFilter !== 'all') query = query.eq('status', statusFilter);
        if (sourceFilter === 'admin') query = query.eq('created_by_admin', true);
        else if (sourceFilter === 'website') query = query.eq('created_via', 'website');
        else if (sourceFilter === 'mobile') query = query.eq('created_via', 'mobile');
        else if (sourceFilter === 'customer') query = query.not('created_by_admin', 'is', true);
        if (dateFilter) query = query.eq('booking_date', dateFilter);
        return orFilter ? query.or(orFilter) : query;
      };

      const q = debouncedSearch;
      if (q) {
        // Customer name or phone, service or part name, or the short booking id (#1a2b3c4d).
        const like = `%${q.replace(/[%_,()*]/g, ' ')}%`;
        const [people, lines] = await Promise.all([
          db.from('profiles').select('user_id').or(`full_name.ilike.${like},phone.ilike.${like}`).limit(100),
          db.from('booking_items').select('booking_id').ilike('service_name', like).limit(200),
        ]);
        if (people.error) throw people.error;
        if (lines.error) throw lines.error;
        const conds: string[] = [];
        const userIds = [...new Set((people.data || []).map((p: { user_id: string }) => p.user_id))];
        const lineIds = [...new Set((lines.data || []).map((i: { booking_id: string }) => i.booking_id))];
        if (userIds.length) conds.push(`user_id.in.(${userIds.join(',')})`);
        if (lineIds.length) conds.push(`id.in.(${lineIds.join(',')})`);
        // uuids sort like their hex text, so an id prefix is a range.
        const hex = q.replace(/^#/, '').toLowerCase();
        if (/^[0-9a-f]{4,8}$/.test(hex)) conds.push(`and(id.gte.${uuidFrom(hex, '0')},id.lte.${uuidFrom(hex, 'f')})`);
        if (!conds.length) {
          setBookings([]);
          setTotalMatching(0);
          return;
        }
        orFilter = conds.join(',');
      }

      const from = page * PAGE_SIZE;
      // Upcoming first (soonest date/time on top), then past bookings, most recent first.
      // Two segments so server-side paging stays correct: [0, U) upcoming, the rest past.
      const today = new Date().toLocaleDateString('en-CA');
      const to = from + PAGE_SIZE - 1;
      const up = await build().gte('booking_date', today)
        .order('booking_date').order('booking_time').range(from, to);
      let upCount = up.count || 0;
      let rows = up.data || [];
      // Page 2 asks for upcoming rows past the end of that set. Supabase returns 416.
      // Keep the count, then fill the page from past bookings as before.
      if (up.error) {
        if (up.error.code !== 'PGRST103' && up.status !== 416) throw up.error;
        const counted = await build().gte('booking_date', today).limit(1);
        if (counted.error) throw counted.error;
        upCount = counted.count || 0;
        rows = [];
      }
      let total = upCount;
      if (rows.length < PAGE_SIZE) {
        const pastFrom = Math.max(0, from - upCount);
        const past = await build().lt('booking_date', today)
          .order('booking_date', { ascending: false }).order('booking_time', { ascending: false })
          .range(pastFrom, pastFrom + PAGE_SIZE - rows.length - 1);
        if (past.error) throw past.error;
        rows = [...rows, ...(past.data || [])];
        total += past.count || 0;
      } else {
        const c = await build().lt('booking_date', today).limit(1);
        if (c.error) throw c.error;
        total += c.count || 0;
      }
      setTotalMatching(total);

      const userIds = [...new Set(rows.map(b => b.user_id).filter(Boolean))] as string[];
      const technicianIds = [...new Set(rows.map(b => b.technician_id).filter(Boolean))] as string[];
      const bookingIds = rows.map(b => b.id as string);
      const none = Promise.resolve({ data: [], error: null });
      const [profilesRes, itemsRes, techniciansRes] = await Promise.all([
        userIds.length ? supabase.from('profiles').select('*').in('user_id', userIds) : none,
        bookingIds.length ? supabase.from('booking_items').select('*').in('booking_id', bookingIds) : none,
        technicianIds.length ? supabase.from('technicians').select('*').in('id', technicianIds) : none,
      ]);
      const relatedError = profilesRes.error || itemsRes.error || techniciansRes.error;
      if (relatedError) throw relatedError;

      const profilesMap = new Map(((profilesRes.data || []) as Profile[]).map(p => [p.user_id, p]));
      const techniciansMap = new Map(((techniciansRes.data || []) as Technician[]).map(t => [t.id, t]));
      const itemsMap = new Map<string, BookingItem[]>();
      ((itemsRes.data || []) as BookingItem[]).forEach(item => {
        itemsMap.set(item.booking_id, [...(itemsMap.get(item.booking_id) || []), item]);
      });

      setBookings(rows.map(booking => ({
        ...booking,
        notes: booking.notes || null,
        assigned_at: booking.assigned_at || null,
        service_address: booking.service_address || null,
        customer: profilesMap.get(booking.user_id),
        items: itemsMap.get(booking.id) || [],
        technician: booking.technician_id ? techniciansMap.get(booking.technician_id) : undefined,
      })) as BookingWithDetails[]);
      setNewBookingAlert(false);
      setNewBookingsCount(0);
    } catch (error: any) {
      console.error('Error fetching bookings:', error);
      toast({
        title: 'Error',
        description: `Failed to fetch bookings: ${error.message || 'Unknown error'}`,
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sourceFilter, dateFilter, debouncedSearch, page, toast]);

  /** The page and the header counts, after this admin changes something. */
  const refreshAll = useCallback(() => { fetchBookings(); fetchStats(); }, [fetchBookings, fetchStats]);

  // Fetch technicians
  const fetchTechnicians = async () => {
    try {
      const { data, error } = await supabase
        .from('technicians')
        .select('*')
        .order('name');

      if (error) throw error;
      setTechnicians((data || []) as Technician[]);
    } catch (error) {
      console.error('Error fetching technicians:', error);
    }
  };

  // Fetch services
  const fetchServices = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('services')
        .select('*')
        .order('service_type')
        .order('name', { ascending: true });

      if (error) throw error;
      // Remove duplicates if any exist (keyed by id)
      const uniqueServices = Array.from(new Map((data || []).map((s: Service) => [s.id, s])).values());
      setServices(uniqueServices as Service[]);
    } catch (error) {
      console.error('Error fetching services:', error);
    }
  }, []);

  // Realtime: a burst of changes (a technician moving a job through its statuses, a bulk edit)
  // becomes one reload of the current page and counts, 1.5 s after the last event.
  const refreshRef = useRef(refreshAll);
  useEffect(() => { refreshRef.current = refreshAll; }, [refreshAll]);
  useEffect(() => {
    fetchStats();
    fetchTechnicians();
    fetchServices();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => { clearTimeout(timer); timer = setTimeout(() => refreshRef.current(), 1500); };
    const channel = supabase
      .channel('admin-bookings-realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bookings' }, () => {
        setNewBookingAlert(true);
        setNewBookingsCount(prev => prev + 1);
        toast({ title: '🔔 New Booking Received!', description: 'A new booking has been created.' });
        refreshSoon();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bookings' }, refreshSoon)
      .subscribe();

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);

  // Load the page whenever the filters, search or page change (and on open).
  useEffect(() => { void fetchBookings(); }, [fetchBookings]);

  // Single path for every admin-triggered SMS. /api/sms/send already cleans and
  // validates the number, so don't duplicate that here. Surfaces failures instead
  // of swallowing them - a missing customer phone means the profiles read came
  // back empty (RLS), which used to fail silently.
  const sendBookingSMS = async (
    phone: string | null | undefined,
    message: string,
    templateId: string
  ) => {
    if (!phone) {
      toast({
        title: 'SMS not sent',
        description: 'No phone number on this customer profile.',
        variant: 'destructive'
      });
      return;
    }

    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const apiBaseUrl = isLocalhost ? 'http://localhost:3001' : '';

    try {
      const res = await fetch(`${apiBaseUrl}/api/sms/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(SMS_REQUEST_TIMEOUT_MS),
        body: JSON.stringify({
          recipient: String(phone),
          message,
          type: 'OTP',
          senderId: 'CHLMEH',
          templateId
        })
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok || !body.success) {
        console.error('[SMS] Failed:', res.status, body);
        toast({
          title: 'SMS not sent',
          description: body.error || `SMS API returned ${res.status}`,
          variant: 'destructive'
        });
      }
    } catch (smsError: any) {
      console.error('[SMS] Request failed:', smsError);
      const timedOut = smsError?.name === 'TimeoutError' || smsError?.name === 'AbortError';
      toast({
        title: 'SMS not sent',
        description: timedOut
          ? 'SMS service did not respond in time. The booking change was saved.'
          : smsError?.message || 'Could not reach the SMS service.',
        variant: 'destructive'
      });
    }
  };

  // Assign technician
  const assignTechnician = async () => {
    if (!selectedBooking || !selectedTechnician) {
      toast({
        title: 'Error',
        description: 'Please select a technician',
        variant: 'destructive'
      });
      return;
    }

    setAssigning(true);
    try {
      // For local development, update directly via Supabase since Vercel functions aren't available
      // In production, this will be replaced by calling the Vercel function
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      
      if (isLocalhost) {
        // Local: Update via Supabase + send SMS via backend
        const { error: bookingError } = await supabase
          .from('bookings')
          .update({
            technician_id: selectedTechnician,
            status: 'assigned',
            assigned_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
          .eq('id', selectedBooking.id);

        if (bookingError) throw bookingError;

        await sendBookingSMS(
          selectedBooking.customer?.phone,
          `Dear Customer,\n\nA technician has been assigned to your service request. The technician will reach your address at the scheduled time. Contact details - +917943444285.\n\nRegards,\nChill Mechanic Team`,
          '1007074801259726162'
        );
      } else {
        // Production: Use Vercel function that handles both assignment and SMS
        const response = await fetch('/api/admin/booking?action=assign', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${localStorage.getItem('auth_token') || ''}`,
          },
          body: JSON.stringify({
            bookingId: selectedBooking.id,
            technicianId: selectedTechnician
          })
        });

          const result = await response.json();

        if (!result.success) {
          throw new Error(result.message || 'Failed to assign technician');
        }

        console.log('[Admin] Technician assigned successfully:', result);
      }

      // Get technician name for toast
      const tech = technicians.find(t => t.id === selectedTechnician);

      toast({
        title: '✅ Technician Assigned',
        description: `${tech?.name || 'Technician'} has been assigned to this booking.`,
      });
      
      setAssignModalOpen(false);
      setSelectedBooking(null);
      setSelectedTechnician('');
      setAdminNotes('');
      refreshAll();
      fetchTechnicians();
    } catch (error: any) {
      console.error('Assignment error:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to assign technician',
        variant: 'destructive'
      });
    } finally {
      setAssigning(false);
    }
  };

  // Create new booking manually
  const createBookingManually = async () => {
    // Check custom auth (not Supabase auth - we use custom JWT)
    const authToken = localStorage.getItem('auth_token');
    const storedUser = localStorage.getItem('user');
    
    if (!authToken || !storedUser) {
      toast({
        title: 'Not Authenticated',
        description: 'Please log in to create bookings.',
        variant: 'destructive'
      });
      navigate('/auth');
      return;
    }

    if (!newBooking.customerPhone || !newBooking.serviceId || !newBooking.bookingDate || !newBooking.bookingTime || !newBooking.pincode) {
      toast({
        title: 'Error',
        description: 'Please fill in all required fields including pincode',
        variant: 'destructive'
      });
      return;
    }

    if (newBooking.pincode.length !== 6) {
      toast({
        title: 'Error',
        description: 'Please enter a valid 6-digit pincode',
        variant: 'destructive'
      });
      return;
    }

    setCreating(true);
    try {
      // Find or create customer
      let userId = newBooking.customerId;
      
      if (!userId) {
        // Check if customer exists by phone
        const { data: existingCustomer } = await supabase
          .from('profiles')
          .select('user_id')
          .eq('phone', newBooking.customerPhone)
          .single();

        if (existingCustomer) {
          userId = existingCustomer.user_id;
        } else {
          // Create a placeholder user_id for walk-in customers
          userId = crypto.randomUUID();
          
          // Create profile for new customer
          const { error: profileError } = await supabase
            .from('profiles')
            .insert({
              user_id: userId,
              phone: newBooking.customerPhone,
              full_name: newBooking.customerName || 'Walk-in Customer'
            });

          if (profileError) {
            console.error('Profile creation error:', profileError);
            // Continue anyway - booking is more important
          }
        }
      }

      
      const serviceTax = 0;  
      const finalAmount = newBooking.servicePrice;  

      // Build service address
      const serviceAddress = [
        newBooking.flatNo,
        newBooking.buildingName,
        newBooking.streetArea,
        newBooking.landmark,
        `Pincode: ${newBooking.pincode}`
      ].filter(Boolean).join(', ');

      // Create booking
      const bookingPayload: any = {
        user_id: userId,
        booking_date: newBooking.bookingDate,
        booking_time: newBooking.bookingTime,
        total_amount: newBooking.servicePrice,
        service_tax: serviceTax,
        travel_charges: 0,
        final_amount: finalAmount,
        status: newBooking.technicianId ? 'assigned' : 'pending',
        payment_status: newBooking.paymentMode,
        special_instructions: newBooking.specialInstructions || null,
        technician_id: newBooking.technicianId || null,
        service_address: serviceAddress,
        created_by_admin: true,
        created_via: 'admin'
      };

      // Set assigned_at timestamp if technician is selected
      if (newBooking.technicianId) {
        bookingPayload.assigned_at = new Date().toISOString();
      }

      let { data: booking, error: bookingError } = await supabase
        .from('bookings')
        .insert(bookingPayload)
        .select()
        .single();

      if (bookingError && /created_via/i.test(bookingError.message || '')) {
        const { created_via, ...withoutSource } = bookingPayload;
        ({ data: booking, error: bookingError } = await supabase
          .from('bookings')
          .insert(withoutSource)
          .select()
          .single());
      }

      if (bookingError) throw bookingError;

      // Create booking item
      const selectedService = services.find(s => s.id === newBooking.serviceId);
      
      await supabase
        .from('booking_items')
        .insert({
          booking_id: booking.id,
          service_name: selectedService?.name || newBooking.serviceName,
          price: newBooking.servicePrice,
          quantity: 1
        });

      await sendBookingSMS(
        newBooking.customerPhone,
        `Dear Customer,

Your booking with Chill Mechanic has been confirmed successfully. Our team will assign a technician shortly and keep you informed.

Regards,
Chill Mechanic
Happy Appliances, Happier Homes`,
        '1007913640137046123'
      );

      toast({
        title: '✅ Booking Created',
        description: `Booking created successfully for ${newBooking.customerName || newBooking.customerPhone}`,
      });

      // Reset form
      setNewBooking({
        customerId: '',
        customerName: '',
        customerPhone: '',
        serviceId: '',
        serviceName: '',
        servicePrice: 0,
        bookingDate: '',
        bookingTime: '',
        technicianId: '',
        specialInstructions: '',
        paymentMode: 'pending',
        flatNo: '',
        buildingName: '',
        streetArea: '',
        landmark: '',
        pincode: ''
      });
      setCreateModalOpen(false);
      refreshAll();
      fetchTechnicians();
    } catch (error: any) {
      console.error('Create booking error:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to create booking',
        variant: 'destructive'
      });
    } finally {
      setCreating(false);
    }
  };

  // Newly marked Paid always stores Cash or UPI. Already-paid bookings, including online payments, can complete.
  const paymentReadyToComplete = (booking: BookingWithDetails) => booking.payment_status === 'paid';

  const blockIncompletePayment = (booking: BookingWithDetails) => {
    if (paymentReadyToComplete(booking)) return false;
    toast({ title: 'Please update payment status before Service Completion.', variant: 'destructive' });
    return true;
  };

  // Close booking: mark as completed and send SMS to customer
  const closeBooking = async (booking: BookingWithDetails) => {
    try {
      const { error } = await supabase
        .from('bookings')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', booking.id);

      if (error) throw error;

      await sendBookingSMS(
        booking.customer?.phone,
        `Dear Customer, 

Your service request has been successfully completed by the Chill Mechanic team. We appreciate your trust in our services. Should you require any further assistance, please feel free to contact us. 

Thank you for choosing Chill Mechanic.`,
        '1007732141749715637'
      );

      toast({
        title: '✅ Booking Closed',
        description: 'Booking marked as completed.',
      });

      refreshAll();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to close booking',
        variant: 'destructive'
      });
    }
  };

  // Update booking status directly
  const updateBookingStatus = async (bookingId: string, newStatus: string) => {
    if (newStatus === 'completed') {
      const booking = bookings.find(b => b.id === bookingId);
      if (booking && blockIncompletePayment(booking)) return;
    }
    if (newStatus === 'cancelled') {
      const name = bookings.find(b => b.id === bookingId)?.customer?.full_name || 'this customer';
      if (!window.confirm(`Cancel the booking for ${name}? They will be told by SMS.`)) return;
    }
    try {
      const updateData: any = {
        status: newStatus,
        updated_at: new Date().toISOString()
      };

      // Set cancelled_at timestamp if cancelling
      if (newStatus === 'cancelled') {
        updateData.cancelled_at = new Date().toISOString();
      }

      // Clear cancelled_at if un-cancelling
      if (newStatus !== 'cancelled' && newStatus !== 'completed') {
        updateData.cancelled_at = null;
      }

      const { error } = await supabase
        .from('bookings')
        .update(updateData)
        .eq('id', bookingId);

      if (error) throw error;

      // Send cancellation SMS to customer when status changes to cancelled
      if (newStatus === 'cancelled') {
        await sendBookingSMS(
          bookings.find(b => b.id === bookingId)?.customer?.phone,
          `Dear Customer, 

Your booking with Chill Mechanic has been cancelled as requested. Your refund will be processed within 3-5 business days. 
We'd love to serve you again soon! 

Regards, 
Chill Mechanic 
Happy Appliances, Happier Homes`,
          '1007212301685342172'
        );
      }

      toast({
        title: 'Status Updated',
        description: `Booking status changed to ${newStatus}`,
      });

      refreshAll();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to update status',
        variant: 'destructive'
      });
    }
  };

  // Handle service selection in create modal
  const handleServiceSelect = (serviceId: string) => {
    const service = services.find(s => s.id === serviceId);
    if (service) {
      setNewBooking(prev => ({
        ...prev,
        serviceId: service.id,
        serviceName: service.name,
        servicePrice: service.price
      }));
    }
  };

  // Create modal: picking a lookup match fills name, phone and the saved address.
  const selectCustomer = (customer: Profile) => {
    const pin = (customer.pincode || '').replace(/\D/g, '').slice(0, 6);
    setNewBooking(prev => ({
      ...prev,
      customerId: customer.user_id,
      customerName: customer.full_name || '',
      customerPhone: customer.phone || '',
      streetArea: [customer.address, customer.address_line2].filter(Boolean).join(', ') || prev.streetArea,
      pincode: pin || prev.pincode,
    }));
  };

  // Typing a number keeps only digits; a pasted "+91 98765 43210" becomes its last 10.
  const handleCustomerPhoneChange = (value: string) => {
    const digits = value.replace(/\D/g, '');
    setNewBooking(prev => ({
      ...prev,
      customerId: '',
      customerPhone: digits.length > 10 ? digits.slice(-10) : digits,
    }));
  };

  const clearSelectedCustomer = () => {
    setNewBooking(prev => ({ ...prev, customerId: '', customerName: '', customerPhone: '' }));
  };

  // A full number with no match is a new customer. If it matches, the admin must pick
  // the match, so the same phone never gets a second profile.
  const isNewCustomer = !newBooking.customerId && newBooking.customerPhone.length === 10
    && customerLookup === 'done' && customerMatches.length === 0;
  const customerReady = !!newBooking.customerId || isNewCustomer;

  // Returns true if current time is within 10 days of the given timestamp
  const isWithin10Days = (createdAt: string): boolean => {
    const msElapsed = Date.now() - new Date(createdAt).getTime();
    return msElapsed <= 10 * 24 * 60 * 60 * 1000;
  };

  // Re-assign a completed booking to the same technician (recomplaint)
  const handleRecomplaint = async () => {
    if (!recomplaintBooking) return;

    setRecomplaining(true);
    try {
      const { error } = await supabase
        .from('bookings')
        .update({
          status: 'assigned',
          is_recomplaint: true,
          assigned_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', recomplaintBooking.id);

      if (error) throw error;

      toast({
        title: '🔄 Recomplaint Registered',
        description: 'Booking re-assigned to the same technician.',
      });

      setRecomplaintModalOpen(false);
      setRecomplaintBooking(null);
      refreshAll();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to process recomplaint',
        variant: 'destructive'
      });
    } finally {
      setRecomplaining(false);
    }
  };

  // Get status badge
  const getStatusBadge = (status: string) => {
    const config: Record<string, { class: string; icon: any }> = {
      pending: { class: 'bg-yellow-100 text-yellow-800', icon: Clock },
      assigned: { class: 'bg-blue-100 text-blue-800', icon: UserPlus },
      accepted: { class: 'bg-indigo-100 text-indigo-800', icon: CheckCircle },
      in_progress: { class: 'bg-purple-100 text-purple-800', icon: Play },
      completed: { class: 'bg-green-100 text-green-800', icon: CheckCircle },
      cancelled: { class: 'bg-red-100 text-red-800', icon: XCircle }
    };
    const { class: className, icon: Icon } = config[status] || { class: 'bg-gray-100', icon: AlertCircle };
    
    return (
      <Badge className={`${className} flex items-center gap-1`}>
        <Icon className="w-3 h-3" />
        {status.replace('_', ' ')}
      </Badge>
    );
  };

  // After closing: how the money was collected. The amount is whatever the server says is still due.
  const [collect, setCollect] = useState<{ booking: BookingWithDetails; via: CollectMethod; due: number } | null>(null);
  const [collectBusy, setCollectBusy] = useState<string | null>(null); // booking id
  const [closeBookingTarget, setCloseBookingTarget] = useState<BookingWithDetails | null>(null);
  const [closePaymentBooking, setClosePaymentBooking] = useState<BookingWithDetails | null>(null);
  const [closePaymentStatus, setClosePaymentStatus] = useState('pending');
  const [closePaymentVia, setClosePaymentVia] = useState('');
  const [closePaymentBusy, setClosePaymentBusy] = useState(false);

  const bookingStatusLabel = (status: string) => status.replace('_', ' ').replace(/^\w/, c => c.toUpperCase());

  const confirmCloseBooking = () => {
    if (!closeBookingTarget) return;
    const booking = closeBookingTarget;
    setCloseBookingTarget(null);
    setClosePaymentBooking(booking);
    setClosePaymentStatus(booking.payment_status || 'pending');
    setClosePaymentVia(booking.collected_via === 'cash' || booking.collected_via === 'upi' ? booking.collected_via : '');
  };

  const discardClosePayment = () => {
    if (closePaymentBusy) return;
    setClosePaymentBooking(null);
    setClosePaymentStatus('pending');
    setClosePaymentVia('');
  };

  const updatePaymentAndCloseBooking = async () => {
    if (!closePaymentBooking) return;
    if (closePaymentStatus !== 'paid' || (closePaymentVia !== 'cash' && closePaymentVia !== 'upi')) {
      toast({ title: 'Booking can be marked as completed only after payment details are updated.', variant: 'destructive' });
      return;
    }
    const booking = closePaymentBooking;
    const via = closePaymentVia as CollectMethod;
    setClosePaymentBusy(true);
    try {
      const { bill } = await adminApi<{ bill: { balanceDue: number } }>('bill', { query: { bookingId: booking.id } });
      // Only money still due is collected here. A booking already paid online has nothing due, so
      // collected_amount stays empty: the bill already counts that payment, and saving the total would count it twice.
      const { data, error } = await (supabase as unknown as SupabaseClient).from('bookings')
        .update({ payment_status: 'paid', collected_via: via, ...(bill.balanceDue > 0 ? { collected_amount: bill.balanceDue } : {}), updated_at: new Date().toISOString() })
        .eq('id', booking.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('The booking was not updated.');
      setClosePaymentBooking(null);
      await closeBooking({ ...booking, payment_status: 'paid', collected_via: via });
    } catch (error) {
      toast({ title: 'Payment not recorded', description: (error as { message?: string }).message, variant: 'destructive' });
    } finally {
      setClosePaymentBusy(false);
    }
  };

  const collectFailed = (error: unknown) =>
    toast({ title: 'Payment not recorded', description: (error as { message?: string }).message, variant: 'destructive' });

  const askCollection = async (booking: BookingWithDetails, via: CollectMethod) => {
    setCollectBusy(booking.id);
    try {
      const { bill } = await adminApi<{ bill: { balanceDue: number } }>('bill', { query: { bookingId: booking.id } });
      setCollect({ booking, via, due: bill.balanceDue });
    } catch (error) {
      collectFailed(error);
    } finally {
      setCollectBusy(null);
    }
  };

  const recordCollection = async () => {
    if (!collect) return;
    const { booking, via, due } = collect;
    setCollect(null);
    setCollectBusy(booking.id);
    try {
      // Untyped handle: the generated types lack the collected_* columns.
      const { data, error } = await (supabase as unknown as SupabaseClient).from('bookings')
        .update({ payment_status: 'paid', collected_via: via, collected_amount: due, updated_at: new Date().toISOString() })
        .eq('id', booking.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('The booking was not updated.');
      toast({ title: `Paid by ${COLLECT_METHODS[via].label}` });
      refreshAll();
    } catch (error) {
      collectFailed(error);
    } finally {
      setCollectBusy(null);
    }
  };

  const renderCollection = (booking: BookingWithDetails) => {
    if (booking.status !== 'completed' || booking.payment_status === 'refunded') return null;

    if (booking.collected_via && booking.payment_status === 'paid') {
      const { label, Icon } = COLLECT_METHODS[booking.collected_via];
      return (
        <p className="flex w-[8.5rem] items-center justify-center gap-1.5 whitespace-nowrap text-xs text-gray-600">
          <Icon className="h-3.5 w-3.5 text-gray-500" aria-hidden />
          {label}
        </p>
      );
    }

    const busy = collectBusy === booking.id;
    return (
      <div role="group" aria-label="Record how payment was collected" aria-busy={busy}
        className="grid w-[8.5rem] grid-cols-2 divide-x divide-gray-200 overflow-hidden rounded-md border border-gray-200 bg-white">
        {(Object.keys(COLLECT_METHODS) as CollectMethod[]).map(via => {
          const { label, Icon } = COLLECT_METHODS[via];
          return (
            <Button key={via} type="button" variant="ghost" size="sm" disabled={collectBusy !== null}
              className="h-8 gap-1.5 rounded-none px-0 text-xs font-medium text-gray-700 focus-visible:ring-inset focus-visible:ring-offset-0 active:bg-gray-200"
              onClick={() => askCollection(booking, via)}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Icon className="h-3.5 w-3.5" aria-hidden />}
              {label}
            </Button>
          );
        })}
      </div>
    );
  };

  // Get payment badge
  // One line, same width for every status, so the column stays aligned.
  const getPaymentBadge = (status: string) => {
    const [label, color] =
      status === 'paid' ? ['Paid', 'bg-green-100 text-green-800'] :
      status === 'pending' ? ['Pending', 'bg-orange-100 text-orange-800'] :
      status === 'pay_later' ? ['Pay Later', 'bg-blue-100 text-blue-800'] :
      [status, 'bg-gray-100 text-gray-800'];
    return <Badge className={`${color} min-w-[5.5rem] justify-center whitespace-nowrap`}>{label}</Badge>;
  };

  // Show loading while checking admin
  if (adminLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-gray-50">
      <AdminSidebar />
      
      <main className="min-w-0 flex-1 p-4 pb-20 sm:p-6 lg:pb-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center mb-6">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <h1 className="text-2xl font-bold text-gray-900">Bookings Management</h1>
            {newBookingAlert && (
              <Badge className="bg-red-500 text-white animate-pulse flex items-center gap-1">
                <Bell className="w-3 h-3" />
                {newBookingsCount} New!
              </Badge>
            )}
          </div>
          
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => setStatusFilter('active')}
              className={statusFilter === 'active'
                ? 'border-slate-800 bg-slate-800 text-white hover:bg-slate-700 hover:text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'}
            >
              Active Bookings
              <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${statusFilter === 'active' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'}`}>
                {stats.active}
              </span>
            </Button>
            <Button onClick={() => setCreateModalOpen(true)} className="bg-green-600 hover:bg-green-700">
              <Plus className="w-4 h-4 mr-2" />
              Create Booking
            </Button>
            <Button onClick={refreshAll} variant="outline">
              <RefreshCw className="w-4 h-4 mr-2" />
              Refresh
            </Button>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
          <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setStatusFilter('all')}>
            <CardContent className="p-4">
              <p className="text-sm text-gray-500">Total</p>
              <p className="text-2xl font-bold">{stats.total}</p>
            </CardContent>
          </Card>
          <Card className={`cursor-pointer hover:shadow-md transition-shadow ${statusFilter === 'pending' ? 'ring-2 ring-yellow-400' : ''}`} onClick={() => setStatusFilter('pending')}>
            <CardContent className="p-4">
              <p className="text-sm text-yellow-600">Pending</p>
              <p className="text-2xl font-bold text-yellow-600">{stats.pending}</p>
            </CardContent>
          </Card>
          <Card className={`cursor-pointer hover:shadow-md transition-shadow ${statusFilter === 'assigned' ? 'ring-2 ring-blue-400' : ''}`} onClick={() => setStatusFilter('assigned')}>
            <CardContent className="p-4">
              <p className="text-sm text-blue-600">Assigned</p>
              <p className="text-2xl font-bold text-blue-600">{stats.assigned}</p>
            </CardContent>
          </Card>
          <Card className={`cursor-pointer hover:shadow-md transition-shadow ${statusFilter === 'in_progress' ? 'ring-2 ring-purple-400' : ''}`} onClick={() => setStatusFilter('in_progress')}>
            <CardContent className="p-4">
              <p className="text-sm text-purple-600">Accepted/In progress</p>
              <p className="text-2xl font-bold text-purple-600">{stats.inProgress}</p>
            </CardContent>
          </Card>
          <Card className={`cursor-pointer hover:shadow-md transition-shadow ${statusFilter === 'completed' ? 'ring-2 ring-green-400' : ''}`} onClick={() => setStatusFilter('completed')}>
            <CardContent className="p-4">
              <p className="text-sm text-green-600">Completed</p>
              <p className="text-2xl font-bold text-green-600">{stats.completed}</p>
            </CardContent>
          </Card>
          <Card className={`cursor-pointer hover:shadow-md transition-shadow ${statusFilter === 'cancelled' ? 'ring-2 ring-red-400' : ''}`} onClick={() => setStatusFilter('cancelled')}>
            <CardContent className="p-4">
              <p className="text-sm text-red-600">Cancelled</p>
              <p className="text-2xl font-bold text-red-600">{stats.cancelled}</p>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-4 mb-6">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search by customer name, phone, or service..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
          
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
            <SelectTrigger className="w-52">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="active">Active Bookings</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="assigned">Assigned</SelectItem>
              <SelectItem value="accepted">Accepted</SelectItem>
              <SelectItem value="in_progress">Accepted/In progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as SourceFilter)}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder="Source" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sources</SelectItem>
              <SelectItem value="admin">Admin Created</SelectItem>
              <SelectItem value="website">Website</SelectItem>
              <SelectItem value="mobile">Mobile App</SelectItem>
              <SelectItem value="customer">Customer Created</SelectItem>
            </SelectContent>
          </Select>

          <Input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-40"
          />

          {(statusFilter !== 'all' || sourceFilter !== 'all' || dateFilter || searchQuery) && (
            <Button
              variant="ghost"
              onClick={() => {
                setStatusFilter('all');
                setSourceFilter('all');
                setDateFilter('');
                setSearchQuery('');
              }}
            >
              Clear Filters
            </Button>
          )}
        </div>

        <AlertDialog open={!!collect} onOpenChange={open => !open && setCollect(null)}>
          {collect && (
            <AlertDialogContent className="max-w-sm">
              <AlertDialogHeader>
                <AlertDialogTitle>Record {COLLECT_METHODS[collect.via].label} payment?</AlertDialogTitle>
                <AlertDialogDescription>
                  {collect.booking.customer?.full_name || 'This customer'}'s booking will be marked Paid.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="flex items-baseline justify-between rounded-md border border-gray-200 px-4 py-3">
                <span className="text-sm text-gray-600">{collect.due > 0 ? 'Amount collected' : 'Nothing left to collect'}</span>
                <span className="text-2xl font-semibold tabular-nums text-gray-900">₹{collect.due.toLocaleString('en-IN')}</span>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={recordCollection}>Mark as paid</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          )}
        </AlertDialog>

        <AlertDialog open={!!closeBookingTarget} onOpenChange={open => !open && setCloseBookingTarget(null)}>
          {closeBookingTarget && (
            <AlertDialogContent className="max-w-sm">
              <AlertDialogHeader>
                <AlertDialogTitle>Close booking?</AlertDialogTitle>
                <AlertDialogDescription>
                  This booking is already in {bookingStatusLabel(closeBookingTarget.status)}. This action will Close the booking. Are you sure you want to Close this booking?
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Go back</AlertDialogCancel>
                <AlertDialogAction onClick={confirmCloseBooking}>Close booking</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          )}
        </AlertDialog>

        <Dialog open={!!closePaymentBooking} onOpenChange={open => !open && discardClosePayment()}>
          {closePaymentBooking && (
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Update payment to close booking</DialogTitle>
                <DialogDescription>
                  Select payment status. Cash or UPI is required when payment is Paid.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Payment Status</Label>
                  <Select value={closePaymentStatus} onValueChange={value => {
                    setClosePaymentStatus(value);
                    if (value !== 'paid') setClosePaymentVia('');
                  }}>
                    <SelectTrigger aria-label="Payment Status"><SelectValue placeholder="Select payment status" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                      <SelectItem value="pay_later">Pay Later</SelectItem>
                      {closePaymentStatus !== 'pending' && closePaymentStatus !== 'paid' && closePaymentStatus !== 'pay_later' && (
                        <SelectItem value={closePaymentStatus}>{closePaymentStatus}</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
                {closePaymentStatus === 'paid' && (
                  <div className="space-y-2">
                    <Label>Cash/Online</Label>
                    <Select value={closePaymentVia || undefined} onValueChange={setClosePaymentVia}>
                      <SelectTrigger aria-label="Cash or Online"><SelectValue placeholder="Select Cash or Online" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="upi">Online</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button type="button" variant="outline" className="sm:flex-1" disabled={closePaymentBusy} onClick={discardClosePayment}>
                    Discard
                  </Button>
                  <Button type="button" className="sm:flex-[1.4]" disabled={closePaymentBusy} onClick={updatePaymentAndCloseBooking}>
                    {closePaymentBusy ? 'Updating...' : 'Update Payment and Close Booking'}
                  </Button>
                </div>
              </div>
            </DialogContent>
          )}
        </Dialog>

        {/* Bookings Table */}
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
          </div>
        ) : (
          <div className="bg-white rounded-lg shadow overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-gray-50">
                  <TableHead>Customer</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>Date & Time</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Technician</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bookings.map((booking) => (
                  <TableRow key={booking.id} className="hover:bg-gray-50">
                    <TableCell>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium">{booking.customer?.full_name || 'Unknown'}</p>
                          {(() => {
                            const source = bookingSource(booking);
                            if (!source) return null;
                            const badge = source === 'admin'
                              ? { label: 'Admin', tip: 'Booking created by admin', className: 'bg-purple-100 text-purple-800 border-purple-300', Icon: Shield }
                              : source === 'website'
                                ? { label: 'Website', tip: 'Booking created from the website', className: 'bg-sky-100 text-sky-800 border-sky-300', Icon: Globe }
                                : { label: 'Mobile App', tip: 'Booking created from the mobile app', className: 'bg-emerald-100 text-emerald-800 border-emerald-300', Icon: Smartphone };
                            return (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Badge className={`${badge.className} flex items-center gap-1 px-1.5 py-0`}>
                                      <badge.Icon className="w-3 h-3" />
                                      {badge.label}
                                    </Badge>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>{badge.tip}</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            );
                          })()}
                        </div>
                        <p className="text-sm text-gray-500 flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {booking.customer?.phone || 'N/A'}
                        </p>
                        {booking.customer?.alternate_phone && (
                          <p className="text-xs text-gray-500">Alt: {booking.customer.alternate_phone}</p>
                        )}
                        {booking.service_address && (
                          <p className="text-xs text-gray-400 mt-1 max-w-[200px] truncate" title={booking.service_address}>
                            📍 {booking.service_address}
                          </p>
                        )}
                        {booking.latitude != null && booking.longitude != null && (
                          <a className="text-xs text-blue-600 underline" target="_blank" rel="noreferrer"
                            href={`https://www.google.com/maps?q=${booking.latitude},${booking.longitude}`}>
                            Location at booking
                          </a>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {booking.items && booking.items.length > 0 ? (
                        <ul className="space-y-1 list-disc list-inside marker:text-gray-400">
                          {booking.items.map((item) => (
                            <li key={item.id} className="text-sm">
                              <span className="font-medium">{item.service_name}</span>
                              {item.quantity > 1 && (
                                <span className="text-gray-500"> × {item.quantity}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-gray-400 text-sm">N/A</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-gray-400" />
                        <span>{booking.booking_date}</span>
                      </div>
                      <div className="flex items-center gap-1 text-sm text-gray-500">
                        <Clock className="w-3 h-3" />
                        <span>{booking.booking_time}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <div className="flex items-center gap-1 font-medium text-gray-900">
                          <IndianRupee className="w-3 h-3" />
                          {booking.final_amount}
                        </div>
                        {booking.total_amount !== booking.final_amount && (
                          <div className="text-xs text-gray-500">
                            Initial: ₹{booking.total_amount}
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex w-[8.5rem] flex-col items-center gap-1.5">
                        {getPaymentBadge(booking.payment_status)}
                        {renderCollection(booking)}
                      </div>
                    </TableCell>
                    <TableCell>
                      {getStatusBadge(booking.status)}
                    </TableCell>
                    <TableCell>
                      {booking.technician ? (
                        <div>
                          <p className="font-medium">{booking.technician.name}</p>
                          <p className="text-xs text-gray-500">{booking.technician.phone}</p>
                        </div>
                      ) : (
                        <span className="text-gray-400 text-sm">Not assigned</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" title="Edit booking, add services or parts" aria-label="Edit booking" onClick={() => navigate(`/admin/bookings/${booking.id}`)}>
                          <Pencil className="w-4 h-4" />
                        </Button>

                        {booking.status === 'cancelled' && (
                          <Button
                            size="sm"
                            variant="outline"
                            title="Recreate booking"
                            aria-label="Recreate booking"
                            onClick={() => navigate(`/admin/bookings/${booking.id}?recreate=1`)}
                          >
                            <RefreshCw className="w-4 h-4" />
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedBooking(booking);
                            setSelectedTechnician(booking.technician_id || '');
                            setAdminNotes(booking.notes || '');
                            setAssignModalOpen(true);
                          }}
                          disabled={booking.status === 'completed' || booking.status === 'cancelled'}
                          title="Assign Technician"
                        >
                          <UserPlus className="w-4 h-4" />
                        </Button>
                        
                        {booking.status === 'pending' && (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                            title="Cancel Booking"
                          >
                            <XCircle className="w-4 h-4" />
                          </Button>
                        )}
                        
                        {booking.status === 'in_progress' && (
                          <Button
                            size="sm"
                            variant="default"
                            className="bg-green-600 hover:bg-green-700"
                            onClick={() => updateBookingStatus(booking.id, 'completed')}
                            title="Mark Complete"
                          >
                            <CheckCircle className="w-4 h-4" />
                          </Button>
                        )}

                        {booking.status !== 'completed' && booking.status !== 'cancelled' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-green-600 text-green-700 hover:bg-green-50"
                            onClick={() => setCloseBookingTarget(booking)}
                            title="Close Booking & Notify Customer"
                          >
                            <CheckSquare className="w-4 h-4 mr-1" />
                            Close
                          </Button>
                        )}

                        {booking.status === 'completed' && (() => {
                          const withinWindow = isWithin10Days(booking.created_at);
                          return (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className={withinWindow
                                        ? 'border-orange-400 text-orange-600 hover:bg-orange-50'
                                        : 'opacity-50 cursor-not-allowed'
                                      }
                                      onClick={() => {
                                        if (!withinWindow) return;
                                        setRecomplaintBooking(booking);
                                        setRecomplaintModalOpen(true);
                                      }}
                                      disabled={!withinWindow}
                                    >
                                      <RotateCcw className="w-4 h-4" />
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>{withinWindow ? 'Register Recomplaint' : 'Recomplaint window expired'}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          );
                        })()}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                
                {bookings.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-12 text-gray-500">
                      {searchQuery || statusFilter !== 'all' || dateFilter
                        ? 'No bookings match your filters'
                        : 'No bookings found. Click "Create Booking" to add one.'}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            {totalMatching > PAGE_SIZE && (
              <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-gray-600">
                <span className="tabular-nums">
                  {page * PAGE_SIZE + 1}-{Math.min((page + 1) * PAGE_SIZE, totalMatching)} of {totalMatching}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)}>Previous</Button>
                  <Button variant="outline" size="sm" disabled={(page + 1) * PAGE_SIZE >= totalMatching || loading} onClick={() => setPage(p => p + 1)}>Next</Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Assign Technician Modal */}
        <Dialog open={assignModalOpen} onOpenChange={setAssignModalOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Assign Technician</DialogTitle>
              <DialogDescription>
                Select a technician for this booking.
              </DialogDescription>
            </DialogHeader>
            
            {selectedBooking && (
              <div className="space-y-4 py-4">
                {/* Booking Summary */}
                <div className="bg-gray-50 p-4 rounded-lg space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-500">Service:</span>
                    <span className="font-medium">{selectedBooking.items?.[0]?.service_name || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Customer:</span>
                    <span className="font-medium">{selectedBooking.customer?.full_name || 'Unknown'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Date:</span>
                    <span>{selectedBooking.booking_date} at {selectedBooking.booking_time}</span>
                  </div>
                  <div className="border-t pt-2 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Initial Booking Amount:</span>
                      <span className="font-medium">₹{selectedBooking.total_amount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Final Amount (Paid):</span>
                      <span className="font-medium text-green-700">₹{selectedBooking.final_amount}</span>
                    </div>
                    {selectedBooking.total_amount !== selectedBooking.final_amount && (
                      <div className="flex justify-between pt-1">
                        <span className="text-gray-500">Difference:</span>
                        <span className="font-medium text-orange-600">
                          {selectedBooking.final_amount > selectedBooking.total_amount ? '+' : '-'}₹{Math.abs(selectedBooking.final_amount - selectedBooking.total_amount)}
                        </span>
                      </div>
                    )}
                  </div>
                  {selectedBooking.service_address && (
                    <div className="pt-2 border-t">
                      <span className="text-gray-500 block mb-1">Service Address:</span>
                      <span className="text-gray-700">{selectedBooking.service_address}</span>
                    </div>
                  )}
                </div>

                {/* Technician Selection */}
                <div>
                  <Label className="mb-2 block">Select Technician *</Label>
                  <Select value={selectedTechnician} onValueChange={setSelectedTechnician}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a technician" />
                    </SelectTrigger>
                    <SelectContent>
                      {technicians.map((tech) => (
                        <SelectItem key={tech.id} value={tech.id}>
                          <div className="flex items-center gap-2">
                            <span>{tech.name}</span>
                            <Badge variant={tech.status === 'available' ? 'default' : 'secondary'} className="text-xs">
                              {tech.status}
                            </Badge>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Admin Notes */}
                <div>
                  <Label className="mb-2 block">Notes (Optional)</Label>
                  <Textarea
                    placeholder="Add any special instructions..."
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    rows={3}
                  />
                </div>
              </div>
            )}
            
            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button variant="outline" onClick={() => setAssignModalOpen(false)}>
                Cancel
              </Button>
              <Button 
                onClick={assignTechnician} 
                disabled={!selectedTechnician || assigning}
              >
                {assigning ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Assigning...
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4 mr-2" />
                    Assign
                  </>
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Create Booking Modal */}
        <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Create New Booking</DialogTitle>
              <DialogDescription>
                Manually create a booking for a customer.
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-4 py-4">
              {/* Customer: look up by mobile number */}
              <div>
                <Label htmlFor="customer-phone" className="mb-2 block">Customer mobile *</Label>
                {newBooking.customerId ? (
                  <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{newBooking.customerName || 'Unnamed customer'}</div>
                      <div className="font-mono text-sm text-muted-foreground tabular-nums">{newBooking.customerPhone}</div>
                      {newBooking.streetArea && (
                        <div className="mt-1 text-sm text-muted-foreground line-clamp-2">{newBooking.streetArea}</div>
                      )}
                    </div>
                    <Button type="button" variant="ghost" size="sm" onClick={clearSelectedCustomer}>Change</Button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="customer-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="10-digit mobile number"
                        className="pl-9 font-mono tabular-nums"
                        value={newBooking.customerPhone}
                        onChange={(e) => handleCustomerPhoneChange(e.target.value)}
                        aria-describedby="customer-phone-hint"
                      />
                    </div>

                    {customerLookup === 'loading' && (
                      <div className="mt-2 space-y-2 rounded-md border p-3" aria-busy="true">
                        <Skeleton className="h-4 w-2/3" />
                        <Skeleton className="h-3 w-1/2" />
                      </div>
                    )}

                    {customerLookup === 'done' && customerMatches.length > 0 && (
                      <ul className="mt-2 divide-y overflow-hidden rounded-md border" aria-label="Matching customers">
                        {customerMatches.map((c) => (
                          <li key={c.user_id}>
                            <button
                              type="button"
                              onClick={() => selectCustomer(c)}
                              className="no-btn-elastic w-full px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                            >
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="truncate font-medium">{c.full_name || 'Unnamed customer'}</span>
                                <span className="shrink-0 font-mono text-sm text-muted-foreground tabular-nums">{c.phone}</span>
                              </div>
                              {(c.address || c.address_line2) && (
                                <div className="mt-0.5 truncate text-sm text-muted-foreground">
                                  {[c.address, c.address_line2].filter(Boolean).join(', ')}
                                </div>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <p id="customer-phone-hint" className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
                      {customerLookup === 'idle' && 'Type at least 4 digits to find an existing customer.'}
                      {customerLookup === 'done' && customerMatches.length > 0 && 'Select the customer to fill in their details.'}
                      {customerLookup === 'done' && customerMatches.length === 0 && newBooking.customerPhone.length < 10 && 'No match yet. Enter the full 10-digit number.'}
                      {isNewCustomer && 'No customer with this number. A new profile will be created.'}
                    </p>
                  </>
                )}
              </div>

              {isNewCustomer && (
                <div>
                  <Label htmlFor="customer-name" className="mb-2 block">Customer name</Label>
                  <Input
                    id="customer-name"
                    placeholder="Enter customer name"
                    value={newBooking.customerName}
                    onChange={(e) => setNewBooking(prev => ({ ...prev, customerName: e.target.value }))}
                  />
                </div>
              )}

              {/* Service Address */}
              <div className="space-y-3 p-4 bg-gray-50 rounded-lg">
                <Label className="mb-2 block font-semibold text-gray-700">Service Address *</Label>
                
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="mb-1 block text-sm text-gray-600">Flat/Apt No.</Label>
                    <Input
                      placeholder="e.g., A-101, Flat 5"
                      value={newBooking.flatNo}
                      onChange={(e) => setNewBooking(prev => ({ ...prev, flatNo: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label className="mb-1 block text-sm text-gray-600">Building Name</Label>
                    <Input
                      placeholder="e.g., Sunshine Apartments"
                      value={newBooking.buildingName}
                      onChange={(e) => setNewBooking(prev => ({ ...prev, buildingName: e.target.value }))}
                    />
                  </div>
                </div>
                
                <div>
                  <Label className="mb-1 block text-sm text-gray-600">Street / Area</Label>
                  <Input
                    placeholder="e.g., MG Road, Sector 15"
                    value={newBooking.streetArea}
                    onChange={(e) => setNewBooking(prev => ({ ...prev, streetArea: e.target.value }))}
                  />
                </div>
                
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="mb-1 block text-sm text-gray-600">Landmark (Optional)</Label>
                    <Input
                      placeholder="e.g., Near City Mall"
                      value={newBooking.landmark}
                      onChange={(e) => setNewBooking(prev => ({ ...prev, landmark: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label className="mb-1 block text-sm text-gray-600">Pin Code *</Label>
                    <Input
                      placeholder="6-digit pincode"
                      value={newBooking.pincode}
                      onChange={(e) => setNewBooking(prev => ({ ...prev, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      maxLength={6}
                    />
                  </div>
                </div>
              </div>

              {/* Service Selection */}
              <div>
                <Label className="mb-2 block">Service *</Label>
                <Select onValueChange={handleServiceSelect}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a service" />
                  </SelectTrigger>
                  <SelectContent>
                    {services.map((service) => (
                      <SelectItem key={service.id} value={service.id}>
                        {service.name} ({service.service_type}) - ₹{service.price}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Date & Time */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="mb-2 block">Booking Date *</Label>
                  <Input
                    type="date"
                    value={newBooking.bookingDate}
                    onChange={(e) => setNewBooking(prev => ({ ...prev, bookingDate: e.target.value }))}
                    min={(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()}
                  />
                </div>
                <div>
                  <Label className="mb-2 block">Booking Time *</Label>
                  <Select onValueChange={(v) => setNewBooking(prev => ({ ...prev, bookingTime: v }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select time" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="09:00 AM">09:00 AM</SelectItem>
                      <SelectItem value="10:00 AM">10:00 AM</SelectItem>
                      <SelectItem value="11:00 AM">11:00 AM</SelectItem>
                      <SelectItem value="12:00 PM">12:00 PM</SelectItem>
                      <SelectItem value="01:00 PM">01:00 PM</SelectItem>
                      <SelectItem value="02:00 PM">02:00 PM</SelectItem>
                      <SelectItem value="03:00 PM">03:00 PM</SelectItem>
                      <SelectItem value="04:00 PM">04:00 PM</SelectItem>
                      <SelectItem value="05:00 PM">05:00 PM</SelectItem>
                      <SelectItem value="06:00 PM">06:00 PM</SelectItem>
                      <SelectItem value="07:00 PM">07:00 PM</SelectItem>
                      <SelectItem value="08:00 PM">08:00 PM</SelectItem>
                      <SelectItem value="09:00 PM">09:00 PM</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Technician (Optional) */}
              <div>
                <Label className="mb-2 block">Assign Technician (Optional)</Label>
                <Select onValueChange={(v) => setNewBooking(prev => ({ ...prev, technicianId: v === 'none' ? '' : v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select technician (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None - Assign Later</SelectItem>
                    {technicians.map((tech) => (
                      <SelectItem key={tech.id} value={tech.id}>
                        <div className="flex items-center gap-2">
                          <span>{tech.name}</span>
                          <Badge variant={tech.status === 'available' ? 'default' : 'secondary'} className="text-xs">
                            {tech.status}
                          </Badge>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Payment Status */}
              <div>
                <Label className="mb-2 block">Payment Status</Label>
                <Select 
                  value={newBooking.paymentMode} 
                  onValueChange={(v) => setNewBooking(prev => ({ ...prev, paymentMode: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="pay_later">Pay Later</SelectItem>
                    <SelectItem value="paid">Paid (Received)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Special Instructions */}
              <div>
                <Label className="mb-2 block">Special Instructions</Label>
                <Textarea
                  placeholder="Any special instructions or notes..."
                  value={newBooking.specialInstructions}
                  onChange={(e) => setNewBooking(prev => ({ ...prev, specialInstructions: e.target.value }))}
                  rows={3}
                />
              </div>
            </div>
            
            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button variant="outline" onClick={() => setCreateModalOpen(false)}>
                Cancel
              </Button>
              <Button 
                onClick={createBookingManually} 
                disabled={creating || !customerReady || !newBooking.serviceId || !newBooking.bookingDate || !newBooking.bookingTime || !newBooking.pincode || newBooking.pincode.length !== 6}
                className="bg-green-600 hover:bg-green-700"
              >
                {creating ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 mr-2" />
                    Create Booking
                  </>
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        {/* Recomplaint Confirmation Dialog */}
        <Dialog open={recomplaintModalOpen} onOpenChange={setRecomplaintModalOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Register Recomplaint</DialogTitle>
              <DialogDescription>
                This will re-assign the booking to the same technician and send it back to their dashboard.
              </DialogDescription>
            </DialogHeader>

            {recomplaintBooking && (
              <div className="bg-gray-50 p-4 rounded-lg space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-500">Customer:</span>
                  <span className="font-medium">{recomplaintBooking.customer?.full_name || 'Unknown'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Service:</span>
                  <span className="font-medium">{recomplaintBooking.items?.[0]?.service_name || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Booking ID:</span>
                  <span className="font-mono text-xs">{recomplaintBooking.id.slice(0, 8)}...</span>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button variant="outline" onClick={() => setRecomplaintModalOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleRecomplaint}
                disabled={recomplaining}
                className="bg-orange-500 hover:bg-orange-600 text-white"
              >
                {recomplaining ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-4 h-4 mr-2" />
                    Confirm Recomplaint
                  </>
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
