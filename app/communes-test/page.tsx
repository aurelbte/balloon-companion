import { notFound } from "next/navigation";
import { TERRAIN_LOCAL_PREVIEW } from "../lib/terrainLocalPreview";
import CommuneTest from "./CommuneTest";

export default function CommuneTestPage() {
  if (!TERRAIN_LOCAL_PREVIEW) notFound();
  return <CommuneTest />;
}
