import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getCurrentPlace, type Place } from "@/hooks/useCustomerLocation";

const STORAGE_KEY = "chill_mechanic_location";
const ASKED_KEY = "chill_mechanic_location_asked";

interface LocationContextType {
  place: Place | null;
  resolving: boolean;
  setPlace: (place: Place) => void;
}

const LocationContext = createContext<LocationContextType | undefined>(undefined);

function readSavedPlace(): Place | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Place;
    return parsed?.label ? parsed : null;
  } catch {
    return null;
  }
}

function hasAskedForLocation() {
  try { return localStorage.getItem(ASKED_KEY) === "1"; } catch { return false; }
}

function markAskedForLocation() {
  try { localStorage.setItem(ASKED_KEY, "1"); } catch { /* private mode */ }
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const [place, setPlaceState] = useState<Place | null>(() => readSavedPlace());
  const [resolving, setResolving] = useState(() => !readSavedPlace());

  const setPlace = (next: Place) => {
    setPlaceState(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };

  // On first visit with no saved place: use GPS if already allowed, otherwise
  // ask once. Later visits only refresh quietly when access is already granted.
  useEffect(() => {
    if (place) {
      setResolving(false);
      return;
    }

    let cancelled = false;

    const fillFromGps = () => {
      setResolving(true);
      getCurrentPlace()
        .then((next) => { if (!cancelled) setPlace(next); })
        .catch(() => { /* denied, dismissed, or lookup failed: keep Select location */ })
        .finally(() => {
          markAskedForLocation();
          if (!cancelled) setResolving(false);
        });
    };

    const decide = (state: PermissionState | "unknown") => {
      if (cancelled) return;
      if (state === "granted") {
        fillFromGps();
        return;
      }
      if (state === "denied" || hasAskedForLocation()) {
        setResolving(false);
        return;
      }
      fillFromGps();
    };

    if (!navigator.geolocation) {
      setResolving(false);
      return;
    }

    if (!navigator.permissions?.query) {
      decide("unknown");
      return () => { cancelled = true; };
    }

    navigator.permissions.query({ name: "geolocation" })
      .then((status) => decide(status.state))
      .catch(() => decide("unknown"));

    return () => { cancelled = true; };
  }, [place]);

  return (
    <LocationContext.Provider value={{ place, resolving, setPlace }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocationPlace() {
  const context = useContext(LocationContext);
  if (context === undefined) {
    throw new Error("useLocationPlace must be used within a LocationProvider");
  }
  return context;
}
