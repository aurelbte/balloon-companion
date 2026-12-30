import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const cockpit = readFileSync(new URL("../../page.tsx", import.meta.url), "utf8");
const context = readFileSync(new URL("../../contexts/AuthContext.tsx", import.meta.url), "utf8");
const authEntry = readFileSync(new URL("../../auth/page.tsx", import.meta.url), "utf8");

const welcome = readFileSync(new URL("../../components/auth/ProfileChoice.tsx", import.meta.url), "utf8");

test("SIGNED_OUT sans choix affiche un écran neutre avant le cockpit", () => {
  assert.match(context, /effectiveSnapshot\.state === "SIGNED_OUT"/);
  assert.match(context, /if \(choicePending\)[\s\S]*<ProfileChoice/);
  assert.match(welcome, /welcomeLogo[\s\S]*Bienvenue/);
  assert.doesNotMatch(welcome, /CockpitHeroRing|PilotStatusCard|LastFlightCard|MyBalloonsCard|Aurélien|MOCK_COCKPIT_DATA/);
  assert.doesNotMatch(cockpit, /Bonjour Aurélien/);
});

test("la welcome screen expose directement les trois actions sans navigation métier", () => {
  for (const label of ["Se connecter", "Créer un compte", "Mot de passe oublié"]) assert.match(welcome, new RegExp(label));
  assert.doesNotMatch(welcome, /NavigationBar|Votre cockpit est prêt|Choisir comment continuer|Balloon-Companion/);
});

test("aucune activation d’un profil invité depuis l’accueil ou Auth", () => {
  assert.doesNotMatch(context + welcome + authEntry, /activateGuestMode|GUEST_ACTIVE|Continuer sans compte/);
});

test("seule la déconnexion volontaire efface l’identité locale", () => {
  assert.match(context, /const signOut[\s\S]*await changeSession[\s\S]*return \{ state: "SIGNED_OUT", user: null \}/);
  assert.match(context, /applyRestored\(next, voluntaryLogout\)/);
  assert.match(context, /if \(voluntaryLogout\) \{[\s\S]*clearLocalAuthSession/);
});

test("le dernier vol du cockpit vient du carnet scoped et non du mock", () => {
  assert.match(cockpit, /completion\.journalFlights/);
  assert.doesNotMatch(cockpit, /MOCK_COCKPIT_DATA\.lastFlight/);
});

test("l'accueil commence par son en-tête sans bloc global qui étend le document", () => {
  const styles = readFileSync(new URL("../../components/cockpit/Cockpit.module.css", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../../components/auth/LocalDataMigrationDialog.tsx", import.meta.url), "utf8");
  assert.match(cockpit, /<main className=\{styles\.screen\}>[\s\S]*<header className=\{styles\.header\}>/);
  assert.match(styles, /\.screen \{[\s\S]*height: 100dvh;[\s\S]*overflow: hidden;/);
  assert.doesNotMatch(dialog, /<p role="status">\{auth\.localDataImportNotice\}<\/p>/);
});
