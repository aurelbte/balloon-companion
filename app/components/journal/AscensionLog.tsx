"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ChevronRight,
  MoreHorizontal,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  formatOfficialDuration,
  getAscensionAutomaticName,
  type Ascension,
  type AscensionBalloonType,
  type AscensionFlightType,
  type AscensionFunction,
  sortAscensionsNewestFirst,
} from "../../lib/ascensionMockData";
import {
  calculatePilotOfficialTotals,
  removeOfficialAscension,
} from "../../lib/flightCompletion";
import { saveFlightCompletionState } from "../../lib/flightCompletionStorage";
import { officialAscensionRegulatoryRoleLabel } from "../../lib/officialAscensionPresentation";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import { useJournalCardSwipe } from "../../hooks/useJournalCardSwipe";
import DeleteFlightDialog from "./DeleteFlightDialog";
import styles from "../../journal/Journal.module.css";

type DateFilter = "all" | "today" | "30-days" | "this-year" | "year" | "date";
type ValueFilter<T extends string> = "all" | T;

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function localIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function matchesDate(
  dateIso: string,
  filter: DateFilter,
  year: string,
  exactDate: string,
): boolean {
  const now = new Date();
  if (filter === "all") return true;
  if (filter === "today") return dateIso === localIsoDate(now);
  if (filter === "this-year") return dateIso.startsWith(`${now.getFullYear()}-`);
  if (filter === "year") return Boolean(year) && dateIso.startsWith(`${year}-`);
  if (filter === "date") return Boolean(exactDate) && dateIso === exactDate;
  const threshold = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
  return new Date(`${dateIso}T12:00:00`) >= threshold && new Date(`${dateIso}T12:00:00`) <= now;
}

type AscensionCardProps = {
  ascension: Ascension;
  title: string;
  menuOpen: boolean;
  swipeOpen: boolean;
  onSetSwipeOpen: (open: boolean) => void;
  onOpenMenu: (trigger: HTMLElement) => void;
  onCloseMenu: () => void;
  onDelete: () => void;
};

function AscensionCard({
  ascension,
  title,
  menuOpen,
  swipeOpen,
  onSetSwipeOpen,
  onOpenMenu,
  onCloseMenu,
  onDelete,
}: AscensionCardProps) {
  const { phase: t, label } = useLanguage();
  const router = useRouter();
  const {
    contentRef,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onTransitionEnd,
    onContentClick,
  } = useJournalCardSwipe({ open: swipeOpen, onSetOpen: onSetSwipeOpen });

  return (
    <article className={`${styles.flightCardShell} ${styles.ascensionCardShell}`} data-journal-ascension-shell>
      <div className={`${styles.flightSwipeActions} ${styles.ascensionSwipeActions}`} aria-hidden={!swipeOpen}><button type="button" tabIndex={swipeOpen ? 0 : -1} onClick={onDelete} aria-label={t("deleteEntryDate", { date: ascension.date })}><Trash2 size={18} />{t("delete")}</button></div>
      <div
        ref={contentRef}
        role="link"
        tabIndex={0}
        className={`${styles.ascensionCard} ${menuOpen ? styles.flightCardSelected : ""}`}
        aria-label={t("openEntry", { title })}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onTransitionEnd={(event) => {
          onTransitionEnd(event.propertyName, event.currentTarget);
        }}
        onClick={() => onContentClick(() => router.push(`/journal/ascension/${ascension.id}`))}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); router.push(`/journal/ascension/${ascension.id}`); } }}
      >
        <div className={styles.ascensionMain}>
          <div className={styles.flightCardHeader}><p className={styles.flightDate}>{ascension.date}</p><button type="button" className={styles.flightMoreButton} aria-label={t("actionsEntryDate", { date: ascension.date })} aria-haspopup="menu" aria-expanded={menuOpen} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onOpenMenu(event.currentTarget); }}><MoreHorizontal size={19} /></button></div>
          <h3 className={styles.ascensionRoute}>{title}</h3>
          <p className={styles.ascensionMeta}>
            <span>{label(ascension.function)}</span>
            <span>{ascension.registration}</span>
            <span>{formatOfficialDuration(ascension.officialDurationMinutes)}</span>
          </p>
        </div>
        <ChevronRight size={19} aria-hidden="true" />
      </div>
      {menuOpen && (
        <div className={styles.flightActionMenu} role="menu" aria-label={t("flightActions", { name: title })}>
          <button type="button" role="menuitem" onClick={onDelete}><Trash2 size={16} aria-hidden="true" /> {t("delete")}</button>
        </div>
      )}
      {menuOpen && <button type="button" className={styles.menuDismiss} aria-label={t("closeMenu")} onClick={onCloseMenu} />}
    </article>
  );
}

