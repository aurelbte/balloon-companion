"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";

import WhatsNewList from "./WhatsNewList";

export default function WhatsNewPage() {
  const { common } = useLanguage();
  return <main className={styles.screen}>
    <div className={styles.layout}>
      <Link href="/more" className={styles.back}><ChevronLeft size={18} aria-hidden="true" /> {common("more")}</Link>
      <h1 className={styles.title}>{common("news")}</h1>
      <WhatsNewList />
    </div>
    <NavigationBar activeItem="Plus" />
  </main>;
}
