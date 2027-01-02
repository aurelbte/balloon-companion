import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mostRestrictiveQualificationResult, qualificationEventLabel, qualificationStatusLabel } from "./qualificationPresentation.ts";

const page = readFileSync(new URL("../more/profile/qualifications/page.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../more/profile/qualifications/Qualifications.module.css", import.meta.url), "utf8");
const profile = readFileSync(new URL("../more/profile/page.tsx", import.meta.url), "utf8");

test("la page Qualifications est accessible depuis Profil pilote", () => {
  assert.match(profile, /href="\/more\/profile\/qualifications"/);
  assert.match(profile, /t\("qualificationTitle"\)/);
  assert.match(page, /t\("qualificationTitle"\)/);
});

test("les six statuts ont des libellés français non ambigus", () => {
  assert.equal(qualificationStatusLabel("COMPLIANT"), "À jour");
  assert.equal(qualificationStatusLabel("UPCOMING"), "À prévoir");
  assert.equal(qualificationStatusLabel("WARNING"), "Échéance proche");
  assert.equal(qualificationStatusLabel("ACTION_REQUIRED"), "Action requise");
  assert.equal(qualificationStatusLabel("UNKNOWN"), "Données insuffisantes");
  assert.equal(qualificationStatusLabel("NON_APPLICABLE"), "Non concerné");
  assert.match(page, /if \(status === "UNKNOWN"\) return "À compléter"/);
});

test("le résumé multi-classe ne masque jamais un statut plus restrictif", () => {
  assert.equal(mostRestrictiveQualificationResult([{ status: "COMPLIANT", reason: "Classe A" }, { status: "UNKNOWN", reason: "Classe B" }]).status, "UNKNOWN");
  assert.equal(mostRestrictiveQualificationResult([{ status: "WARNING", reason: "Classe A" }, { status: "ACTION_REQUIRED", reason: "Classe B" }]).status, "ACTION_REQUIRED");
});

test("le rendu BPL expose les seuils et les explications moteur", () => {
  assert.match(page, /t\("recent24"\)/);
  assert.match(page, /\/ 6 h/);
  assert.match(page, /t\("takeoffCount"\)/);
  assert.match(page, /t\("landingCount"\)/);
  assert.match(page, /t\("noPeriodic"\)/);
  assert.match(page, /t\("alternativeCheck"\)/);
});

test("le médical legacy reste clairement identifié avec classe inconnue", () => {
  assert.match(page, /medicalDueDateIso/);
  assert.match(page, /t\("priorMedical"\)/);
  assert.match(page, /t\("medicalHistory"\)/);
});

test("le commercial et les formations sont masqués lorsque l’activité est désactivée", () => {
  const conditions = page.match(/qualifications\.profile\.commercialOperationsEnabled && <section/g) ?? [];
  assert.equal(conditions.length, 1);
  assert.match(page, /t\("commercial"\)/);
  assert.match(page, /t\("firstAid"\)/);
  assert.match(page, /t\("fire"\)/);
});

test("l’historique utilise les libellés aéronautiques français", () => {
  assert.equal(qualificationEventLabel("TRAINING_FLIGHT_BPL"), "Vol d’entraînement BPL");
  assert.equal(qualificationEventLabel("PROFICIENCY_CHECK_BPL"), "Contrôle de compétences BPL");
  assert.equal(qualificationEventLabel("SKILL_TEST_BPL"), "Examen pratique BPL");
  assert.equal(qualificationEventLabel("COMMERCIAL_REFRESHER_COURSE"), "Formation / remise à niveau commerciale");
  assert.equal(qualificationEventLabel("OPERATOR_PROFICIENCY_CHECK"), "Contrôle de compétences opérateur");
  assert.doesNotMatch(page, />Training flight|>Proficiency check/i);
  assert.match(page, /FI\(B\) :/);
  assert.match(page, /FE\(B\) :/);
});

