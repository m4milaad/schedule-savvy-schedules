import { useState } from "react";
import { Link } from "react-router-dom";

type ConsentChoice = "accepted" | "declined";

export const CONSENT_STORAGE_KEY = "acadex-cookie-consent-v1";

const button = "h-10 flex-1 rounded-full px-5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0a0b] sm:flex-none";

/** Asks once about optional analytics and remembers the answer in this browser. */
export function CookieConsentBanner({ onChoice }: { onChoice?: (choice: ConsentChoice) => void } = {}) {
  const [visible, setVisible] = useState(() => {
    try { return !["accepted", "declined"].includes(localStorage.getItem(CONSENT_STORAGE_KEY) ?? ""); }
    catch { return true; }
  });
  const [leaving, setLeaving] = useState(false);

  const choose = (choice: ConsentChoice) => {
    setLeaving(true);
    try { localStorage.setItem(CONSENT_STORAGE_KEY, choice); } catch { /* It asks again next time. */ }
    onChoice?.(choice);
    setTimeout(() => setVisible(false), 300);
  };

  if (!visible) return null;

  // Ink on purpose, in both themes: it is the same black as the login page and the logo tile.
  return (
    <section
      data-cookies={leaving ? "leaving" : "asking"}
      aria-label="Cookies"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] z-[70] rounded-[20px] border border-white/15 bg-[#0a0a0b] p-4 text-white sm:left-6 sm:right-auto sm:bottom-6 sm:max-w-[400px] sm:p-5"
    >
      <div className="flex gap-3">
        {/* One seat of the Acadex mark. */}
        <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-[3px] bg-[#22c55e]" />
        <p className="text-[13px] leading-relaxed text-white/70">
          <span className="font-medium text-white">Cookies.</span> We need a few to keep you logged in. May we also count
          visits, without names, to improve Acadex?{" "}
          <Link to="/privacy-policy" className="text-white underline underline-offset-4">Privacy policy</Link>
        </p>
      </div>
      <div className="mt-4 flex gap-2 sm:pl-[22px]">
        <button type="button" onClick={() => choose("declined")} className={`${button} border border-white/30 text-white hover:bg-white/10`}>
          Essential only
        </button>
        <button type="button" onClick={() => choose("accepted")} className={`${button} bg-white text-black hover:bg-white/85`}>
          Accept all
        </button>
      </div>
    </section>
  );
}
