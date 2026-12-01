import { useCallback, useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Loader2, Send } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { adminApi } from './adminApi';

// The bill for one booking and the "Send updated bill" push. Every number comes from the server
// (api/_lib/balance.ts); nothing here adds money up itself.

type Bill = { total: number; paid: number; balanceDue: number; status: string };

export const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** The booking's bill from the server. Call refresh() after saving the booking. */
export function useBookingBill(bookingId: string) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const d = await adminApi<{ bill: Bill; lastSentAt: string | null }>('bill', { query: { bookingId } });
      setBill(d.bill);
      setLastSentAt(d.lastSentAt);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the bill');
    }
  }, [bookingId]);

  useEffect(() => { setBill(null); refresh(); }, [refresh]);
  return { bill, lastSentAt, error, refresh };
}
export type BookingBill = ReturnType<typeof useBookingBill>;

interface SummaryProps {
  bookingId: string;
  state: BookingBill;
  /** Saves unsaved edits; false if that failed. Runs before the bill is sent. */
  saveFirst: () => Promise<boolean>;
  /** The edit form has unsaved changes. */
  blocked: boolean;
}

export function BillSummary({ bookingId, state, saveFirst, blocked }: SummaryProps) {
  const { toast } = useToast();
  const { bill, lastSentAt, error, refresh } = state;
  const [sending, setSending] = useState(false);

  const send = async () => {
    setSending(true);
    try {
      if (!(await saveFirst())) throw new Error('Fix the booking form first. The bill was not sent.');
      const r = await adminApi<{ bill: Bill; warning?: string }>('send-bill', { body: { bookingId } });
      toast({
        title: 'Bill sent to the app',
        description: [r.bill.balanceDue > 0 ? `The customer can now pay ${money(r.bill.balanceDue)}.` : 'Nothing is due.', r.warning].filter(Boolean).join(' '),
      });
      await refresh();
    } catch (e) {
      toast({ title: 'Bill not sent', description: e instanceof Error ? e.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  if (error && !bill) return <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-700">Bill: {error}</p>;
  if (!bill) return <div className="h-40 animate-pulse rounded-lg bg-gray-50" aria-busy="true" aria-label="Loading bill" />;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-gray-600">Bill total</dt><dd className="text-right tabular-nums">{money(bill.total)}</dd>
        <dt className="text-gray-600">Already paid</dt><dd className="text-right tabular-nums">-{money(bill.paid)}</dd>
        <dt className="border-t border-gray-200 pt-2 font-semibold text-gray-900">Amount due</dt>
        <dd className="border-t border-gray-200 pt-2 text-right text-xl font-semibold tabular-nums">{money(bill.balanceDue)}</dd>
      </dl>
      {blocked && <p className="text-xs text-amber-700">Changes aren't saved yet. Sending the bill saves them first.</p>}

      {bill.status !== 'cancelled' && (
        <div className="space-y-1.5">
          <Button type="button" className="w-full" onClick={send} disabled={sending}>
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            {blocked ? 'Save and send updated bill' : 'Send updated bill'}
          </Button>
          <p className="text-xs text-gray-600">
            Sends a notification to the customer's app. It opens the bill with a Pay now button.{' '}
            {lastSentAt ? `Last sent ${formatDistanceToNow(new Date(lastSentAt), { addSuffix: true })}.` : 'Not sent yet.'}
          </p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
