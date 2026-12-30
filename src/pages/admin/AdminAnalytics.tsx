import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useAdmin } from "@/hooks/useAdmin";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Lock } from "lucide-react";

const COLORS = {
  revenue: "hsl(var(--primary))",
  completed: "#16a34a",
  pending: "#d97706",
  cancelled: "#dc2626",
  progress: "#2563eb",
  neutral: "#6b7280",
};

const PRESETS = [
  ["today", "Today"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["3m", "Last 3 months"],
  ["6m", "Last 6 months"],
  ["12m", "Last 12 months"],
  ["fy", "This financial year"],
  ["custom", "Custom date range"],
] as const;

type TechRow = {
  id: string; name: string; rank: number; assigned: number; completed: number; pending: number;
  cancelled: number; completionPct: number; cancellationPct: number; revenue: number; avgTicket: number;
};

type AnalyticsResponse = {
  success: boolean;
  message?: string;
  range: { from: string; to: string };
  limitations: string[];
  kpis: {
    revenue: number; revenueChange: number | null; collectedRevenue: number; outstanding: number;
    bookings: number; bookingsChange: number | null; completed: number; completionPct: number;
    cancelled: number; cancellationPct: number; cancellationChange: number | null;
    avgTicket: number; pending: number; awaitingAssignment: number; assignedOpen: number;
  };
  revenueByMonth: { month: string; revenue: number; bookings: number; collected: number; previousRevenue?: number }[];
  efficiency?: { avgAssignHours: number | null; avgCompleteHours: number | null };
  mom: { currentMonth: string | null; currentRevenue: number; previousMonth: string | null; previousRevenue: number; difference: number; growthPct: number | null };
  revenueTrend: { period: string; revenue: number; bookings: number }[];
  trendMode: "month" | "week";
  technicians: TechRow[];
  technicianMonths: { technicianId: string; technician: string; month: string; assigned: number; completed: number; cancelled: number; pending: number; revenue: number }[];
  services: { category: string; revenue: number; jobs: number; lines: number }[];
  customers: { customers: number; newCustomers: number; returningCustomers: number; repeatCustomers: number; repeatRate: number };
  statusMix: { status: string; count: number }[];
  filterOptions: { technicians: { id: string; name: string }[]; serviceTypes: string[] };
};

const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n || 0);
const num = (n: number) => new Intl.NumberFormat("en-IN").format(n || 0);
const pct = (n: number | null) => n == null ? "N/A" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;

function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const analyticsCache = new Map<string, { at: number; data: any }>();
const ACCESS_DENIED = "ANALYTICS_ACCESS_DENIED";

async function fetchAnalytics(params: URLSearchParams) {
  // Keyed by session so another admin signing in on the same tab never sees cached figures.
  const key = `${localStorage.getItem("auth_token") || ""}|${params}`;
  const cached = analyticsCache.get(key);
  if (cached && Date.now() - cached.at < 60000) return cached.data;
  const res = await fetch(`/api/admin/analytics?${params}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem("auth_token") || ""}` },
  });
  const data = await res.json().catch(() => ({}));
  if (data.code === ACCESS_DENIED) throw new Error(ACCESS_DENIED);
  if (!res.ok || !data.success) throw new Error(data.message || "Could not load analytics");
  analyticsCache.set(key, { at: Date.now(), data });
  return data;
}

function RevenueTooltip({ active, payload, label }: { active?: boolean; payload?: { payload: { revenue: number; bookings: number; previousRevenue?: number } }[]; label?: string }) {
  if (!active || !payload?.[0]) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-md border bg-background px-3 py-2 text-xs shadow-sm">
      <p className="font-medium">{label}</p>
      <p>Revenue {inr(row.revenue)}</p>
      <p>Completed bookings {num(row.bookings)}</p>
      {row.previousRevenue != null && <p>Previous month {inr(row.previousRevenue)}</p>}
    </div>
  );
}

