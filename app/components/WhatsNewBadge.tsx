"use client";

import { useLanguage } from "../contexts/LanguageContext";
import { useSyncExternalStore } from "react";
import { useBalloonAuth } from "../contexts/AuthContext";
import { DATA_SCOPE_CHANGED_EVENT } from "../lib/auth/dataScopeRuntime";
import { unreadIds, readEvent } from "../lib/whatsNewRead";

const events = [readEvent, DATA_SCOPE_CHANGED_EVENT, "storage", "pageshow"];

function subscribe(update: () => void) {
  for (const event of events) window.addEventListener(event, update);
  return () => {
    for (const event of events) window.removeEventListener(event, update);
  };
}

export default function WhatsNewBadge({ navigation = false }: { navigation?: boolean }) {
  const { common, formats } = useLanguage();
  const { flightProtected } = useBalloonAuth();
  const count = useSyncExternalStore(subscribe, () => unreadIds().length, () => 0);
  if (!count || flightProtected) return null;
  return <span className={`inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#c62828] px-1 text-[11px] font-bold leading-none text-white ${navigation ? "absolute -right-3 -top-2" : ""}`}>
    <span aria-hidden="true">{count}</span>
    <span className="sr-only">{common(formats.one(count) ? "unreadOne" : "unreadOther", { count })}</span>
  </span>;
}
