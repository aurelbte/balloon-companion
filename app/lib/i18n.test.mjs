import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import React from "react";
import { renderToString } from "react-dom/server";
import { dictionaries, translator, createFormats, languages } from "./i18n/messages.ts";
import { localiseMapControls } from "./i18n/mapControls.ts";
import { cockpitWindDirection } from "../components/cockpit/weatherCardPresentation.ts";
import { presentRoute, presentCoverage, presentAltitude, presentLabel, presentLoad, presentFreshness } from "./i18n/phasePresentation.ts";
import { createPreferences, detectLanguage } from "./i18n/preferences.ts";
import { releasesEnGB } from "./i18n/releasesEnGB.ts";
import { releases } from "./whatsNew.ts";
import { unreadIds, markDisplayedRead } from "./whatsNewRead.ts";
import { setRuntimeAuthSnapshot, scopedBusinessStorageKey } from "./auth/dataScopeRuntime.ts";
import { validateSignInDraft } from "./auth/signInForm.ts";
import { UNIT_PREFERENCES_STORAGE_KEY } from "./unitPreferencesStorage.ts";

const require = createRequire(import.meta.url);
const source = path => readFileSync(new URL(path, import.meta.url), "utf8");

function compile(path, env, react = React) {
  const { outputText } = ts.transpileModule(source(path), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const result = {};
  new Function("exports", "process", "require", outputText)(result, { env }, id => {
    if (id === "react") return react;
    if (id.endsWith(".module.css")) return { default: {} };
    if (id === "lucide-react") return require(id);
    if (id.startsWith(".")) return require(new URL(id, new URL(path, import.meta.url)).pathname);
    return id.startsWith("react/") ? require(id) : {};
  });
  return result;
}

const preview = { NEXT_PUBLIC_BC_I18N: "1", NEXT_PUBLIC_BC_VERCEL_ENV: "preview" };

function storage(t, blocked = false) {
  const values = new Map();
  const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  globalThis.window = Object.assign(new EventTarget(), { localStorage });
  if (blocked) Object.defineProperty(window, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
  t.after(() => {
    delete globalThis.window;
    setRuntimeAuthSnapshot({ state: "UNKNOWN", user: null });
  });
  return values;
}

test("Clés, paramètres, libellés de navigation et annonces en parité", () => {
  const { fr, "en-GB": en } = dictionaries;
  assert.deepEqual(Object.keys(fr), Object.keys(en));
  const params = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
  for (const domain of Object.keys(fr)) {
    assert.deepEqual(Object.keys(fr[domain]).sort(), Object.keys(en[domain]).sort());
    for (const [key, text] of Object.entries(fr[domain])) {
      assert.ok(en[domain][key].trim());
      assert.deepEqual(params(text), params(en[domain][key]), key);
    }
  }
  assert.deepEqual(Object.keys(releasesEnGB), releases.map(item => item.id));
  assert.equal(releases.length, 14);
  for (const entry of Object.values(releasesEnGB)) assert.ok(entry.title && entry.text);
  const t = translator("en-GB", "common");
  assert.deepEqual(["cockpit", "prepare", "flight", "journal", "more"].map(key => t(key)),
    ["Cockpit", "Planning", "Flight", "Logbook", "More"]);
  assert.equal(t("news"), "What’s new");
  assert.equal(t("settings"), "Settings");
  assert.equal(translator("en-GB", "more")("bootstrap", { date: "10:00" }), "Last initial sync attempt ended: 10:00");
  assert.equal(translator("en-GB", "auth")("legacyOther", { date: "1 January", count: 2 }),
    "Flight recorded on this device on 1 January · 2 points.");
  assert.equal(t("favourites"), "Favourites");
  assert.equal(t("open", { section: "Flight" }), "Open Flight");
  assert.equal(t("unreadOther", { count: 2 }), "2 unread updates");
  assert.equal(createFormats("en-GB").one(0), false);
  assert.equal(createFormats("fr").one(0), true);
  assert.equal(createFormats("en-GB").publication.format(new Date("2027-01-01")), "1 January 2027");
  assert.equal(validateSignInDraft({ email: "", password: "" }, translator("en-GB", "auth")).errors.email, "Email address required.");
});

test("Détection initiale, inscription, préférence prioritaire et isolation A/B/A", t => {
  for (const language of ["en", "en-US", "en-GB", "EN-AU"]) assert.equal(detectLanguage(language), "en-GB");
  for (const language of ["fr", "de-DE", "es", ""]) assert.equal(detectLanguage(language), "fr");
  const values = storage(t);
  const prefs = createPreferences();
  assert.equal(prefs.resolve("A", detectLanguage("en-US")), "en-GB");
  assert.equal(prefs.resolve("B"), "fr");
  assert.equal(prefs.resolve("A", "fr"), "en-GB");
  assert.equal(createPreferences().resolve("A"), "en-GB");
  assert.equal(values.size, 1);
  prefs.save("B", "fr");
  assert.equal(createPreferences().resolve("B", "en-GB"), "fr");
});

test("Stockage inaccessible ou saturé, repli en mémoire par compte", t => {
  storage(t, true);
  const prefs = createPreferences();
  prefs.save("A", "en-GB");
  assert.equal(prefs.resolve("B"), "fr");
  assert.equal(prefs.resolve("A"), "en-GB");
  Object.defineProperty(window, "localStorage", { value: { getItem: () => "fr", setItem() { throw Error("full"); } } });
  prefs.save("B", "en-GB");
  assert.equal(prefs.resolve("B"), "en-GB");
});

test("Changer de langue conserve unités, identifiants et lecture des annonces", t => {
  const values = storage(t);
  setRuntimeAuthSnapshot({ state: "OFFLINE_SESSION", user: { id: "A" } });
  const units = scopedBusinessStorageKey("USER:A", UNIT_PREFERENCES_STORAGE_KEY);
  values.set(units, '{"speed":"kt"}');
  const prefs = createPreferences();
  prefs.save("A", "en-GB");
  assert.deepEqual(unreadIds(), ["trajectory-performance", "time-format", "english-uk", "airspaces-daily"]);
  markDisplayedRead(unreadIds());
  prefs.save("A", "fr");
  assert.deepEqual(unreadIds(), []);
  assert.equal(values.get(units), '{"speed":"kt"}');
});

test("La Production et la Preview i18n activent le sélecteur", () => {
  for (const [target, branch, expected] of [
    ["preview", "feat/i18n-foundation", "1"],
    ["preview", "other", "0"], ["production", "main", "1"], ["production", "", "1"],
  ]) {
    const staging = branch === "staging" ? {
      BC_STAGING: "1",
      NEXT_PUBLIC_SUPABASE_URL: "https://dxaiylxnhreisctmcgar.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fake_test_key",
    } : {};
    const env = {
      ...staging,
      VERCEL_ENV: target, VERCEL_GIT_COMMIT_REF: branch, NEXT_PUBLIC_BC_I18N: "1",
      NEXT_PUBLIC_AIRSPACE_PROVIDER: "r2", NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev",
    };
    if (branch === "staging" && target === "production") {
      assert.throws(() => compile("../../next.config.ts", env), /Staging requires Preview/);
      continue;
    }
    const { default: config } = compile("../../next.config.ts", env);
    assert.equal(config.env.NEXT_PUBLIC_BC_I18N, expected);
  }
});

test("SSR et premier rendu client identiques, même avec une préférence anglaise", t => {
  storage(t);
  createPreferences().save("A", "en-GB");
  const { LanguageProvider, LanguageSelector, useLanguage } = compile("../contexts/LanguageContext.tsx", preview);
  function Probe() { return useLanguage().common("news"); }
  const render = () => renderToString(React.createElement(LanguageProvider, { userId: "A" },
    React.createElement(Probe), React.createElement(LanguageSelector)));
  const client = render();
  delete globalThis.window;
  assert.equal(render(), client);
  assert.match(client, /Nouveautés/);
  assert.match(client, /English \(UK\)/);
  assert.match(client, /🇫🇷/);
  assert.match(client, /🇬🇧/);
  assert.match(client, /France/);
  assert.match(client, /United Kingdom/);
  assert.doesNotMatch(client, /<select/);
  assert.equal((client.match(/aria-pressed="true"/g) ?? []).length, 1);
  assert.match(source("../layout.tsx"), /lang="fr"/);
  const production = compile("../contexts/LanguageContext.tsx", { ...preview, NEXT_PUBLIC_BC_VERCEL_ENV: "production" });
  assert.equal(production.languageSelectionEnabled, true);
  assert.match(renderToString(React.createElement(production.LanguageSelector)), /English \(UK\)/);
  assert.match(renderToString(React.createElement(production.LanguageChoices)), /Français/);
  const local = compile("../contexts/LanguageContext.tsx", { ...preview, NEXT_PUBLIC_BC_VERCEL_ENV: "local" });
  assert.equal(local.languageSelectionEnabled, false);
  assert.equal(renderToString(React.createElement(local.LanguageSelector)), "");
});

test("Le fournisseur conserve le choix avant connexion, puis isole les comptes et la langue HTML", async t => {
  storage(t);
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language: "en-US" } });
  globalThis.document = { documentElement: { lang: "fr" } };
  t.after(() => {
    delete globalThis.document;
    if (oldNavigator) Object.defineProperty(globalThis, "navigator", oldNavigator);
    else delete globalThis.navigator;
  });

  // Exercise the real provider with synchronous state slots and committed effects.
  const slots = [];
  let cursor, effects, dirty;
  const react = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], value => { slots[index] = value; dirty = true; }];
    },
    useMemo(factory) { return factory(); },
    useEffect(effect) { effects.push(effect); },
  };
  const { LanguageProvider } = compile("../contexts/LanguageContext.tsx", { ...preview, NEXT_PUBLIC_BC_VERCEL_ENV: "production" }, react);
  const cockpit = React.createElement("main");
  async function render(userId) {
    let value;
    for (let i = 0; i < 4; i++) {
      cursor = 0;
      effects = [];
      dirty = false;
      const tree = LanguageProvider({ userId, children: cockpit });
      assert.equal(tree.props.children, cockpit);
      value = tree.props.value;
      effects.forEach(effect => effect());
      await Promise.resolve();
      if (!dirty) break;
    }
    assert.equal(dirty, false);
    assert.equal(document.documentElement.lang, value.language);
    return value;
  }
  assert.equal((await render(null)).language, "en-GB");
  (await render(null)).register("new");
  assert.equal((await render("new")).language, "en-GB");
  assert.equal((await render("existing")).language, "fr");
  (await render("existing")).select("en-GB");
  assert.equal((await render("other")).language, "fr");
  assert.equal((await render("existing")).language, "en-GB");
  (await render(null)).select("fr");
  assert.equal((await render("new")).language, "en-GB");
  (await render(null)).select("en-GB");
  assert.equal((await render("explicit")).language, "en-GB");
  assert.equal((await render("unknown")).language, "fr");
});


