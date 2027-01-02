import { phasefr } from "./phasefr.ts";
import { phaseenGB } from "./phaseenGB.ts";
import { translator, type Language } from "./messages.ts";

type Key = keyof typeof phasefr;
const copy = new Map<string, string>(Object.keys(phasefr).map(key => [
  phasefr[key as Key], phaseenGB[key as Key],
]));

/** Only for application-generated presentation labels. Never pass names, remarks or raw bulletins. */
export function presentLabel(value: string, language: Language): string {
  if (language === "fr") return value;
  const exact = copy.get(value);
  if (exact) return exact;
  const group = /^Groupes actuellement exerçables : A à (.+)\.$/.exec(value);
  if (group) return translator(language, "phase")("groupsAvailable", { group: group[1] });
  const medical = /^Niveau médical (.+) compatible avec l’exigence (.+)\.$/.exec(value);
  if (medical) return translator(language, "phase")("medicalCompatible", { actual: medical[1], required: medical[2] });
  const theory = /^Renseignez au moins (\d+) minutes de théorie\.$/.exec(value);
  if (theory) return translator(language, "phase")("theoryRequired", { minutes: theory[1] });
  const shared = /^Partagé avec (\d+) amis?$/.exec(value);
  if (shared) return translator(language, "phase")(shared[1] === "1" ? "sharedOne" : "sharedOther", { count: shared[1] });
  const passenger = /^Passager (\d+) : (.+)$/.exec(value);
  if (passenger) {
    const t = translator(language, "phase");
    const number = passenger[1];
    if (passenger[2] === "données invalides.") return t("passengerInvalid", { number });
    if (passenger[2].startsWith("choisissez H, F ou E")) return t("passengerSex", { number });
    if (passenger[2].startsWith("le poids personnalisé")) return t("passengerInvalidWeight", { number });
  }
  return value;
}

/** Only generated routes. Custom titles and manually entered locations bypass this function. */
export function presentRoute(value: string, language: Language): string {
  if (language === "fr") return value;
  const t = translator(language, "phase");
  return value.replace(/^(Départ inconnu)(?= → )/, t("unknownDeparture"))
    .replace(/ → Arrivée inconnue(?= · |$)/, " → " + t("unknownArrival"));
}

export function presentAltitude(value: string, language: Language): string {
  if (language === "fr") return value;
  return presentLabel(value, language)
    .replace("unité inconnue", phaseenGB.unknownUnit)
    .replace("référence verticale inconnue", phaseenGB.referenceUnknown);
}

export function presentTrack(value: string, language: Language): string {
  return value === "Sol" ? presentLabel(value, language) : value;
}

export function presentFreshness(value: string, language: Language): string {
  if (language === "fr") return value;
  const t = translator(language, "phase");
  return value.split(" · ").map(part => {
    const issued = /^Émis le (.+)$/.exec(part);
    if (issued) return t("issuedAt") + " " + issued[1];
    const age = /^âge (\d+) min$/.exec(part);
    if (age) return age[1] + " min old";
    const retrieved = /^récupéré le (.+)$/.exec(part);
    if (retrieved) return t("fetched", { date: retrieved[1] });
    return presentLabel(part, language);
  }).join(" · ");
}

export function presentRetrieval(value: string, language: Language): string {
  if (language === "fr") return value;
  const match = /^Données récupérées il y a (\d+) min · (.+)$/.exec(value);
  return match ? translator(language, "phase")("retrieved", { minutes: match[1], date: match[2] }) : presentLabel(value, language);
}