export default function AscensionLog() {
  const { phase: t, label } = useLanguage();
  const completionState = useFlightCompletionState();
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [year, setYear] = useState("");
  const [exactDate, setExactDate] = useState("");
  const [registration, setRegistration] = useState("all");
  const [functionFilter, setFunctionFilter] = useState<ValueFilter<AscensionFunction>>("all");
  const [flightType, setFlightType] = useState<ValueFilter<AscensionFlightType>>("all");
  const [balloonType, setBalloonType] = useState<ValueFilter<AscensionBalloonType>>("all");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Ascension | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [addedToast, setAddedToast] = useState(false);

  useEffect(() => {
    if (!openSwipeId) return;
    const closeSwipeFromOutside = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.("[data-journal-ascension-shell]")) {
        setOpenSwipeId(null);
      }
    };
    document.addEventListener("pointerdown", closeSwipeFromOutside);
    return () => document.removeEventListener("pointerdown", closeSwipeFromOutside);
  }, [openSwipeId]);

  useEffect(() => {
    if (window.sessionStorage.getItem("balloon-companion-ascension-added") !== "1") return;
    window.sessionStorage.removeItem("balloon-companion-ascension-added");
    const showTimer = window.setTimeout(() => setAddedToast(true), 0);
    const hideTimer = window.setTimeout(() => setAddedToast(false), 2200);
    return () => { window.clearTimeout(showTimer); window.clearTimeout(hideTimer); };
  }, []);
  useEffect(() => {
    if (!menuId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuId(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [menuId]);

  const completionAscensions = useMemo<Ascension[]>(
    () => completionState.officialAscensions.map((item) => ({
      id: item.id,
      date: item.date,
      dateIso: item.dateIso,
      time: item.sourceFlightId
        ? completionState.journalFlights.find(({ id }) => id === item.sourceFlightId)?.takeoffTime
        : undefined,
      departure: item.departure,
      arrival: item.arrival,
      registration: item.registration,
      balloonModel: item.balloonModel,
      balloonType: item.category === "Libre à gaz" ? "Gaz" : "Air chaud",
      function: officialAscensionRegulatoryRoleLabel(item),
      flightType: item.nightFlight ? "Nuit" : "Jour",
      maximumAltitudeM: item.maximumAltitudeM,
      officialDurationMinutes: item.officialDurationMinutes,
      observations: item.observations,
    })),
    [completionState.journalFlights, completionState.officialAscensions],
  );
  const allAscensions = completionAscensions;
  const available = useMemo(
    () => sortAscensionsNewestFirst(allAscensions),
    [allAscensions],
  );
  const registrations = [...new Set(available.map((item) => item.registration))].sort();
  const years = [...new Set(available.map((item) => item.dateIso.slice(0, 4)))].sort().reverse();
  const filtersActive = dateFilter !== "all" || registration !== "all" || functionFilter !== "all" || flightType !== "all" || balloonType !== "all";
  const normalizedQuery = normalize(query);
  const filtered = available.filter((item) => {
    const title = getAscensionAutomaticName(item);
    const searchable = normalize([title, item.date, item.departure, item.arrival, item.registration, item.balloonModel, item.observations].join(" "));
    return (!normalizedQuery || searchable.includes(normalizedQuery)) &&
      matchesDate(item.dateIso, dateFilter, year, exactDate) &&
      (registration === "all" || item.registration === registration) &&
      (functionFilter === "all" || item.function === functionFilter) &&
      (flightType === "all" || item.flightType === flightType) &&
      (balloonType === "all" || item.balloonType === balloonType);
  });
  const officialTotals = calculatePilotOfficialTotals(completionState);

  const resetFilters = () => {
    setDateFilter("all"); setYear(""); setExactDate(""); setRegistration("all");
    setFunctionFilter("all"); setFlightType("all"); setBalloonType("all");
  };

  return (
    <section className={styles.logbookView} aria-labelledby="logbook-title">
      <div className={styles.logbookHeading}>
        <p className={styles.eyebrow}>{t("pilotRegister")}</p><h2 id="logbook-title">{t("ascentBook")}</h2>
      </div>

      <div className={styles.logbookSummary}>
        <p><strong>{officialTotals.ascensions ?? "—"}</strong><span>{t("ascents")}</span></p>
        <p><strong>{officialTotals.officialDurationMinutes === null ? "—" : formatOfficialDuration(officialTotals.officialDurationMinutes)}</strong><span>{t("loggedTime")}</span></p>
      </div>
      {!completionState.openingBalance.confirmed && (
        <Link href="/more/profile/experience" className={styles.experienceMissing}>
          <span>{t("priorMissing")}</span><strong>{t("completeArrow")}</strong>
        </Link>
      )}
      <Link href="/journal/ascension/new" className={styles.addAscensionButton}><Plus size={17} aria-hidden="true" /> {t("addAscentEntry")}</Link>

      <div className={styles.journalToolbar}>
        <label className={styles.searchField}><Search size={17} aria-hidden="true" /><input type="search" enterKeyHint="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("searchAscentHint")} aria-label={t("searchAscent")} /></label>
        <button type="button" className={styles.filterButton} onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen}><SlidersHorizontal size={18} aria-hidden="true" /><span>{t("filters")}</span>{filtersActive && <span className={styles.filterIndicator} aria-label={t("activeFilters")} />}</button>
      </div>

      {filtersOpen && <div className={styles.filterPanel}>
        <label><span>{t("flightDate")}</span><select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as DateFilter)}><option value="all">{t("allF")}</option><option value="today">{t("today")}</option><option value="30-days">{t("days30")}</option><option value="this-year">{t("yearThis")}</option><option value="year">{t("selectYear")}</option><option value="date">{t("selectDate")}</option></select></label>
        {dateFilter === "year" && <label><span>{t("year")}</span><select value={year} onChange={(event) => setYear(event.target.value)}><option value="">{t("select")}</option>{years.map((value) => <option key={value}>{value}</option>)}</select></label>}
        {dateFilter === "date" && <label><span>{t("specificDate")}</span><input type="date" value={exactDate} onChange={(event) => setExactDate(event.target.value)} /></label>}
        <label><span>{t("balloon")}</span><select value={registration} onChange={(event) => setRegistration(event.target.value)}><option value="all">{t("allM")}</option>{registrations.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>{t("role")}</span><select value={functionFilter} onChange={(event) => setFunctionFilter(event.target.value as ValueFilter<AscensionFunction>)}><option value="all">{t("allM")}</option><option value="Commandant de bord (PIC)">{t("pic")}</option><option value="Double commande">{t("dual")}</option><option value="Instructeur FI(B)">{t("instructorRole")}</option><option value="Examinateur FE(B)">{t("examinerRole")}</option><option value="Pilote">{t("historicalPilot")}</option><option value="Élève">{t("historicalStudent")}</option></select></label>
        <label><span>{t("flight")}</span><select value={flightType} onChange={(event) => setFlightType(event.target.value as ValueFilter<AscensionFlightType>)}><option value="all">{t("allM")}</option><option value="Jour">{t("day")}</option><option value="Nuit">{t("night")}</option></select></label>
        <label><span>{t("type")}</span><select value={balloonType} onChange={(event) => setBalloonType(event.target.value as ValueFilter<AscensionBalloonType>)}><option value="all">{t("allM")}</option><option value="Air chaud">{t("hotAir")}</option><option value="Gaz">{t("logGas")}</option></select></label>
        <button type="button" className={styles.resetFilters} disabled={!filtersActive} onClick={resetFilters}>{t("logReset")}</button>
      </div>}

      <div className={styles.ascensionList} aria-label={t("ascents")}>
        {filtered.map((ascension) => <AscensionCard key={ascension.id} ascension={ascension} title={getAscensionAutomaticName(ascension)} menuOpen={menuId === ascension.id} swipeOpen={openSwipeId === ascension.id} onSetSwipeOpen={(open) => { setOpenSwipeId(open ? ascension.id : null); if (open) setMenuId(null); }} onOpenMenu={() => { setOpenSwipeId(null); setMenuId(ascension.id); }} onCloseMenu={() => setMenuId(null)} onDelete={() => { setDeleteError(null); setDeleting(ascension); setOpenSwipeId(null); setMenuId(null); }} />)}
        {filtered.length === 0 && <p className={styles.emptyState}>{t("noAscent")}</p>}
      </div>

      {deleting && <DeleteFlightDialog entityLabel="ascension" flightName={getAscensionAutomaticName(deleting)} linkedAscension={Boolean(completionState.officialAscensions.find(({ id }) => id === deleting.id)?.sourceFlightId)} returnFocusTo={null} error={deleteError} onCancel={() => { setDeleteError(null); setDeleting(null); }} onConfirm={() => {
        try {
          if (!saveFlightCompletionState(removeOfficialAscension(completionState, deleting.id))) throw new Error("Suppression non enregistrée");
        } catch {
          setDeleteError("Impossible de supprimer l’ascension. Réessayez.");
          return;
        }
        setDeleteError(null);
        setDeleting(null);
      }} />}
      <p role="status" aria-live="polite" className={`${styles.toast} ${addedToast ? styles.toastVisible : ""}`}>{t("addedAscent")}</p>
    </section>
  );
}
