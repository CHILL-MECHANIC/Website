import { Sparkles } from 'lucide-react';

export default function PromoStrip() {
  return (
    <section
      className="promo-strip bg-[#E53935] text-primary-foreground py-2.5 overflow-hidden"
      aria-label="Offer: use code FIRST100 on our mobile app and get 100 rupees off on your first service"
    >
      <div className="flex whitespace-nowrap">
        {[0, 1].map((copy) => (
          <div
            key={copy}
            className="flex shrink-0 animate-[scroll_30s_linear_infinite]"
            aria-hidden={copy === 1}
          >
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="flex items-center gap-3 px-8 text-sm font-semibold tracking-wide">
                <Sparkles className="h-4 w-4" />
                Use code{' '}
                <span className="rounded bg-white px-2 py-0.5 font-bold text-[#E53935]">FIRST100</span> on our mobile app and get ₹100 off on your first service.
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