test("Les cartes suivent le registre et changent la langue sans navigation", () => {
  const selected = [];
  const react = {
    ...React,
    useContext: () => ({ language: "en-GB", select: id => selected.push(id), common: () => "Language" }),
  };
  const { LanguageChoices } = compile("../contexts/LanguageContext.tsx", preview, react);
  const buttons = LanguageChoices().props.children;
  assert.deepEqual(buttons.map(button => button.key), Object.keys(languages));
  for (const button of buttons) {
    assert.equal(button.type, "button");
    assert.equal(button.props.type, "button");
    assert.equal(button.props["aria-pressed"], button.key === "en-GB");
    button.props.onClick();
  }
  assert.deepEqual(selected, Object.keys(languages));
  assert.match(source("../more/settings/page.tsx"), /languageSelectionEnabled[\s\S]*href="\/more\/settings\/language"/);
  assert.match(source("../more/settings/language/page.tsx"), /if \(!languageSelectionEnabled\) notFound\(\)/);
  assert.match(source("../components/auth/ProfileChoice.tsx"), /<LanguageSelector \/>/);
});

test("Les états de Prépa sont traduits à l’affichage et les unités et codes sont conservés", () => {
  const en = "en-GB";
  assert.equal(presentCoverage("2 erreur(s) réseau · 1 tuile(s) invalide(s)", en), "2 network errors · 1 invalid tile");
  assert.equal(presentCoverage("FR/BE : données disponibles · manquant : MA", en), "FR/BE: data available · missing: MA");
  assert.equal(presentCoverage("1 trajectoire disponible en Vol.", en), "1 predicted track available in Flight.");
  assert.equal(presentCoverage("2 trajectoires disponibles en Vol.", en), "2 predicted tracks available in Flight.");
  assert.equal(presentAltitude("FL 065", en), "FL 065");
  assert.equal(presentAltitude("500 ft AGL", en), "500 ft AGL");
  assert.equal(presentAltitude("SFC", en), "SFC");
  assert.equal(presentLabel("Passager 3 : données invalides.", en), "Passenger 3: invalid details.");
  assert.equal(presentLabel("Gaz prévu supérieur à la masse totale des cylindres.", en), "Expected fuel consumption exceeds the total mass of the fuel cylinders.");
  assert.equal(presentLabel("Aérodrome de Lille-Marcq", en), "Aérodrome de Lille-Marcq");
  assert.equal(presentLoad("Masse au décollage inférieure au minimum TOM de 600 kg.", en), "Take-off mass below the minimum TOM of 600 kg.");
  assert.match(presentFreshness("Émis le 2026-12-30 12:00 UTC · âge 90 min · METAR périmé (90 min ou plus)", en), /METAR at least 90 minutes old.*BC/);
  assert.equal(presentCoverage("2 erreur(s) réseau", "fr"), "2 erreur(s) réseau");
});

