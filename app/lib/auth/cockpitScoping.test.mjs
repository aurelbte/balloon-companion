import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const cockpit = readFileSync(new URL("../../page.tsx", import.meta.url), "utf8");
const context = readFileSync(new URL("../../contexts/AuthContext.tsx", import.meta.url), "utf8");
const authEntry = readFileSync(new URL("../../auth/page.tsx", import.meta.url), "utf8");

const welcome = readFileSync(new URL("../../components/auth/ProfileChoice.tsx", import.meta.url), "utf8");

test("SIGNED_OUT sans choix affiche un écran neutre avant le cockpit", () => {
  assert.match(context, /effectiveSnapshot\.state === "SIGNED_OUT" && authChoiceState === "AUTH_CHOICE_PENDING"/);
  assert.match(context, /if \(choicePending\)[\s\S]*<ProfileChoice/);
  assert.match(welcome, /welcomeLogo[\s\S]*Bienvenue/);
  assert.doesNotMatch(welcome, /CockpitHeroRing|PilotStatusCard|LastFlightCard|MyBalloonsCard|Aurélien|MOCK_COCKPIT_DATA/);
  assert.doesNotMatch(cockpit, /Bonjour Aurélien/);
});

test("la welcome screen expose directement les trois actions sans navigation métier", () => {
  for (const label of ["Se connecter", "Créer un compte", "Continuer en mode invité"]) assert.match(welcome, new RegExp(label));
  assert.doesNotMatch(welcome, /NavigationBar|Votre cockpit est prêt|Choisir comment continuer|Balloon-Companion/);
});

test("Continuer sans compte active explicitement GUEST", () => {
  assert.match(authEntry, /Continuer sans compte[\s\S]*|auth\.activateGuestMode\(\)/);
  assert.match(context, /activateGuestMode[\s\S]*setAuthChoiceState\("GUEST_ACTIVE"\)/);
});

test("logout revient à AUTH_CHOICE_PENDING et ne relance aucune migration", () => {
  assert.match(context, /const signOut[\s\S]*await changeSession[\s\S]*return \{ state: "SIGNED_OUT", user: null \}/);
  assert.match(context, /applyRestored\(next, true\)/);
  assert.match(context, /if \(resetGuest\) \{[\s\S]*rememberGuestChoice\(false\)/);
  const signOut = context.slice(context.indexOf("const signOut"), context.indexOf("const activateGuestMode"));
  assert.doesNotMatch(signOut, /migrateApprovedLegacyData|inspectLegacyLocalData|startApprovedMigration/);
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
