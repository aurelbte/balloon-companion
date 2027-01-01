import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import React from "react";
import { renderToString } from "react-dom/server";
import { dictionaries, translator, createFormats } from "./i18n/messages.ts";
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
  assert.equal(releases.length, 11);
  for (const entry of Object.values(releasesEnGB)) assert.ok(entry.title && entry.text);
  const t = translator("en-GB", "common");
  assert.deepEqual(["cockpit", "prepare", "flight", "journal", "more"].map(key => t(key)),
    ["Cockpit", "Planning", "Flight", "Logbook", "More"]);
  assert.equal(t("news"), "What's new");
  assert.equal(t("settings"), "Settings");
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
  assert.deepEqual(unreadIds(), ["airspaces-daily"]);
  markDisplayedRead(unreadIds());
  prefs.save("A", "fr");
  assert.deepEqual(unreadIds(), []);
  assert.equal(values.get(units), '{"speed":"kt"}');
});

test("Seules les Previews autorisées activent le sélecteur", () => {
  for (const [target, branch, expected] of [
    ["preview", "staging", "1"], ["preview", "feat/i18n-foundation", "1"],
    ["preview", "other", "0"], ["production", "staging", "0"], ["production", "main", "0"],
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
  assert.match(source("../layout.tsx"), /lang="fr"/);
  const production = compile("../contexts/LanguageContext.tsx", { ...preview, NEXT_PUBLIC_BC_VERCEL_ENV: "production" });
  assert.equal(renderToString(React.createElement(production.LanguageSelector)), "");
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
  const { LanguageProvider } = compile("../contexts/LanguageContext.tsx", preview, react);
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
