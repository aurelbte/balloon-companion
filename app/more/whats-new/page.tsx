import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";

import WhatsNewList from "./WhatsNewList";

export default function WhatsNewPage() {
  return <main className={styles.screen}>
    <div className={styles.layout}>
      <Link href="/more" className={styles.back}><ChevronLeft size={18} aria-hidden="true" /> Plus</Link>
      <h1 className={styles.title}>Nouveautés</h1>
      <WhatsNewList />
    </div>
    <NavigationBar activeItem="Plus" />
  </main>;
}
