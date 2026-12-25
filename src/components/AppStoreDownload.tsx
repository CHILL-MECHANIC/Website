import { SiApple } from "react-icons/si";

const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.connoissuerbeta.ChillMechanic";
// Add the App Store listing here when the iOS app is published.
const APP_STORE_URL = "";

export type AppStoreKind = "android" | "ios";

export function getAppStoreKind(): AppStoreKind {
  if (typeof navigator === "undefined") return "android";
  const ua = navigator.userAgent || "";
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return iOS ? "ios" : "android";
}

export function getAppStoreUrl(kind: AppStoreKind = getAppStoreKind()): string {
  if (kind === "ios" && APP_STORE_URL) return APP_STORE_URL;
  return PLAY_STORE_URL;
}

export function GooglePlayIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="30 336.7 120.9 129.2" aria-hidden="true">
      <path fill="#FBBC04" d="M119.2 421.2c15.3-8.4 27-14.8 28-15.3 3.2-1.7 6.5-6.2 0-9.7-2.1-1.1-13.4-7.3-28-15.3l-20.1 20.2L119.2 421.2z" />
      <path fill="#EA4335" d="M99.1 401.1l-64.2 64.7c1.5.2 3.2-.2 5.2-1.3 4.2-2.3 48.8-26.7 79.1-43.3L99.1 401.1z" />
      <path fill="#34A853" d="M99.1 401.1l20.1-20.2c0 0-74.6-40.7-79.1-43.1-1.7-1-3.6-1.3-5.3-1L99.1 401.1z" />
      <path fill="#4285F4" d="M99.1 401.1l-64.3-64.3c-2.6.6-4.8 2.9-4.8 7.6 0 7.5 0 107.5 0 113.8 0 4.3 1.7 7.4 4.9 7.7L99.1 401.1z" />
    </svg>
  );
}

function storeLabel(kind: AppStoreKind) {
  return kind === "ios" && APP_STORE_URL ? "App Store" : "Google Play";
}

export function StoreBadgeLink({ className, compact = false }: { className?: string; compact?: boolean }) {
  const kind = getAppStoreKind();
  const isIOS = kind === "ios" && Boolean(APP_STORE_URL);
  return (
    <a
      href={getAppStoreUrl(kind)}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={className}
      aria-label={`Download the Chill Mechanic app from ${storeLabel(kind)}`}
    >
      <span
        className={
          compact
            ? "inline-flex items-center gap-1.5 rounded-md bg-black px-2 py-1 text-white transition hover:bg-black/90"
            : "inline-flex items-center gap-3 rounded-xl bg-black px-4 py-2.5 text-white shadow-lg transition hover:bg-black/90"
        }
      >
        {isIOS ? (
          <SiApple className={compact ? "h-5 w-5" : "h-7 w-7"} />
        ) : (
          <GooglePlayIcon className={compact ? "h-5 w-5" : "h-7 w-7"} />
        )}
        <span className="flex flex-col leading-none">
          <span className={compact ? "text-[8px] uppercase tracking-wide text-white/80" : "text-[10px] uppercase tracking-wide text-white/80"}>
            {isIOS ? "Download on the" : "Get it on"}
          </span>
          <span className={compact ? "text-xs font-semibold" : "text-lg font-semibold"}>{isIOS ? "App Store" : "Google Play"}</span>
        </span>
      </span>
    </a>
  );
}

export function AppDownloadLink({
  className,
  onClick,
}: {
  className?: string;
  onClick?: () => void;
}) {
  const kind = getAppStoreKind();
  return (
    <a
      href={getAppStoreUrl(kind)}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={onClick}
      className={className}
      aria-label={`Download the app from ${storeLabel(kind)}`}
    >
      Get The App
    </a>
  );
}