test("Les changements de langue ne font pas partie des dépendances de création des cartes", () => {
  for (const path of ["../components/PreparationMap.tsx", "../components/prepare/LaunchPointMapDialog.tsx", "../components/flight/FlightMap.tsx", "../components/flight/FlightReplayMap.tsx", "../components/journal/JournalFlightMap.tsx"]) {
    const code = source(path);
    const start = code.indexOf("new maplibregl.Map(");
    assert.ok(start > 0);
    const effect = code.slice(start).match(/\}, \[([^\]]*)\]\);/);
    assert.ok(effect);
    assert.doesNotMatch(effect[1], /language|locale|\bt\b/);
  }
});

test("Les contrôles de carte changent de langue sans recréer la carte", () => {
  const control = () => ({ setAttribute(key, value) { this[key] = value; } });
  const compass = control();
  const canvas = control();
  const marker = control();
  const map = {
    getContainer: () => ({ querySelector: selector => selector === ".maplibregl-ctrl-compass" ? compass : null }),
    getCanvas: () => canvas,
  };
  localiseMapControls(map, "en-GB", { getElement: () => marker });
  assert.equal(compass.title, "Reset map bearing to north");
  assert.equal(canvas["aria-label"], "Interactive map");
  assert.equal(marker["aria-label"], "Selected point marker");
  localiseMapControls(map, "fr");
  assert.equal(canvas["aria-label"], "Carte interactive");
});

