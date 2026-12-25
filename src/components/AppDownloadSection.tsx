import { useLocation } from "react-router-dom";
import { StoreBadgeLink } from "@/components/AppStoreDownload";

export default function AppDownloadSection() {
  const { pathname } = useLocation();

  if (pathname.startsWith("/admin")) return null;

  return (
    <div className="relative flex flex-wrap items-center justify-center gap-2 bg-[#F6E2C0] px-3 py-2 text-xs text-slate-900 sm:gap-3 sm:px-4 sm:text-sm">
      <p className="text-center font-medium">Download Chill Mechanic App</p>
      <StoreBadgeLink compact className="shrink-0" />
    </div>
  );
}
