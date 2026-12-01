import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Plus, Search } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { adminApi, loadCatalog, type RatePart } from './adminApi';

// The parts rate card (service_parts). Saved through the admin API; a price change never
// touches parts already on bookings, they keep the price they were added at.

const ALL = '__all__';
type Draft = { id?: string; name: string; category: string; section: string; unit: string; price: string; priceType: string; needsReview: boolean; isActive: boolean };
const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function RateCardPanel() {
  const { toast } = useToast();
  const [parts, setParts] = useState<RatePart[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () => adminApi<{ parts: RatePart[] }>('parts-catalog', { query: { all: '1' } })
    .then(d => { setParts(d.parts); setError(''); }, (e: unknown) => setError(e instanceof Error ? e.message : 'Could not load the rate card'));
  useEffect(() => { load(); }, []);

  const categories = useMemo(() => [...new Set((parts || []).map(p => p.category))].sort(), [parts]);
  const priceTypes = useMemo(() => [...new Set((parts || []).map(p => p.priceType))].sort(), [parts]);
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (parts || [])
      .filter(p => category === ALL || p.category === category)
      .filter(p => words.every(w => `${p.name} ${p.section || ''}`.toLowerCase().includes(w)));
  }, [parts, query, category]);

  // A new part gets the price type most parts like it use (priced or price-on-site).
  const typicalType = (priced: boolean) => {
    const counts = new Map<string, number>();
    (parts || []).filter(p => (p.price !== null) === priced).forEach(p => counts.set(p.priceType, (counts.get(p.priceType) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || priceTypes[0] || '';
  };

  const edit = (p: RatePart) => setDraft({
    id: p.id, name: p.name, category: p.category, section: p.section || '', unit: p.unit || '',
    price: p.price === null ? '' : String(p.price), priceType: p.priceType, needsReview: p.needsReview, isActive: p.isActive,
  });
  const create = () => setDraft({
    name: '', category: category === ALL ? '' : category, section: '', unit: '', price: '', priceType: typicalType(true), needsReview: false, isActive: true,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      const r = await adminApi<{ part: RatePart; warning?: string }>('rate-card-save', {
        body: {
          id: draft.id, name: draft.name, category: draft.category, section: draft.section || null, unit: draft.unit || null,
          price: draft.price === '' ? null : Number(draft.price), price_type: draft.priceType,
          needs_review: draft.needsReview, is_active: draft.isActive,
        },
      });
      toast({ title: draft.id ? 'Part updated' : 'Part added', description: r.warning || r.part.name });
      setDraft(null);
      loadCatalog(true); // the booking dialog picks up the change
      await load();
    } catch (err) {
      toast({ title: 'Not saved', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (error && !parts) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!parts) return <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading rate card" /></div>;

  const reviewCount = parts.filter(p => p.needsReview && p.isActive).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search parts" placeholder="Search parts" value={query} onChange={e => setQuery(e.target.value)} className="pl-9" />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger aria-label="Filter by appliance" className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All appliances</SelectItem>
            {categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button onClick={create}><Plus className="mr-2 h-4 w-4" />Add part</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {shown.length} of {parts.length} parts{reviewCount > 0 && <> · <span className="text-amber-700">{reviewCount} prices need checking</span></>}
      </p>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Part</TableHead>
            <TableHead>Appliance</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead className="w-12"><span className="sr-only">Edit</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map(p => (
            <TableRow key={p.id} className={p.isActive ? undefined : 'text-muted-foreground'}>
              <TableCell>
                <span className="font-medium">{p.name}</span>
                <span className="ml-2 inline-flex gap-1 align-middle">
                  {p.needsReview && <Badge variant="outline" className="border-amber-300 text-amber-800"><AlertTriangle className="mr-1 h-3 w-3" />Check price</Badge>}
                  {!p.isActive && <Badge variant="outline">Hidden</Badge>}
                </span>
              </TableCell>
              <TableCell className="text-sm">{[p.category, p.section].filter(Boolean).join(' · ')}</TableCell>
              <TableCell className="text-right tabular-nums">
                {p.price === null ? <span className="text-sm text-muted-foreground">On site</span> : `${money(p.price)}${p.unit ? `/${p.unit}` : ''}`}
              </TableCell>
              <TableCell>
                <Button size="icon" variant="ghost" onClick={() => edit(p)} aria-label={`Edit ${p.name}`}><Pencil className="h-4 w-4" /></Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No parts match.</p>}

      <Dialog open={!!draft} onOpenChange={o => !o && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit part' : 'Add part'}</DialogTitle>
            <DialogDescription>Price changes apply to parts added from now on. Bookings keep the price they were billed at.</DialogDescription>
          </DialogHeader>
          {draft && (
            <form onSubmit={save} className="space-y-4">
              <div>
                <Label htmlFor="rc-name">Name</Label>
                <Input id="rc-name" required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="rc-category">Appliance</Label>
                  <Input id="rc-category" required list="rc-categories" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} />
                  <datalist id="rc-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
                </div>
                <div>
                  <Label htmlFor="rc-section">Section</Label>
                  <Input id="rc-section" value={draft.section} onChange={e => setDraft({ ...draft, section: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label htmlFor="rc-price">Price (₹)</Label>
                  <Input
                    id="rc-price" type="number" inputMode="decimal" min={0} step="0.01" placeholder="On site" value={draft.price}
                    onChange={e => setDraft({ ...draft, price: e.target.value, priceType: draft.id ? draft.priceType : typicalType(e.target.value !== '') })}
                  />
                </div>
                <div>
                  <Label htmlFor="rc-unit">Unit</Label>
                  <Input id="rc-unit" placeholder="e.g. mtr" value={draft.unit} onChange={e => setDraft({ ...draft, unit: e.target.value })} />
                </div>
                <div>
                  <Label>Price type</Label>
                  <Select value={draft.priceType} onValueChange={t => setDraft({ ...draft, priceType: t })}>
                    <SelectTrigger aria-label="Price type"><SelectValue /></SelectTrigger>
                    <SelectContent>{priceTypes.map(t => <SelectItem key={t} value={t}>{t.replace(/_/g, ' ')}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Leave the price empty when it depends on the model. The admin enters it when adding the part to a booking.</p>
              <div className="flex flex-wrap gap-6 text-sm">
                <label className="flex items-center gap-2">
                  <Checkbox checked={draft.needsReview} onCheckedChange={c => setDraft({ ...draft, needsReview: c === true })} />Price needs checking
                </label>
                <label className="flex items-center gap-2">
                  <Checkbox checked={draft.isActive} onCheckedChange={c => setDraft({ ...draft, isActive: c === true })} />Show in the booking search
                </label>
              </div>
              <Button type="submit" className="w-full" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{draft.id ? 'Save part' : 'Add part'}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