test("Profil, documents, qualifications et synchronisation conservent leurs données métier", () => {
  const t = translator("en-GB", "phase");
  assert.equal(t("deleteDoc", { title: "Carnet F-HBC" }), "Delete this document?\n\n‘Carnet F-HBC’ will be removed from the balloon’s folder.");
  assert.equal(t("cylinderOther", { count: 2 }), "2 fuel cylinders");
  assert.equal(t("fullMass", { name: "T1" }), "Mass of T1 when full");
  assert.equal(t("equippedMass"), "Equipped balloon mass");
  assert.equal(t("freeHotAir"), "Free hot-air balloon");
  assert.equal(t("freeGas"), "Free gas balloon");
  assert.equal(t("requests"), "Incoming requests");
  assert.equal(t("stationLicence"), "Aircraft radio station licence — LSA");
  for (const key of ["balloonQueue", "deleteQueue", "changeQueue"]) assert.match(t(key), /local sync queue/);
  for (const key of ["declaredRecency", "experienceDeclared"]) assert.match(t(key), /pilot declared/);
  for (const key of ["thresholdsMet", "thresholdsFailed"]) assert.match(t(key), /flight records/);
  for (const lang of ["fr", "en-GB"]) assert.match(translator(lang, "phase")("qualificationBasis"), /Part-BFCL.*BFCL.160.*BFCL.445/);
  assert.equal(presentLabel("Date de référence invalide.", "en-GB"), "Invalid reference date.");
  assert.equal(presentLabel("Groupes actuellement exerçables : A à C.", "en-GB"), "Groups currently permitted: A to C.");
  assert.equal(presentLabel("Niveau médical LAPL compatible avec l’exigence LAPL.", "en-GB"), "Medical level LAPL meets the LAPL requirement.");
  assert.equal(presentLabel("Renseignez au moins 360 minutes de théorie.", "en-GB"), "Enter at least 360 minutes of theory training.");
  assert.equal(presentLabel("Le fichier est vide.", "fr"), "Le fichier est vide.");
  assert.equal(presentLabel("Le fichier est vide.", "en-GB"), "The file is empty.");
  assert.equal(t("duplicateBalloon", { id: "F-HBC" }), "Duplicate balloon registration for F-HBC");
  assert.match(source("../more/profile/balloons/[id]/documents/[documentId]/page.tsx"), /<h1[^>]*>\{document.title\}/);
  assert.match(source("../components/balloons/BalloonForm.tsx"), /value=\{cylinder.label\}/);
});

