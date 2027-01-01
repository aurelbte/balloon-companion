"use client";

import { useEffect, useRef, useState } from "react";
import { releases } from "../../lib/whatsNew";
import { markDisplayedRead, unreadIds } from "../../lib/whatsNewRead";
import styles from "../More.module.css";

const formatDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });

export default function WhatsNewList() {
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
        <time className={styles.eyebrow} dateTime={date}>{formatDate.format(new Date(date))}</time>
        {newEntries.includes(id) && <span className="ml-2 text-xs font-semibold text-[var(--bc-accent)]">Nouveau</span>}
        <h2 className="mt-1">{title}</h2>
        <p className={styles.releaseText}>{text}</p>
      </div>
    </article>
  ));
}