test("le maintien FI(B) expose les trois exigences et leurs formulaires dédiés", () => {
  assert.equal(qualificationEventLabel("FI_B_REFRESHER_TRAINING"), "Remise à niveau instructeur FI(B)");
  assert.equal(qualificationEventLabel("FI_B_SUPERVISED_INSTRUCTION"), "Instruction FI(B) sous supervision");
  assert.equal(qualificationEventLabel("FI_B_ASSESSMENT_OF_COMPETENCE"), "Évaluation de compétences FI(B)");
  assert.match(page, /t\("fiMaintenance"\)/);
  assert.match(page, /t\("recentInstruction"\)/);
  assert.match(page, /t\("supervisedInstruction"\)/);
});

test("la validité FE(B) expose certificat, refresher et acte supervisé", () => {
  assert.equal(qualificationEventLabel("FE_B_CERTIFICATE"), "Certificat FE(B)");
  assert.equal(qualificationEventLabel("FE_B_REFRESHER_COURSE"), "Remise à niveau examinateur FE(B)");
  assert.equal(qualificationEventLabel("FE_B_SUPERVISED_ASSESSMENT"), "Acte FE(B) sous supervision");
  assert.match(page, /t\("feValidity"\)/);
  assert.match(page, /t\("certExpired"\)/);
  assert.match(page, /t\("actType"\)/);
});

test("une ascension liée supprimée est signalée sans masquer l’événement", () => {
  assert.match(page, /officialAscensionDeletedAt/);
  assert.match(page, /t\("deletedLog"\)/);
  assert.match(page, /t\("seeLinked"\)/);
});

test("l’édition reste limitée aux réglages supportés", () => {
  assert.match(page, /t\("licenceType"\)/);
  assert.match(page, /t\("commercial"\)/);
  assert.match(page, /t\("fiRole"\)/);
  assert.match(page, /t\("feRole"\)/);
  assert.doesNotMatch(page, /Créer un événement|Ajouter une qualification/);
});

test("le premier accès montre la configuration prioritaire et masque les calculs", () => {
  assert.match(page, /!qualifications\.profile\.configured/);
  assert.match(page, /t\("configProfile"\)/);
  assert.match(page, /<QualificationSettingsForm priority/);
  assert.match(page, /if \(!view\) return null/);
});

test("l’enregistrement explicite le profil puis revient à la fiche", () => {
  assert.match(page, /configuredSettings = \{ \.\.\.settings, configured: true \}/);
  assert.match(page, /setSettings\(configuredSettings\)/);
  assert.match(page, /setQualifications\(next\)/);
  assert.match(page, /setEditing\(false\)/);
  assert.match(page, /t\("editStatus"\)/);
  assert.doesNotMatch(page, />Réglages</);
});

test("les cases contrôlées associent toute leur zone tactile au contrôle natif", () => {
  for (const id of ["qualification-commercial", "qualification-fi-b", "qualification-fe-b"]) {
    assert.match(page, new RegExp(`htmlFor="${id}"`));
    assert.match(page, new RegExp(`id="${id}"`));
  }
  assert.match(page, /checked=\{settings\.commercialOperationsEnabled\}/);
  assert.match(page, /checked=\{settings\.fiBEnabled\}/);
  assert.match(page, /checked=\{settings\.feBEnabled\}/);
  assert.match(page, /event\.target\.checked/);
  assert.match(styles, /touch-action: manipulation/);
  assert.match(styles, /pointer-events: none/);
});

test("le bouton Enregistrer passe exclusivement par un submit de formulaire protégé", () => {
  assert.match(page, /<form[^>]+onSubmit=\{onSubmit\}/);
  assert.match(page, /type="submit"/);
  assert.match(page, /event\.preventDefault\(\)/);
  assert.match(page, /lastSubmittedProfile\.current === submissionKey/);
  assert.match(page, /<button className=\{styles\.save\} type="submit">\{t\("save"\)\}<\/button>/);
  assert.match(styles, /\.save \{[^}]*pointer-events: auto/);
  assert.match(styles, /\.save \{[^}]*touch-action: manipulation/);
});

