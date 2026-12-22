import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

export default function LocationFindingLoader({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border border-primary/15 bg-primary/5 px-3 py-2.5",
        className,
      )}
    >
      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
        <span className="absolute inset-0 rounded-full border border-primary/20" />
        <span className="location-finding-ring absolute inset-0 rounded-full border-2 border-primary/45 animate-[splash-pulse_1.6s_ease-out_infinite]" />
        <span className="location-finding-ring absolute inset-1 rounded-full border border-secondary/70 animate-[splash-pulse_1.6s_ease-out_infinite] [animation-delay:0.35s]" />
        <span className="absolute h-7 w-7 rounded-full bg-primary/10" />
        <MapPin className="location-finding-pin relative h-5 w-5 text-primary animate-[splash-pin_1.4s_ease-in-out_infinite]" />
      </div>
      <div className="min-w-0 text-left">
        <p className="text-sm font-semibold text-foreground">Detecting your location</p>
        <p className="text-xs text-muted-foreground">Finding the nearest service area</p>
      </div>
    </div>
  );
}