function AnalyticsLoader() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/75 backdrop-blur-[2px]" role="status" aria-live="polite" aria-label="Loading analytics">
      <div className="flex flex-col items-center gap-4">
        <div className="relative h-16 w-16">
          <div className="absolute inset-0 rounded-full border-[3px] border-slate-200" />
          <div className="absolute inset-0 animate-spin rounded-full border-[3px] border-transparent border-t-[#1277BD] border-r-[#1277BD]" />
          <div className="absolute inset-2 animate-spin rounded-full border-[3px] border-transparent border-b-[#FBB044] [animation-direction:reverse] [animation-duration:1.1s]" />
          <Loader2 className="absolute inset-0 m-auto h-5 w-5 animate-spin text-[#1277BD]" />
        </div>
        <div className="text-center">
          <p className="text-sm font-medium text-slate-800">Loading analytics</p>
          <p className="mt-1 text-xs text-slate-500">Fetching the latest figures</p>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, change }: { label: string; value: string; hint: string; change?: number | null }) {
  const tone = change == null ? "text-muted-foreground" : change >= 0 ? "text-green-700" : "text-red-700";
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
        {change !== undefined && <p className={`mt-1 text-xs font-medium ${tone}`}>{pct(change)} vs previous period</p>}
      </CardContent>
    </Card>
  );
}