test("la fiche est ordonnée synthèse, actions, BPL, professionnel puis historique", () => {
  const markers = ["Résumé de la situation pilote", 'id="todo-title"', 'id="bpl-title"', 'id="commercial-title"', 'id="history-title"'];
  for (let index = 1; index < markers.length; index += 1) assert.ok(page.indexOf(markers[index - 1]) < page.indexOf(markers[index]));
  assert.match(page, /actionItems\.length > 0/);
  assert.match(page, /t\("medicalHistory"\)/);
});

test("la phase 7A utilise des formulaires natifs compacts et rafraîchit immédiatement les événements", () => {
  assert.match(page, /function QualificationEventForm/);
  assert.match(page, /<form className=\{styles\.eventForm\} onSubmit=\{onSubmit\}>/);
  assert.match(page, /type="date"/);
  assert.match(page, /required=\{medical\}/);
  assert.match(page, /event\.preventDefault\(\)/);
  assert.match(page, /upsertQualificationEvent/);
  assert.match(page, /savePilotQualifications\(\{ profile: qualifications\.profile, events: result\.events \}/);
  assert.match(page, /setQualifications\(next\)/);
  assert.match(page, /\{t\("orgColon"\)\} \{event\.organization\}/);
});

test("la phase 7B propose les deux origines BPL avec FI/FE et un submit natif", () => {
  assert.match(page, /function BplEventForm/);
  assert.match(page, /t\("linkFlight"\)/);
  assert.match(page, /t\("historicFlight"\)/);
  assert.match(page, /t\("historicCheck"\)/);
  assert.match(page, /t\("instructorRole"\)/);
  assert.match(page, /t\("examinerRole"\)/);
  assert.match(page, /<form className=\{styles\.eventForm\} onSubmit=\{onSubmit\}>/);
  assert.match(page, /linkBplEventToAscension/);
  assert.match(page, /upsertHistoricalBplEvent/);
  assert.match(page, /t\("linkedLog"\)/);
  assert.match(page, /t\("historicalLog"\)/);
});

test("les privilèges et preuves hot-air exposent le groupe sans l'inventer pour gas", () => {
  assert.match(page, /t\("maxGroup"\)/);
  assert.match(page, /settings\.bplBalloonClasses\.includes\("HOT_AIR_BALLOON"\)/);
  assert.match(page, /t\("usedGroup"\)/);
  assert.match(page, /t\("groupCurrent"\)/);
  assert.match(page, /draft\.classId === "HOT_AIR_BALLOON"/);
});

test("la phase 7B.1 distingue délivrance, maintien normal et voie alternative", () => {
  assert.match(page, /t\("issueBpl"\)/);
  assert.match(page, /t\("periodic"\)/);
  assert.match(page, /t\("refIssue",/);
  assert.match(page, /proficiencyCheckFeB\.status !== "NON_APPLICABLE"/);
  assert.match(page, /t\("deleteData"\)/);
  assert.match(page, /window\.confirm/);
  assert.match(page, /removeQualificationEvent/);
});

test("la phase 7C expose accès initial et voies professionnelles sans cumul artificiel", () => {
  assert.match(page, /t\("initialCommercial"\)/);
  assert.match(page, /t\("addIssue"\)/);
  assert.match(page, /t\("recency180"\)/);
  assert.match(page, /t\("commercial24"\)/);
  assert.match(page, /result=\{commercial\.maintenance\}/);
  assert.match(page, /t\("chosenRoute"\)/);
  assert.match(page, /return "Délivrance initiale"/);
  assert.doesNotMatch(page, /Maintien 24 mois — contrôle de compétences/);
  assert.doesNotMatch(page, /Maintien 24 mois — formation \/ remise à niveau/);
  assert.match(page, /function CommercialEventForm/);
  assert.match(page, /upsertCommercialQualificationEvent/);
});

test("la récence commerciale inconnue propose de compléter ou confirmer l’historique antérieur", () => {
  assert.match(page, /t\("history180"\)/);
  assert.match(page, /t\("addPrevious"\)/);
  assert.match(page, /t\("confirmHistory"\)/);
  assert.match(page, /onClick=\{openInitialSituation\}/);
});

test("le formulaire commercial exige la preuve explicite du FI(B) qualifié", () => {
  assert.match(page, /t\("qualifiedFi"\)/);
  assert.match(page, /recentExperience180dStatus|view\.commercial/);
});

test("le lot commercial passagers expose classes, groupe et contrôle opérateur", () => {
  assert.match(page, /t\("commercial"\)/);
  assert.match(page, /commercialBalloonClasses/);
  assert.match(page, /t\("heldClasses"\)/);
  assert.match(page, /t\("maxCommercialGroup"\)/);
  assert.match(page, /commercialBalloonClasses\.includes\("HOT_AIR_BALLOON"\)/);
  assert.match(page, /OPERATOR_PROFICIENCY_CHECK/);
  assert.match(page, /t\("operator24"\)/);
  assert.match(page, /t\("groupCurrent"\)/);
});

test("la phase 7C.1 expose la couverture et l’action historique sans faux FE(B)", () => {
  assert.match(page, /t\("historyFrom"\)/);
  assert.match(page, /historyCoverageStartDate/);
  assert.match(page, /t\("completeHistory"\)/);
  assert.match(page, /href="\/journal\/ascension\/new"/);
  assert.match(page, /view\.bpl\.recentExperience\.status !== "UNKNOWN"/);
  assert.match(page, /event\.type === "INITIAL_BPL_ISSUANCE"/);
  assert.match(page, /openIssuanceEditor\(event\)/);
});

test("la phase 7C.2 permet de déclarer, modifier et supprimer la situation initiale", () => {
  assert.match(page, /function InitialSituationForm/);
  assert.match(page, /t\("initialSituation"\)/);
  assert.match(page, /t\("recentExperience"\)/i);
  assert.match(page, /t\("commercialRecency"\)/);
  assert.match(page, /t\("declared"\)/);
  assert.match(page, /onSubmit=\{onSubmit\}/);
  assert.match(page, /t\("deleteBpl"\)/);
  assert.match(page, /window\.confirm\(t\("deleteInitialCommercial"/);
});

test("la phase 7C.3 masque À faire sans obligation et ignore une déclaration valide comme alerte", () => {
  assert.match(page, /const needsInitialSituation = Boolean\(view\.bpl && view\.bpl\.recentExperience\.status === "UNKNOWN"\) \|\| view\.commercial\.some\(\(\{ recency \}\) => recency\.status === "UNKNOWN"\)/);
  assert.doesNotMatch(page, /historyIncomplete/);
  assert.match(page, /\{actionItems\.length > 0 && <section className=\{`\$\{styles\.section\} \$\{styles\.todo\}`\}/);
  assert.doesNotMatch(page, /text: "Compléter mon historique récent"/);
  assert.match(page, /view\.bpl\.recentExperience\.status === "UNKNOWN" && <Link/);
  assert.match(page, /commercial\.recency\.status === "UNKNOWN" && <>/);
  assert.match(page, /href="\/journal\/ascension\/new">\{t\("addPrevious"\)\}/);
});

test("la phase 7C.3 empile les champs de situation initiale sur iPhone", () => {
  assert.match(styles, /\.eventForm > \*, \.declarationClass > \* \{ min-width: 0; \}/);
  assert.match(styles, /max-width: 100%; min-width: 0; min-height: 44px/);
  assert.match(styles, /@media \(max-width: 640px\) \{ \.eventForm, \.declarationClass \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
});
