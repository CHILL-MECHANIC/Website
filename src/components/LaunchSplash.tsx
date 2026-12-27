import { useEffect, useMemo, useState } from "react";
import { useLocationPlace } from "@/contexts/LocationContext";
import type { Place } from "@/hooks/useCustomerLocation";

type Stage = "logo" | "blank" | "location" | "exit" | "done";

const LOGO_MS = 1400;
const BLANK_MS = 750;
const LOCATION_MIN_MS = 1800;
const LOCATION_MAX_MS = 5200;
const EXIT_MS = 420;

function shouldShowSplash() {
  if (typeof window === "undefined") return false;
  return window.location.pathname === "/";
}

function shortPlaceName(place: Place) {
  const parts = place.label.split(" - ").map((part) => part.trim()).filter(Boolean);
  const meaningful = parts.find((part) => !/^\d+[A-Za-z]?$/.test(part) && !/^\d{6}$/.test(part) && part.toLowerCase() !== "india");
  return meaningful || parts[0] || place.street || place.pincode || "Your location";
}

export default function LaunchSplash() {
  const { place, resolving } = useLocationPlace();
  const [visible] = useState(shouldShowSplash);
  const [stage, setStage] = useState<Stage>(visible ? "logo" : "done");

  // Prerendered HTML can ship with body overflow hidden from the homepage splash.
  // Admin and other non-home routes never show the splash, so clear that lock on load.
  useEffect(() => {
    if (!visible) document.body.style.overflow = "";
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const logoMs = reduceMotion ? 400 : LOGO_MS;
    const blankMs = reduceMotion ? 200 : BLANK_MS;

    const toBlank = window.setTimeout(() => setStage("blank"), logoMs);
    const toLocation = window.setTimeout(() => setStage("location"), logoMs + blankMs);

    return () => {
      window.clearTimeout(toBlank);
      window.clearTimeout(toLocation);
      document.body.style.overflow = previousOverflow;
    };
  }, [visible]);

  useEffect(() => {
    if (stage !== "location") return;

    const started = Date.now();
    const tick = window.setInterval(() => {
      const elapsed = Date.now() - started;
      const ready = !resolving || elapsed >= LOCATION_MAX_MS;
      if (ready && elapsed >= LOCATION_MIN_MS) {
        window.clearInterval(tick);
        setStage("exit");
      }
    }, 120);

    return () => window.clearInterval(tick);
  }, [stage, resolving]);

  useEffect(() => {
    if (stage !== "exit") return;
    const done = window.setTimeout(() => {
      setStage("done");
      document.body.style.overflow = "";
    }, EXIT_MS);
    return () => window.clearTimeout(done);
  }, [stage]);

  const headline = useMemo(() => {
    if (place) return shortPlaceName(place);
    if (resolving) return "Finding location";
    return "Select location";
  }, [place, resolving]);

  const detail = useMemo(() => {
    if (place) return place.label;
    if (resolving) return "Please wait while we detect your area";
    return "You can choose your area on the home page";
  }, [place, resolving]);

  if (!visible || stage === "done") return null;

  const showMark = stage === "logo" || stage === "blank";

  return (
    <div
      className={`fixed inset-0 z-[200] flex items-center justify-center bg-black transition-opacity duration-500 ${
        stage === "exit" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      role="status"
      aria-live="polite"
      aria-label={stage === "location" ? detail : "Loading Chill Mechanic"}
    >
      {showMark && (
        <div className="flex h-24 w-24 items-center justify-center rounded-[1.35rem] bg-white shadow-[0_0_40px_rgba(255,255,255,0.08)] sm:h-28 sm:w-28">
          <span
            className={`text-4xl font-black tracking-tight transition-opacity duration-300 sm:text-5xl ${
              stage === "logo" ? "opacity-100" : "opacity-0"
            }`}
          >
            <span className="text-[#1277BD]">C</span>
            <span className="text-[#FBB044]">M</span>
          </span>
        </div>
      )}

      {stage === "location" || stage === "exit" ? (
        <div className="flex w-full max-w-md flex-col items-center px-6 text-center">
          <div className="relative mb-8 flex h-28 w-28 items-center justify-center">
            <span className="absolute inset-3 rounded-full border border-white/10" />
            <span className="absolute inset-0 rounded-full border border-[#1277BD]/30 animate-[splash-pulse_1.8s_ease-out_infinite]" />
            <span className="absolute h-16 w-16 rounded-full bg-[#1277BD]/15" />
            <svg
              viewBox="0 0 24 24"
              className="relative h-12 w-12 animate-[splash-pin_1.4s_ease-in-out_infinite] drop-shadow-[0_8px_16px_rgba(18,119,189,0.45)]"
              aria-hidden="true"
            >
              <path
                fill="#ffffff"
                d="M12 2.5c-3.6 0-6.5 2.8-6.5 6.3 0 4.7 6.5 12.7 6.5 12.7s6.5-8 6.5-12.7c0-3.5-2.9-6.3-6.5-6.3zm0 8.6a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6z"
              />
            </svg>
          </div>

          <p className="text-sm font-medium text-[#FBB044]">
            {place ? "Delivering service at" : resolving ? "Detecting your location" : "Location needed"}
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-wide text-white sm:text-4xl">{headline}</p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/55">{detail}</p>
        </div>
      ) : null}
    </div>
  );
}
