"use client";

import { useLanguage } from "../../../../../contexts/LanguageContext";
import { BookOpen, ChevronLeft, ChevronRight, ClipboardCheck, FileBadge, FileText, FolderOpen, Plus, Radio, Scale, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ComponentType } from "react";
import { useBalloonRegistryState } from "../../../../../hooks/useBalloons";
import { BALLOON_DOCUMENTS_CHANGED_EVENT, balloonDocumentStorage } from "../../../../../lib/balloonDocumentStorage";
import { BALLOON_DOCUMENT_PRIMARY_CARDS, balloonDocumentCardHref, balloonDocumentPrimaryCardById, documentsForPrimaryCard, type BalloonDocument, type BalloonDocumentPrimaryCard } from "../../../../../lib/balloonDocuments";
import styles from "../../../../More.module.css";

const CARD_ICONS: Readonly<Record<BalloonDocumentPrimaryCard["icon"], ComponentType<{ size?: number }>>> = {
  registration: FileBadge,
  airworthiness: ClipboardCheck,
  insurance: ShieldCheck,
  radio: Radio,
  manual: BookOpen,
  weighing: Scale,
  inspections: ClipboardCheck,
  other: FolderOpen,
};

function DocumentsContent() {
  const { phase: t, label: translate, locale } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const balloonId = decodeURIComponent(id);
  const { registry, hydrated } = useBalloonRegistryState();
  const balloon = registry.balloons.find((item) => item.id === balloonId);
  const selectedGroup = balloonDocumentPrimaryCardById(searchParams.get("group"));
  const [documents, setDocuments] = useState<readonly BalloonDocument[]>([]);
  const [missingFileIds, setMissingFileIds] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      setLoading(true);
      void balloonDocumentStorage.listByBalloonId(balloonId).then(async (items) => {
        const files = await Promise.all(items.map((document) => balloonDocumentStorage.getDocumentFile(document.id)));
        if (!active) return;
        setDocuments(items);
        setMissingFileIds(new Set(items.filter((_, index) => !files[index]).map(({ id: documentId }) => documentId)));
        setError(null);
        setLoading(false);
      }).catch((reason) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : t("docsMissing"));
        setLoading(false);
      });
    };
    refresh();
    window.addEventListener(BALLOON_DOCUMENTS_CHANGED_EVENT, refresh);
    return () => { active = false; window.removeEventListener(BALLOON_DOCUMENTS_CHANGED_EVENT, refresh); };
  }, [balloonId]);

  const filteredDocuments = selectedGroup ? documentsForPrimaryCard(documents, selectedGroup) : [];

  return <main className={styles.screen}><div className={styles.layout}>
    <Link href={selectedGroup ? `/more/profile/balloons/${encodeURIComponent(balloonId)}/documents` : `/more/profile/balloons/${encodeURIComponent(balloonId)}`} className={styles.back}><ChevronLeft size={18} /> {selectedGroup ? t("docs") : balloon?.registration ?? t("balloon")}</Link>
    <header className={styles.documentHeader}><p className={styles.eyebrow}>{t("documentFolder")}</p><h1 className={styles.title}>{selectedGroup ? translate(selectedGroup.label) : t("docs")}</h1>{!selectedGroup && <p className={styles.subtitle}>{t("docsOffline")}</p>}</header>
    {!hydrated ? <p className={styles.subtitle}>{t("loadingBalloon")}</p> : !balloon ? <p className={styles.error}>{t("missingBalloonDot")}</p> : <>
      {error && <p className={styles.error}>{translate(error)}</p>}
      {selectedGroup ? <><div className={styles.documentList}>{filteredDocuments.map((document) => <Link key={document.id} href={`/more/profile/balloons/${encodeURIComponent(balloonId)}/documents/${encodeURIComponent(document.id)}`} className={styles.documentRow}><FileText size={20} /><span><strong>{document.title}</strong><small>{missingFileIds.has(document.id) ? t("docUnavailable") : document.originalFileName}</small></span><ChevronRight size={17} /></Link>)}</div><Link href={`/more/profile/balloons/${encodeURIComponent(balloonId)}/documents/new?category=${selectedGroup.addCategory}`} className={styles.documentSecondaryAction}><Plus size={17} /> {t("addTo")} {translate(selectedGroup.label).toLocaleLowerCase(locale)}</Link></> : <>
        <div className={styles.documentGrid} aria-label={t("primaryDocs")}>{BALLOON_DOCUMENT_PRIMARY_CARDS.map((card) => {
          const matching = documentsForPrimaryCard(documents, card);
          const Icon = CARD_ICONS[card.icon];
          const unavailable = matching.length === 1 && missingFileIds.has(matching[0].id);
          const secondary = loading ? t("loading") : matching.length === 0 ? t("add") : unavailable ? t("docUnavailable") : matching.length === 1 ? matching[0].title : t("docOther", { count: matching.length });
          return <Link key={card.id} href={balloonDocumentCardHref(balloonId, card, documents)} className={styles.documentGridCard}><Icon size={19} /><span><strong>{translate(card.label)}</strong><small>{secondary}</small></span>{matching.length === 0 ? <Plus size={16} /> : <ChevronRight size={16} />}</Link>;
        })}</div>
        <Link href={`/more/profile/balloons/${encodeURIComponent(balloonId)}/documents/new`} className={styles.documentSecondaryAction}><Plus size={17} /> {t("addDoc")}</Link>
      </>}
    </>}
  </div></main>;
}

export default function BalloonDocumentsPage() {
  const { phase: t, label: translate, locale } = useLanguage();
  return <Suspense fallback={<main className={styles.screen}><div className={styles.layout}><p className={styles.subtitle}>{t("loadingDocs")}</p></div></main>}><DocumentsContent /></Suspense>;
}