export default function AdminAnalytics() {
  const { isAdmin, canViewAnalytics, loading } = useAdmin();
  const navigate = useNavigate();
  const [preset, setPreset] = useState("12m");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [technicianId, setTechnicianId] = useState("all");
  const [serviceType, setServiceType] = useState("all");
  const [status, setStatus] = useState("all");
  const [trend, setTrend] = useState<"month" | "week">("month");
  const [techSearch, setTechSearch] = useState("");
  const [techQuery, setTechQuery] = useState("");
  const [ticketMode, setTicketMode] = useState<"total" | "month">("total");
  const [sortKey, setSortKey] = useState<keyof TechRow>("revenue");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [matrixView, setMatrixView] = useState<"month" | "technician">("month");
  const [drill, setDrill] = useState<TechRow | null>(null);

  useEffect(() => {
    if (!loading && !isAdmin) navigate("/");
  }, [isAdmin, loading, navigate]);

  useEffect(() => {
    const timer = setTimeout(() => setTechQuery(techSearch), 250);
    return () => clearTimeout(timer);
  }, [techSearch]);

  const params = useMemo(() => {
    const q = new URLSearchParams({ preset, trend });
    if (preset === "custom") { q.set("from", customFrom); q.set("to", customTo); }
    if (technicianId !== "all") q.set("technicianId", technicianId);
    if (serviceType !== "all") q.set("serviceType", serviceType);
    if (status !== "all") q.set("status", status);
    return q;
  }, [preset, customFrom, customTo, technicianId, serviceType, status, trend]);

  const ready = isAdmin && canViewAnalytics && (preset !== "custom" || (!!customFrom && !!customTo));
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadingData, setLoadingData] = useState(false);
  const [ticketRows, setTicketRows] = useState<{ id: string; date: string; status: string; amount: number; services: string[] }[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoadingData(true);
    setLoadError("");
    fetchAnalytics(params)
      .then((result) => { if (!cancelled) { setData(result as AnalyticsResponse); setLoadedKey(params.toString()); } })
      .catch((error: Error) => { if (!cancelled) { setData(null); setLoadedKey(""); setLoadError(error.message); } })
      .finally(() => { if (!cancelled) setLoadingData(false); });
    return () => { cancelled = true; };
  }, [ready, params]);

  useEffect(() => {
    if (!drill) { setTicketRows([]); return; }
    let cancelled = false;
    setTicketsLoading(true);
    const q = new URLSearchParams(params);
    q.set("view", "tickets");
    q.set("technicianId", drill.id);
    fetchAnalytics(q)
      .then((result) => { if (!cancelled) setTicketRows(result.tickets || []); })
      .catch(() => { if (!cancelled) setTicketRows([]); })
      .finally(() => { if (!cancelled) setTicketsLoading(false); });
    return () => { cancelled = true; };
  }, [drill, params]);
  const technicians = useMemo(() => {
    const q = techQuery.trim().toLowerCase();
    const rows = (data?.technicians || []).filter(t => !q || t.name.toLowerCase().includes(q));
    return [...rows].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const cmp = typeof av === "string" ? av.localeCompare(String(bv)) : Number(av) - Number(bv);
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [data, techQuery, sortKey, sortDir]);

  const reset = () => {
    setPreset("12m");
    setCustomFrom("");
    setCustomTo("");
    setTechnicianId("all");
    setServiceType("all");
    setStatus("all");
    setTrend("month");
  };

  const toggleSort = (key: keyof TechRow) => {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir(key === "name" ? "asc" : "desc"); }
  };

  const showLoader = loading || (ready && !loadError && (loadingData || loadedKey !== params.toString()));

  if (loading) return <AnalyticsLoader />;
  if (!isAdmin) return null;

  if (!canViewAnalytics || loadError === ACCESS_DENIED) {
    return (
      <div className="min-h-screen flex bg-background">
        <AdminSidebar />
        <main className="min-w-0 flex-1 flex items-center justify-center p-4 pb-20 lg:pb-4">
          <Card className="w-full max-w-md">
            <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
              <div className="mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
                <Lock className="h-6 w-6 text-muted-foreground" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight">You don't have access to this tab.</h1>
              <p className="text-sm text-muted-foreground">Please request admin for access.</p>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-background">
      {showLoader && <AnalyticsLoader />}
      <AdminSidebar />
      <main className="min-w-0 flex-1 overflow-auto pb-20 lg:pb-0">
        <div className="p-4 sm:p-6 lg:p-8 space-y-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Analytics</h1>
            <p className="text-sm text-muted-foreground">Revenue, technicians, services, and customer growth. Dates use India time.</p>
          </div>

          <Card>
            <CardContent className="pt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
              <Select value={preset} onValueChange={setPreset}>
                <SelectTrigger><SelectValue placeholder="Date range" /></SelectTrigger>
                <SelectContent>{PRESETS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
              {preset === "custom" && <>
                <Input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} aria-label="From date" />
                <Input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} aria-label="To date" />
              </>}
              <Select value={technicianId} onValueChange={setTechnicianId}>
                <SelectTrigger><SelectValue placeholder="Technician" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All technicians</SelectItem>
                  {(data?.filterOptions.technicians || []).map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={serviceType} onValueChange={setServiceType}>
                <SelectTrigger><SelectValue placeholder="Service" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All services</SelectItem>
                  {(data?.filterOptions.serviceTypes || []).map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="assigned">Assigned</SelectItem>
                  <SelectItem value="accepted">Accepted</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={reset}>Reset filters</Button>
            </CardContent>
          </Card>

          {loadError && <Card><CardContent className="pt-6 text-sm text-red-700">{loadError}</CardContent></Card>}

          {data && loadedKey === params.toString() && <>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              <Kpi label="Total revenue" value={inr(data.kpis.revenue)} hint={`Collected ${inr(data.kpis.collectedRevenue)} · Outstanding ${inr(data.kpis.outstanding)}`} change={data.kpis.revenueChange} />
              <Kpi label="Total bookings" value={num(data.kpis.bookings)} hint="Created in the selected period" change={data.kpis.bookingsChange} />
              <Kpi label="Completed tickets" value={num(data.kpis.completed)} hint={`${data.kpis.completionPct.toFixed(1)}% completion against bookings created in this period`} />
              <Kpi label="Cancellation rate" value={`${data.kpis.cancellationPct.toFixed(1)}%`} hint={`${num(data.kpis.cancelled)} cancelled`} change={data.kpis.cancellationChange} />
              <Kpi label="Average ticket value" value={inr(data.kpis.avgTicket)} hint="Completed revenue ÷ completed bookings" />
              <Kpi label="Pending tickets" value={num(data.kpis.pending)} hint={`${num(data.kpis.awaitingAssignment)} awaiting assignment · ${num(data.kpis.assignedOpen)} assigned, not completed`} />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => downloadCsv("monthly-revenue.csv", [["Month", "Revenue", "Previous month revenue", "Completed bookings", "Collected"], ...data.revenueByMonth.map(r => [r.month, r.revenue, r.previousRevenue || 0, r.bookings, r.collected])])}>Export monthly revenue</Button>
              <Button variant="outline" onClick={() => downloadCsv("technician-performance.csv", [["Rank", "Technician", "Assigned", "Completed", "Pending", "Cancelled", "Completion %", "Cancellation %", "Revenue", "Avg ticket"], ...data.technicians.map(t => [t.rank, t.name, t.assigned, t.completed, t.pending, t.cancelled, t.completionPct.toFixed(1), t.cancellationPct.toFixed(1), t.revenue, Math.round(t.avgTicket)])])}>Export technicians</Button>
              <Button variant="outline" onClick={() => downloadCsv("technician-productivity.csv", [["Technician", "Month", "Assigned", "Completed", "Cancelled", "Pending", "Revenue"], ...data.technicianMonths.map(r => [r.technician, r.month, r.assigned, r.completed, r.cancelled, r.pending, r.revenue])])}>Export productivity</Button>
              <Button variant="outline" onClick={() => downloadCsv("service-revenue.csv", [["Category", "Line revenue", "Jobs", "Lines"], ...data.services.map(s => [s.category, s.revenue, s.jobs, s.lines])])}>Export services</Button>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Month-wise revenue</CardTitle></CardHeader>
                <CardContent className="h-72">
                  {data.revenueByMonth.length === 0 ? <p className="text-sm text-muted-foreground">No completed revenue in this period.</p> : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.revenueByMonth}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="month" />
                        <YAxis tickFormatter={v => `₹${Number(v).toLocaleString("en-IN")}`} />
                        <Tooltip content={<RevenueTooltip />} />
                        <Legend />
                        <Bar dataKey="revenue" fill={COLORS.revenue} name="Revenue" />
                        <Bar dataKey="previousRevenue" fill={COLORS.neutral} name="Previous month" />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="text-base">Revenue trend</CardTitle>
                  <Select value={trend} onValueChange={v => setTrend(v as "month" | "week")}>
                    <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="month">Monthly</SelectItem>
                      <SelectItem value="week">Weekly</SelectItem>
                    </SelectContent>
                  </Select>
                </CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.revenueTrend}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="period" />
                      <YAxis tickFormatter={v => `₹${Number(v).toLocaleString("en-IN")}`} />
                      <Tooltip formatter={(value: number) => inr(value)} />
                      <Line type="monotone" dataKey="revenue" stroke={COLORS.revenue} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><CardTitle className="text-base">Month-over-month revenue growth</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                <div><p className="text-muted-foreground">Current month {data.mom.currentMonth || ""}</p><p className="text-lg font-semibold">{inr(data.mom.currentRevenue)}</p></div>
                <div><p className="text-muted-foreground">Previous month {data.mom.previousMonth || ""}</p><p className="text-lg font-semibold">{inr(data.mom.previousRevenue)}</p></div>
                <div><p className="text-muted-foreground">Difference</p><p className="text-lg font-semibold">{inr(data.mom.difference)}</p></div>
                <div><p className="text-muted-foreground">Growth</p><p className={`text-lg font-semibold ${data.mom.growthPct == null ? "" : data.mom.growthPct >= 0 ? "text-green-700" : "text-red-700"}`}>{pct(data.mom.growthPct)}</p></div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Technician revenue</CardTitle></CardHeader>
                <CardContent className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.technicians.slice(0, 12)} layout="vertical" margin={{ left: 24 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis type="number" tickFormatter={v => `₹${Number(v).toLocaleString("en-IN")}`} />
                      <YAxis type="category" dataKey="name" width={110} />
                      <Tooltip formatter={(value: number) => inr(value)} />
                      <Bar dataKey="revenue" fill={COLORS.revenue} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Technician cancellation rate</CardTitle></CardHeader>
                <CardContent className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.technicians.slice(0, 12)}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" interval={0} angle={-25} textAnchor="end" height={70} />
                      <YAxis tickFormatter={v => `${v}%`} />
                      <Tooltip formatter={(value: number) => `${Number(value).toFixed(1)}%`} />
                      <Bar dataKey="cancellationPct" fill={COLORS.cancelled} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Technician ticket distribution</CardTitle>
                <Select value={ticketMode} onValueChange={v => setTicketMode(v as "total" | "month")}>
                  <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="total">By technician</SelectItem>
                    <SelectItem value="month">By month</SelectItem>
                  </SelectContent>
                </Select>
              </CardHeader>
              <CardContent className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ticketMode === "month"
                    ? Object.values(data.technicianMonths.reduce((map, row) => {
                        const current = map[row.month] || { name: row.month, assigned: 0, completed: 0, pending: 0, cancelled: 0 };
                        current.assigned += row.assigned;
                        current.completed += row.completed;
                        current.pending += row.pending;
                        current.cancelled += row.cancelled;
                        map[row.month] = current;
                        return map;
                      }, {} as Record<string, { name: string; assigned: number; completed: number; pending: number; cancelled: number }>))
                    : data.technicians.slice(0, 12)}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" interval={0} angle={-25} textAnchor="end" height={70} />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="assigned" fill={COLORS.progress} />
                    <Bar dataKey="completed" fill={COLORS.completed} />
                    <Bar dataKey="pending" fill={COLORS.pending} />
                    <Bar dataKey="cancelled" fill={COLORS.cancelled} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-base">Technician performance</CardTitle>
                <Input className="sm:w-64" placeholder="Search technician" value={techSearch} onChange={e => setTechSearch(e.target.value)} />
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      {([["rank", "Rank"], ["name", "Technician"], ["assigned", "Assigned"], ["completed", "Completed"], ["pending", "Pending"], ["cancelled", "Cancelled"], ["completionPct", "Completion %"], ["cancellationPct", "Cancellation %"], ["revenue", "Revenue"], ["avgTicket", "Avg ticket"]] as [keyof TechRow, string][]).map(([key, label]) => (
                        <th key={key} className="py-2 pr-3 font-medium cursor-pointer" onClick={() => toggleSort(key)}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {technicians.map(t => (
                      <tr key={t.id} className="border-b cursor-pointer hover:bg-muted/40" onClick={() => setDrill(t)}>
                        <td className="py-2 pr-3">{t.rank}</td>
                        <td className="py-2 pr-3 font-medium">{t.name}</td>
                        <td className="py-2 pr-3">{t.assigned}</td>
                        <td className="py-2 pr-3">{t.completed}</td>
                        <td className="py-2 pr-3">{t.pending}</td>
                        <td className="py-2 pr-3">{t.cancelled}</td>
                        <td className="py-2 pr-3">{t.completionPct.toFixed(1)}%</td>
                        <td className="py-2 pr-3">{t.cancellationPct.toFixed(1)}%</td>
                        <td className="py-2 pr-3">{inr(t.revenue)}</td>
                        <td className="py-2 pr-3">{inr(t.avgTicket)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {technicians.length === 0 && <p className="py-6 text-sm text-muted-foreground">No technician activity in this period.</p>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Monthly technician productivity</CardTitle>
                <Select value={matrixView} onValueChange={v => setMatrixView(v as "month" | "technician")}>
                  <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="month">Monthly view</SelectItem>
                    <SelectItem value="technician">Technician-wise view</SelectItem>
                  </SelectContent>
                </Select>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.technicianMonths}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey={matrixView === "month" ? "month" : "technician"} />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="assigned" fill={COLORS.progress} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b text-left"><th className="py-2 pr-3">Technician</th><th className="py-2 pr-3">Month</th><th className="py-2 pr-3">Assigned</th><th className="py-2 pr-3">Completed</th><th className="py-2 pr-3">Cancelled</th><th className="py-2 pr-3">Pending</th><th className="py-2 pr-3">Revenue</th><th className="py-2 pr-3">Avg / job</th></tr></thead>
                    <tbody>
                      {[...data.technicianMonths].sort((a, b) => matrixView === "month" ? a.month.localeCompare(b.month) || a.technician.localeCompare(b.technician) : a.technician.localeCompare(b.technician) || a.month.localeCompare(b.month)).map(r => (
                        <tr key={`${r.technicianId}-${r.month}`} className="border-b">
                          <td className="py-2 pr-3">{r.technician}</td>
                          <td className="py-2 pr-3">{r.month}</td>
                          <td className="py-2 pr-3">{r.assigned}</td>
                          <td className="py-2 pr-3">{r.completed}</td>
                          <td className="py-2 pr-3">{r.cancelled}</td>
                          <td className="py-2 pr-3">{r.pending}</td>
                          <td className="py-2 pr-3">{inr(r.revenue)}</td>
                          <td className="py-2 pr-3">{inr(r.completed ? r.revenue / r.completed : 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Service category revenue</CardTitle></CardHeader>
                <CardContent className="h-72">
                  {data.services.length === 0 ? <p className="text-sm text-muted-foreground">No service revenue in this period.</p> : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.services} dataKey="revenue" nameKey="category" innerRadius={55} outerRadius={90}>
                          {data.services.map((_, i) => <Cell key={i} fill={[COLORS.revenue, COLORS.completed, COLORS.progress, COLORS.pending, COLORS.cancelled, COLORS.neutral][i % 6]} />)}
                        </Pie>
                        <Tooltip formatter={(value: number) => inr(value)} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Booking status</CardTitle></CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.statusMix}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="status" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="count" fill={COLORS.progress} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><CardTitle className="text-base">Operational efficiency</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div><p className="text-muted-foreground">Average hours to assign</p><p className="text-xl font-semibold">{data.efficiency?.avgAssignHours == null ? "N/A" : data.efficiency.avgAssignHours.toFixed(1)}</p></div>
                <div><p className="text-muted-foreground">Average hours from assignment to completion</p><p className="text-xl font-semibold">{data.efficiency?.avgCompleteHours == null ? "N/A" : data.efficiency.avgCompleteHours.toFixed(1)}</p></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Customer growth</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                <div><p className="text-muted-foreground">Customers</p><p className="text-xl font-semibold">{num(data.customers.customers)}</p></div>
                <div><p className="text-muted-foreground">New</p><p className="text-xl font-semibold">{num(data.customers.newCustomers)}</p></div>
                <div><p className="text-muted-foreground">Returning</p><p className="text-xl font-semibold">{num(data.customers.returningCustomers)}</p></div>
                <div><p className="text-muted-foreground">Repeat rate</p><p className="text-xl font-semibold">{data.customers.repeatRate.toFixed(1)}%</p></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">How these numbers are counted</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                {data.limitations.map(item => <p key={item}>{item}</p>)}
              </CardContent>
            </Card>
          </>}
        </div>
      </main>

      <Dialog open={!!drill} onOpenChange={open => !open && setDrill(null)}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{drill?.name} tickets</DialogTitle></DialogHeader>
          {ticketsLoading && <Skeleton className="h-24" />}
          {ticketRows.map(t => (
            <div key={t.id} className="border-b py-2 text-sm">
              <div className="flex justify-between gap-3"><span className="font-mono">{t.id.slice(0, 8)}</span><span>{t.status}</span></div>
              <div className="text-muted-foreground">{t.date} · {inr(t.amount)} · {t.services.join(", ") || "No services"}</div>
            </div>
          ))}
          {!ticketsLoading && drill && ticketRows.length === 0 && <p className="text-sm text-muted-foreground">No tickets in this period.</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
