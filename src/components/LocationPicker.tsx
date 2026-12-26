import { useEffect, useRef, useState } from "react";
import { ChevronDown, LocateFixed, MapPin, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import LocationFindingLoader from "@/components/LocationFindingLoader";
import { useLocationPlace } from "@/contexts/LocationContext";
import { getCurrentPlace, searchPlaces, type Place } from "@/hooks/useCustomerLocation";

const POPULAR_AREAS = [
  "DLF Phase 1, Gurgaon",
  "DLF Phase 2, Gurgaon",
  "DLF Phase 3, Gurgaon",
  "DLF Phase 4, Gurgaon",
  "DLF Phase 5, Gurgaon",
  "Golf Course Road, Gurgaon",
  "Sohna Road, Gurgaon",
  "Sector 56, Gurgaon",
  "Sector 57, Gurgaon",
  "Palam Vihar, Gurgaon",
  "South City, Gurgaon",
  "Cyber City, Gurgaon",
];

export default function LocationPicker() {
  const { place, resolving, setPlace } = useLocationPlace();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSuggestions([]);
      setError("");
      setSearching(false);
      return;
    }
    const id = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchPlaces(q, controller.signal)
        .then((rows) => { if (!controller.signal.aborted) setSuggestions(rows); })
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const applyPlace = (next: Place) => {
    setPlace(next);
    setOpen(false);
  };

  const useCurrentLocation = async () => {
    setLocating(true);
    setError("");
    try {
      applyPlace(await getCurrentPlace());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't get your location.");
    } finally {
      setLocating(false);
    }
  };

  const chooseSuggestion = async (next: Place) => {
    applyPlace(next);
  };

  const choosePopularArea = async (area: string) => {
    setSearching(true);
    setError("");
    try {
      const rows = await searchPlaces(area);
      applyPlace(rows[0] || { label: area, street: area, pincode: "" });
    } catch {
      applyPlace({ label: area, street: area, pincode: "" });
    } finally {
      setSearching(false);
    }
  };

  const label = resolving ? "Finding location..." : place?.label || "Select location";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="nav-elastic flex min-w-0 w-full max-w-full items-center gap-1 rounded-md px-1 py-1 text-left"
        aria-label={place ? `Location: ${place.label}. Change location` : "Select location"}
      >
        <MapPin className="h-4 w-4 shrink-0 text-primary" />
        <span className="truncate text-xs font-medium text-foreground sm:text-sm">{label}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md gap-0 overflow-hidden rounded-2xl p-0 pt-8 sm:rounded-2xl">
          <DialogTitle className="sr-only">Select location</DialogTitle>
          <DialogDescription className="sr-only">
            Search for your area or use your current location.
          </DialogDescription>

          <div className="p-4 pb-3">
            <label className="flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search for your location/society/apartment"
                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>

            {locating ? (
              <LocationFindingLoader className="mt-3" />
            ) : (
              <button
                type="button"
                onClick={useCurrentLocation}
                className="no-btn-elastic mt-3 flex w-full items-center gap-2 rounded-md px-1 py-2 text-sm font-medium text-primary hover:bg-primary/5"
              >
                <LocateFixed className="h-4 w-4" />
                Use current location
              </button>
            )}
            {error && <p role="status" className="px-1 text-xs text-destructive">{error}</p>}
          </div>

          <div className="max-h-64 overflow-y-auto border-t bg-muted/30">
            {query.trim().length >= 2 ? (
              searching ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">Searching...</p>
              ) : suggestions.length ? (
                suggestions.map((item) => (
                  <button
                    key={`${item.label}-${item.latitude}-${item.longitude}`}
                    type="button"
                    onClick={() => chooseSuggestion(item)}
                    className="no-btn-elastic flex w-full items-start gap-2 border-b border-border/60 px-4 py-3 text-left last:border-b-0 hover:bg-background"
                  >
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="text-sm">{item.label}</span>
                  </button>
                ))
              ) : (
                <p className="px-4 py-3 text-sm text-muted-foreground">No matching area. Try a nearby sector or society.</p>
              )
            ) : (
              <>
                <p className="px-4 pt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Popular areas</p>
                {POPULAR_AREAS.map((area) => (
                  <button
                    key={area}
                    type="button"
                    onClick={() => choosePopularArea(area)}
                    disabled={searching}
                    className="no-btn-elastic flex w-full items-start gap-2 px-4 py-2.5 text-left hover:bg-background disabled:opacity-70"
                  >
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="text-sm">{area}</span>
                  </button>
                ))}
              </>
            )}
          </div>

          <p className="border-t px-4 py-2 text-center text-[11px] text-muted-foreground">
            Location search © OpenStreetMap contributors
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