test("Les directions de la rose des vents gardent leurs angles et leur valeur GPS", () => {
  const directions = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  directions.forEach((direction, index) => {
    const degrees = 22.5 * index;
    assert.equal(cockpitWindDirection(degrees, "en-GB"), `${direction} · ${degrees}°`);
  });
  assert.equal(cockpitWindDirection(248), "OSO · 248°");
  assert.equal(cockpitWindDirection(248, "en-GB"), "WSW · 248°");
  assert.equal(cockpitWindDirection(undefined, "en-GB"), "—");
});

test("Prépa, Vol et Journal distinguent prévision météo, projection GPS et trace", () => {
  const t = translator("en-GB", "phase");
  assert.equal(t("predictedTracks"), "Predicted tracks");
  assert.equal(t("gpsProjection"), "Projected track");
  assert.equal(t("trackInstrument"), "Track");
  assert.equal(t("averageTrack"), "Mean track");
  assert.equal(t("analysis"), "Track analysis");
  assert.equal(t("flightDossier"), "FLIGHT BRIEFING PACK");
  assert.equal(t("maximumOccupants"), "Maximum combined pilot and passenger mass");
  assert.equal(t("passengerOther", { count: 2 }), "2 passengers");
  for (const label of ["Lignes électriques", "Lignes haute tension"]) {
    assert.equal(presentLabel(label, "en-GB"), "Power lines");
  }
  assert.match(t("powerNotice"), /Overhead power lines ≥ 63 kV/);
  assert.match(t("coverage"), /official AIP and NOTAMs/);
  assert.match(t("obstacleUnverified"), /does not mean there are no obstacles/);
  assert.equal(t("recoveryOne", { time: "07:30", count: 1 }), "Started at 07:30 · 1 point saved on this device.");
  assert.equal(presentLabel("Partagé avec 2 amis", "en-GB"), "Shared with 2 friends");
});

test("Seuls les libellés de repli des routes automatiques sont traduits", () => {
  const route = "Départ inconnu → Arrivée inconnue · 08:15";
  assert.equal(presentRoute(route, "fr"), route);
  assert.equal(presentRoute(route, "en-GB"), "Unknown departure → Unknown arrival · 08:15");
  assert.equal(presentRoute("LFQO → Marcq-en-Barœul", "en-GB"), "LFQO → Marcq-en-Barœul");
  assert.match(source("../components/journal/JournalFlightTitle.tsx"), /customized \? title : presentRoute\(title\)/);
  assert.match(source("../components/journal/JournalFlightList.tsx"), /customTitle \?\? presentRoute/);
  assert.match(source("../components/journal/OfficialAscensionForm.tsx"), /value="Libre à gaz">\{t\("gasBalloon"\)\}/);
});

test("Terminologie des charges et catégories de ballon", () => {
  const t = translator("en-GB", "phase");
  assert.equal(t("hotAirType"), "Hot-air balloon");
  assert.equal(t("gasType"), "Gas balloon");
  assert.equal(t("fullCylinders"), "Full fuel cylinders");
  assert.equal(t("gas"), "Fuel consumption");
  assert.equal(t("margin"), "Remaining load margin");
  assert.equal(t("curve"), "Loading chart:");
  assert.equal(t("standardFlight"), "Free flight");
  assert.equal(t("tethered"), "Tethered flight");
  assert.match(t("equipmentMissing"), /burner frame and burner/);
  const form = source("../components/balloons/BalloonForm.tsx");
  assert.match(form, /value="Libre à air chaud">\{t\("hotAirType"\)\}/);
  assert.match(form, /value="Libre à gaz">\{t\("gasType"\)\}/);
});
