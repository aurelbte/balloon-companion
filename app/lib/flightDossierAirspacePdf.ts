import type { DossierAirspacePassage, prepareDossierAirspaces } from "./flightDossierOperations.ts";

type Airspaces = ReturnType<typeof prepareDossierAirspaces>;

function uncertainty(reason: string): string {
  if (reason.includes("REQUIRES_LOCAL_TERRAIN")) return "Conversion AGL/SFC impossible sans terrain local";
  if (reason.includes("FL_REQUIRES_PRESSURE")) return "FL non comparable à l'AMSL sans référence de pression adaptée";
  return ({ ACTIVITY_AT_PASSAGE_UNKNOWN: "Activation aux horaires de passage inconnue", ANTIMERIDIAN_UNRESOLVED: "Passage de l'antiméridien non résolu", TRACE_ALTITUDE_INVALID: "Altitude de trace invalide", INVALID_VERTICAL_LIMITS: "Limites verticales incohérentes", HORIZONTAL_BOUNDARY_CONTACT: "Contact avec une limite horizontale", VERTICAL_BOUNDARY_CONTACT: "Contact avec une limite verticale", TRACE_TIMES_INVALID: "Horaires de trace invalides", VARIABLE_FLOOR_UNRESOLVED: "Plancher variable non résolu", VARIABLE_CEILING_UNRESOLVED: "Plafond variable non résolu" }[reason] ?? `Incertitude source : ${reason}`);
}

type Zone = {
  name: string;
  classes: Set<string>;
  types: Set<string>;
  floors: Set<string>;
  ceilings: Set<string>;
  frequencies: Set<string>;
  qualifications: Set<string>;
  warnings: Set<string>;
};

const unavailable = "Non disponible";
const display = (values: Set<string>) => [...values].join(" / ") || unavailable;

/** Group only by source identity, without changing intersections or inferring activity. */
export function dossierAirspaceSummary(airspaces?: Pick<Airspaces, "confirmed" | "uncertain">) {
  const zones = new Map<string | symbol, Zone>();
  function collect(item: DossierAirspacePassage, confirmed: boolean) {
    const properties = item.airspace;
    const key = properties.airspaceCompositeKey || properties.airspaceId || properties.id || Symbol();
    const zone = zones.get(key) ?? {
      name: properties.name || "Zone sans nom",
      classes: new Set<string>(), types: new Set<string>(), floors: new Set<string>(),
      ceilings: new Set<string>(), frequencies: new Set<string>(),
      qualifications: new Set<string>(), warnings: new Set<string>(),
    };
    if (properties.icaoClassLabel) zone.classes.add(properties.icaoClassLabel);
    if (properties.typeLabel) zone.types.add(properties.typeLabel);
    zone.floors.add(item.floor.displayLabel || unavailable);
    zone.ceilings.add(item.ceiling.displayLabel || unavailable);
    for (const frequency of item.frequencies.values) {
      const value = frequency.value?.trim();
      if (!value) continue;
      zone.frequencies.add(`${value}${frequency.name ? ` (${frequency.name})` : ""}${frequency.primary ? " - principale selon la source" : ""}${frequency.remarks ? ` - ${frequency.remarks}` : ""}`);
    }
    zone.qualifications.add(confirmed ? "Traversée confirmée" : "Traversée possible / activité incertaine");
    if (item.spatialStatus === "INTERSECTS_3D" || item.passages.some(passage => passage.spatialStatus === "INTERSECTS")) zone.qualifications.add("Intersection 3D");
    if (item.spatialStatus === "UNCERTAIN" || item.passages.some(passage => passage.spatialStatus === "UNCERTAIN")) zone.qualifications.add("Intersection incertaine");
    if (item.frequencies.notice) zone.warnings.add(item.frequencies.notice);
    if (item.activity.notice) zone.warnings.add(item.activity.notice);
    const { byNotam, onDemand, onRequest } = item.activity.published;
    if (byNotam) zone.warnings.add("Activation par NOTAM selon la source.");
    if (onDemand) zone.warnings.add("Activité à la demande selon la source.");
    if (onRequest) zone.warnings.add("Activité sur requête selon la source.");
    for (const reason of [...item.reasons, ...item.passages.flatMap(passage => passage.reasons)]) zone.warnings.add(uncertainty(reason));
    zones.set(key, zone);
  }
  airspaces?.confirmed.forEach(item => collect(item, true));
  airspaces?.uncertain.forEach(item => collect(item, false));

  const notes = new Map<string, number>();
  const rows = [...zones.values()].map(zone => {
    const references = [...zone.warnings].map(warning => {
      const index = notes.get(warning) ?? notes.size + 1;
      notes.set(warning, index);
      return index;
    });
    const qualification = [...zone.qualifications];
    if (references.length) qualification.push(references.map(index => `[${index}]`).join(" "));
    return [zone.name, display(zone.classes), display(zone.types), display(zone.floors), display(zone.ceilings), display(zone.frequencies), qualification.join("\n")];
  });
  return { rows, notes };
}

type AirspaceLayout = {
  heading(value: string): void;
  paragraph(value: string, options?: { size?: number; muted?: boolean }): void;
  airspaceTable(headers: string[], widths: number[], rows: string[][]): void;
};

export function renderDossierAirspaces(layout: AirspaceLayout, airspaces: Airspaces | undefined, width: number) {
  const { rows, notes } = dossierAirspaceSummary(airspaces);
  layout.heading("Espaces traversés et possibles");
  if (rows.length) {
    layout.airspaceTable(["Zone", "Classe", "Type", "Plancher", "Plafond", "Fréquences", "Qualification"],
      [115, 45, 54, 49, 49, 85, width - 397], rows);
  } else {
    layout.paragraph(airspaces ? "Aucune zone identifiée dans les données disponibles ; couverture non exhaustive." : "Espaces aériens : Non disponible.", { size: 8.2 });
  }
  const note = (value: string) => layout.paragraph(value, { size: 8.2, muted: true });
  note("Source : OpenAIP. Fréquences non vérifiées dans l’AIP. Vérifier les publications officielles et NOTAM.");
  airspaces?.notices.forEach(note);
  if (airspaces?.invalidSegments) note(`Segments avec horaires invalides : ${airspaces.invalidSegments}.`);
  for (const [warning, index] of notes) note(`[${index}] ${warning}`);
}
