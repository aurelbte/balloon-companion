"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { useEffect, useRef, useState } from "react";
import { releasesEnGB } from "../../lib/i18n/releasesEnGB";
import { releases } from "../../lib/whatsNew";
import { markDisplayedRead, unreadIds } from "../../lib/whatsNewRead";
import styles from "../More.module.css";

export default function WhatsNewList() {
  const { common, formats, language } = useLanguage();
  const [newEntries, setNewEntries] = useState<readonly string[]>([]);
  const visited = useRef(false);
  useEffect(() => {
    if (visited.current) return;
    visited.current = true;
    const displayed = unreadIds();
    setNewEntries(displayed);
    markDisplayedRead(displayed);
  }, []);

  return releases.map(({ id, date, title, text }) => (
    <article className={styles.card} key={id}>
      <div className={styles.cardContent}>
        <time className={styles.eyebrow} dateTime={date}>{formats.publication.format(new Date(date))}</time>
        {newEntries.includes(id) && <span className="ml-2 text-xs font-semibold text-[var(--bc-accent)]">{common("newItem")}</span>}
        <h2 className="mt-1">{language === "en-GB" ? releasesEnGB[id].title : title}</h2>
        <p className={styles.releaseText}>{language === "en-GB" ? releasesEnGB[id].text : text}</p>
      </div>
    </article>
  ));
}