export function presentCoverage(value: string, language: Language): string {
  if (language === "fr") return value;
  const t = translator(language, "phase");
  const exported = /^(\d+) trajectoires? disponibles? en Vol\.$/.exec(value);
  if (exported) return t(exported[1] === "1" ? "exportOne" : "exportOther", { count: exported[1] });
  const cached = /^Hors ligne — analyse en cache du (.+)\.$/.exec(value);
  if (cached) return t("offlineCache", { date: cached[1] });
  const range = /^Colonne disponible de (.+) à (.+) m AMSL\.$/.exec(value);
  if (range) return t("columnRange", { low: range[1], high: range[2] });
  const station = /^Station (METAR|TAF) avec coordonnées indisponible\.$/.exec(value);
  if (station) return t("noStationProduct", { product: station[1] });
  const issue = /^(Archive météo Maroc non sauvegardée|Génération du dossier impossible|Préparation du listing impossible) : (.+)$/.exec(value);
  if (issue) {
    const key = issue[1].startsWith("Archive") ? "archiveFailed" : issue[1].startsWith("Génération") ? "dossierError" : "listingError";
    return t(key, { reason: presentLabel(issue[2], language) });
  }
  const disclaimer = " Ces données seront signalées comme indisponibles dans le PDF.";
  if (value.endsWith(disclaimer)) return presentLabel(value.slice(0, -disclaimer.length), language) + " " + t("dossierWarning");
  if (value === "Couverture OpenAIP Russie non incluse sur la trajectoire.") return t("russiaTrack", { notice: t("russia") });
  const label = presentLabel(value, language);
  if (label !== value) return label;
  return value.split(" · ").map(part => {
    const count = /^(\d+) fréquence\(s\) à priorité ambiguë, sélection automatique désactivée$/.exec(part);
    if (count) return t(count[1] === "1" ? "ambiguousOne" : "ambiguousOther", { count: count[1] });
    const country = /^([A-Z/]+) : (.*)$/.exec(part);
    if (country) return country[1] + ": " + presentLabel(country[2], language);
    if (part.startsWith("manquant : ")) return t("missing") + ": " + part.slice("manquant : ".length);
    if (part === "Exports nationaux indisponibles hors ligne") return t("nationalUnavailable") + " offline";
    if (part.endsWith(" R2")) return part.replace("Royaume-Uni", t("uk")).replace("Belgique", t("belgium")).replace("Maroc", t("morocco"));
    if (part.startsWith("OSM du ")) return t("osmDate", { date: presentLabel(part.slice("OSM du ".length), language) });
    if (part.startsWith("Récupérées le ")) return t("retrieval", { date: part.slice("Récupérées le ".length) });
    if (part.startsWith("Données conservées du ")) return t("obstacleRetained", { date: part.slice("Données conservées du ".length) });
    const issue = /^(\d+) (.+)$/.exec(part);
    if (issue) {
      const count = issue[1];
      const single = count === "1";
      const code = /^(fichier\(s\) introuvable\(s\) \(HTTP |erreur\(s\) HTTP )(\d+)\)?$/.exec(issue[2]);
      if (code) {
        const status = code[2];
        if (code[1].startsWith("fichier")) return t(single ? "notFoundOne" : "notFoundOther", { count, status });
        return t(single ? "httpOne" : "httpOther", { count, status });
      }
      switch (issue[2]) {
        case "erreur(s) réseau": return t(single ? "networkOne" : "networkOther", { count });
        case "délai(s) de chargement dépassé(s)": return t(single ? "timeoutOne" : "timeoutOther", { count });
        case "empreinte(s) SHA-256 différente(s) du manifeste": return t(single ? "mismatchOne" : "mismatchOther", { count });
        case "tuile(s) invalide(s)": return t(single ? "invalidOne" : "invalidOther", { count });
        case "tuile(s) non chargée(s)": return t(single ? "missingOne" : "missingOther", { count });
      }
    }
    return presentLabel(part, language);
  }).join(" · ");
}

export function presentLoad(value: string, language: Language): string {
  if (language === "fr") return value;
  const t = translator(language, "phase");
  const label = presentLabel(value, language);
  if (label !== value) return label;
  const provisional = /^NON_VALIDÉ : (.+)\. Formule analytique/.exec(value);
  if (provisional) return t("ultraUnvalidated", { reasons: provisional[1] });
  const inactive = /^(.+) : données constructeur présentes \((.+)\), mais calcul non activé dans Prépa\./.exec(value);
  if (inactive) return t("inactive", { model: inactive[1], revision: inactive[2] });
  const unsupported = /^(.+) : aucun calcul pris en charge pour ce ballon dans Prépa\. (.*)$/.exec(value);
  if (unsupported) return t("noCalculation", { model: unsupported[1], reason: presentLabel(unsupported[2], language) });
  const minimum = /^Minimum TOM à l’atterrissage non vérifié \((.+) kg\)/.exec(value);
  if (minimum) return t("landingMinimum", { mass: minimum[1] });
  const lower = /^Masse (au décollage|à l'atterrissage) inférieure au minimum (?:TOM )?de (.+) kg\.$/.exec(value);
  if (lower) return t(lower[1] === "au décollage" ? "belowTakeoff" : "belowLanding", { mass: lower[2] });
  const exceeded = /^Limite dépassée : (.+) \((.+) kg\)\./.exec(value);
  if (exceeded) return t("exceeded", { label: presentLabel(exceeded[1], language), mass: exceeded[2] });
  const documented = /^(.+) non documentée : limite non vérifiée pour cette estimation\.$/.exec(value);
  if (documented) return t("unverifiedLimit", { label: presentLabel(documented[1], language) });
  const params = /^Modèle (.+) : paramètres FM04/.exec(value);
  if (params) return t("missingParams", { model: presentLabel(params[1], language) });
  const volume = /^(.+) : volume enregistré (.+) m³, volume documenté FM04 (.+) m³/.exec(value);
  if (volume) return t("volumeWarning", { model: volume[1], volume: presentLabel(volume[2], language), documented: volume[3] });
  const model = /^(.+) : (minimum TOM non applicable|minimum TOM non documenté|nombre minimal de cylindres)/.exec(value);
  if (model) return t(model[2].startsWith("nombre") ? "cylinderWarning" : model[2].endsWith("applicable") ? "noMinimum" : "noMinimumRecord", { model: model[1] });
  return value;
}
