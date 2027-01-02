import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { translator } from "../i18n/messages.ts";

const require = createRequire(import.meta.url);
const user = (id = "pilot-a") => ({ id, email: `${id}@test.invalid`, firstName: "Pilote", lastName: "Test" });
const signed = (id = "pilot-a", state = "SIGNED_IN") => ({ state, user: user(id) });
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };

// Execute the real AuthProvider, including effect dependencies and migration gate.
// Reconcile its keyed boundary on every render, including intermediate renders.
function harness(t, sessionStorage = new Map(), reuseWindow = false) {
  const slots = []; let cursor = 0, effects = [];
  const changed = (a, b) => !a || a.length !== b.length || a.some((v, i) => v !== b[i]);
  const memo = (fn, deps) => { const i = cursor++; if (changed(slots[i]?.deps, deps)) slots[i] = { value: fn(), deps }; return slots[i].value; };
  const react = { ...require("react"),
    useState(initial) { const i = cursor++; slots[i] ??= { value: typeof initial === "function" ? initial() : initial }; return [slots[i].value, (v) => { slots[i].value = typeof v === "function" ? v(slots[i].value) : v; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect(fn, deps) { const i = cursor++; if (changed(slots[i]?.deps, deps)) { const previous = slots[i]; slots[i] = { deps, cleanup: previous?.cleanup }; effects.push(() => { previous?.cleanup?.(); slots[i].cleanup = fn(); }); } },
  };
  const unmount = () => {
    slots.forEach(slot => slot?.cleanup?.());
    slots.length = 0;
  };
  t.after(unmount);
  const win = Object.assign(new EventTarget(), { localStorage: {}, indexedDB: {}, sessionStorage: {
    getItem: key => sessionStorage.get(key) ?? null,
    setItem: (key, value) => sessionStorage.set(key, value),
    removeItem: key => sessionStorage.delete(key),
  } });
  if (!reuseWindow) for (const [name, value] of Object.entries({ window: win, document: new EventTarget(), navigator: { onLine: true } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  let pathname = "/flight", restored = signed(), signInUser = user(), onAuthEvent;
  const calls = [];
  const migrations = [], pendingMigrations = [], identityTransitions = [];
  const mocks = {
    "./LanguageContext.tsx": {
      LanguageProvider: ({ children }) => children,
      LanguageSelector: () => null,
      useLanguage: () => ({ auth: translator("fr", "auth"), more: translator("fr", "more") }),
    },
    react, "../components/auth/ProfileChoice": { default: function ProfileChoice() {} }, "next/navigation": { usePathname: () => pathname },
    "../lib/auth/session.ts": { restoreAuthSnapshot: async () => typeof restored === "function" ? restored() : ({ ...restored, user: restored.user && { ...restored.user } }),
      saveLocalAuthSession: (_, user) => calls.push("save:" + user.id), clearLocalAuthSession: () => calls.push("clear") },
    "../lib/auth/supabaseAuthProvider.ts": { SupabaseAuthProvider: class { async signIn() { calls.push("signIn"); return signInUser; } async signOut() { calls.push("signOut"); } } },
    "../lib/supabase/client.ts": { createBrowserSupabaseClient: () => ({ auth: { onAuthStateChange(listener) {
      onAuthEvent = listener;
      return { data: { subscription: { unsubscribe() { onAuthEvent = null; } } } };
    } } }) },
    "../lib/auth/deviceIdentity.ts": { getOrCreateDeviceIdentity: () => ({ deviceId: "device" }) },
    "../lib/auth/guestToUserMigration.ts": { migrateGuestAndLegacyToUser: (input) => { migrations.push(input.userId); const pending = deferred(); pendingMigrations.push(pending); return pending.promise; } },
    "../lib/auth/dataScopeRuntime.ts": { setRuntimeAuthSnapshot: snapshot => identityTransitions.push(snapshot.user?.id ?? snapshot.state), setIsolatedPreviewScopeActive: () => {}, DATA_SCOPE_CHANGED_EVENT: "scope" },
  };
  const path = new URL("../../contexts/AuthContext.tsx", import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  const compiledModule = { exports: {} };
  const localRequire = (id) => Object.hasOwn(mocks, id) ? mocks[id] : id.startsWith(".") ? require(new URL(id, path).pathname) : require(id);
  new Function("require", "module", "exports", outputText)(localRequire, compiledModule, compiledModule.exports);
  const Provider = compiledModule.exports.BalloonAuthProvider;
  let runtime = null, boundaryKey = null, auth, surface;
  const transitions = [];
  const render = () => {
    cursor = 0;
    const connected = Provider({ children: "FlightRuntimeProvider", authChildren: "AuthPage" });
    const language = connected.type(connected.props);
    const localized = language.type(language.props);
    const tree = localized.type(localized.props);
    auth = tree.props.value;
    surface = tree.props.children;
    if (surface?.type?.name === "SessionStatus") surface = surface.type(surface.props);
    const boundary = surface?.props?.children === "FlightRuntimeProvider" ? surface : null;
    if (!boundary || boundary.key !== boundaryKey) {
      transitions.push(boundary?.key ?? null);
      runtime = boundary ? { recording: false, points: [], gpsWatcher: {} } : null;
      boundaryKey = boundary?.key ?? null;
    }
    const pending = effects; effects = []; pending.forEach((effect) => effect());
    return runtime;
  };
  return {
    render, unmount, migrations, transitions, identityTransitions, calls, authEvent(event, session) { onAuthEvent(event, session); }, get auth() { return auth; }, get surface() { return surface; },
    restore(next, path) { restored = next; pathname = path; },
    setSignInUser(next) { signInUser = next; },
    finishMigration(index = pendingMigrations.length - 1, report = { collisions: [] }) { pendingMigrations[index].resolve(report); },
    async start() { render(); await flush(); render(); render(); this.finishMigration(); await flush(); return render(); },
  };
}

test("même user + nouveau snapshot auth : runtime, watcher et vol conservés", async (t) => {
  const h = harness(t), runtime = await h.start();
  runtime.recording = true; runtime.points.push("fix-1");
  const transitions = h.transitions.length;
  h.setSignInUser({ ...user(), firstName: "Profil actualisé" });
  await h.auth.signIn({ email: "test", password: "test" });
  assert.equal(h.render(), runtime);
  assert.equal(h.render(), runtime); // détecte une remise à null par l'effet
  await flush();
  assert.equal(h.render(), runtime);
  assert.equal(h.auth.user.firstName, "Profil actualisé");
  assert.deepEqual(h.migrations, ["pilot-a"]);
  assert.equal(h.transitions.length, transitions);
  assert.equal(runtime.recording, true);
  assert.deepEqual(runtime.points, ["fix-1"]);
});

test("navigation pendant un vol et restaurations online/offline du même user : aucune rupture", async (t) => {
  const h = harness(t), runtime = await h.start();
  runtime.recording = true;
  for (const [path, state] of [["/weather", "SIGNED_IN"], ["/flight", "OFFLINE_SESSION"], ["/prepare", "SIGNED_IN"], ["/flight", "SIGNED_IN"]]) {
    h.restore(signed("pilot-a", state), path);
    assert.equal(h.render(), runtime);
    await flush();
    assert.equal(h.render(), runtime);
    assert.equal(h.render(), runtime);
    assert.equal(runtime.recording, true);
  }
  assert.deepEqual(h.migrations, ["pilot-a"]);
});

test("changement réel de user : ancien runtime retiré, nouveau bloqué jusqu'à migration", async (t) => {
  const h = harness(t), previous = await h.start();
  previous.recording = true;
  h.restore(signed("pilot-b"), "/weather");
  h.render(); await flush();
  assert.equal(h.render(), null);
  assert.equal(h.render(), null);
  assert.deepEqual(h.migrations, ["pilot-a", "pilot-b"]);
  h.finishMigration(); await flush();
  const next = h.render();
  assert.notEqual(next, previous);
  assert.equal(next.recording, false);
  assert.equal(h.auth.user.id, "pilot-b");
});

test("logout : runtime remplacé et migration tardive de l'ancien compte ignorée", async (t) => {
  const h = harness(t), previous = await h.start();
  previous.recording = true;
  h.restore(signed("pilot-b"), "/weather");
  h.render(); await flush(); h.render();
  await h.auth.signOut();
  const loggedOut = h.render(); h.render();
  assert.notEqual(loggedOut, previous);
  assert.equal(loggedOut, null);
  assert.equal(h.surface.type.name, "ProfileChoice");
  assert.equal(h.auth.state, "SIGNED_OUT");
  h.finishMigration(); await flush();
  assert.equal(h.render(), loggedOut);
  assert.equal(h.auth.user, null);
});

test("callback auth isolé : aucun runtime utilisateur conservé dans cette surface", async (t) => {
  const h = harness(t), previous = await h.start();
  h.restore(signed(), "/auth/confirmed");
  assert.notEqual(h.render(), previous);
  assert.equal(h.auth.state, "UNKNOWN");
});

test("restauration du même user pendant la migration initiale : aucune relance ni annulation", async (t) => {
  const h = harness(t);
  h.render(); await flush(); h.render();
  assert.deepEqual(h.migrations, ["pilot-a"]);
  h.restore(signed("pilot-a", "OFFLINE_SESSION"), "/weather");
  h.render(); await flush(); h.render(); h.render();
  assert.deepEqual(h.migrations, ["pilot-a"]);
  h.finishMigration(); await flush();
  assert.ok(h.render());
});

test("logout volontaire hors vol : le profil métier est démonté sans remplacement invité", async (t) => {
  const h = harness(t), previous = await h.start();
  previous.points.push("private-fix");
  await h.auth.signOut();
  assert.equal(h.render(), null);
  assert.equal(h.surface.type.name, "ProfileChoice");
  assert.equal(h.auth.state, "SIGNED_OUT");
  assert.equal(h.auth.activateGuestMode, undefined);
});

test("lot revendiqué par A : B accède à ses données avec gate bootstrap SKIPPED", async (t) => {
  const h = harness(t); await h.start();
  h.restore(signed("pilot-b"), "/weather"); h.render(); await flush(); h.render();
  h.finishMigration(undefined, { state: "CLAIMED_OTHER", collisions: [] }); await flush();
  assert.ok(h.render()); assert.equal(h.auth.user.id, "pilot-b");
  assert.equal(h.auth.localDataMigrationState, "MIGRATION_IMPORT_SKIPPED");
  assert.equal(h.auth.localDataMigrationCollisions.length, 0);
  assert.match(h.auth.localDataImportNotice, /revendiquées par un autre compte/);
});


test("A->B->A avant rerender : les transitions runtime sont publiées immédiatement", async (t) => {
  const h = harness(t); await h.start(); const before = h.identityTransitions.length;
  h.setSignInUser(user("pilot-b")); await h.auth.signIn({ email: "b", password: "test" });
  h.setSignInUser(user("pilot-a")); await h.auth.signIn({ email: "a", password: "test" });
  assert.deepEqual(h.identityTransitions.slice(before), ["pilot-b", "pilot-a"]);
  assert.equal(h.render(), null);
  h.finishMigration(); await flush();
  assert.ok(h.render());
  assert.equal(h.auth.user.id, "pilot-a");
});


for (const state of ["REVIEW_REQUIRED", "DEFERRED"]) test(`${state} : accès compte et gate cloud préservés après reconnexion`, async (t) => {
  const h = harness(t); await h.start();
  h.restore(signed("pilot-b"), "/weather"); h.render(); await flush(); h.render();
  h.finishMigration(undefined, { state, collisions: [] }); await flush(); assert.ok(h.render());
  assert.equal(h.auth.localDataMigrationState, "MIGRATION_IMPORT_SKIPPED"); assert.equal(h.auth.localDataImportState, state);
  if (state === "REVIEW_REQUIRED") assert.match(h.auth.localDataImportNotice, /Lot historique/);
  assert.equal(h.auth.localDataMigrationCollisions.length, 0);
  await h.auth.signOut(); h.render(); h.render();
  h.setSignInUser(user("pilot-b")); await h.auth.signIn({ email: "b", password: "test" }); h.render();
  h.finishMigration(undefined, { state, collisions: [] }); await flush(); assert.ok(h.render());
  assert.equal(h.auth.localDataMigrationState, "MIGRATION_IMPORT_SKIPPED"); assert.equal(h.auth.localDataImportState, state);
  if (state === "REVIEW_REQUIRED") assert.match(h.auth.localDataImportNotice, /Lot historique/);
});

const signedOut = { state: "SIGNED_OUT", user: null };

for (const path of ["/prepare", "/map", "/flight", "/flight/complete", "/journal"]) {
  test(path + " : choix explicite avant montage métier", async t => {
    const h = harness(t);
    h.restore(signedOut, path);
    assert.equal(h.render(), null);
    assert.equal(h.surface.props.children[0].props.children, "Vérification de la session…");
    await flush();
    assert.equal(h.render(), null);
    assert.equal(h.surface.type.name, "ProfileChoice");
    assert.equal(h.surface.props.activateGuestMode, undefined);
    assert.equal(h.render(), null);
  });
}

test("un ancien choix invité ne donne aucun accès après rechargement", async t => {
  const h = harness(t, new Map([["balloon-companion-guest-choice-v1", "1"]]));
  h.restore(signedOut, "/flight");
  h.render(); await flush();
  assert.equal(h.render(), null);
  assert.equal(h.surface.type.name, "ProfileChoice");
});

test("une session hors ligne prévaut sur un ancien choix invité", async t => {
  const tab = new Map([["balloon-companion-guest-choice-v1", "1"]]);
  const h = harness(t, tab);
  h.restore(signed("pilot-a", "OFFLINE_SESSION"), "/flight");
  h.render(); await flush();
  assert.equal(h.render(), null);
  h.finishMigration(); await flush();
  assert.ok(h.render());
  assert.equal(h.auth.state, "OFFLINE_SESSION");
});

test("les pages d’authentification restent accessibles sans runtime métier", async t => {
  const h = harness(t);
  h.restore(signedOut, "/auth/sign-in");
  h.render(); await flush();
  assert.equal(h.render(), null);
  assert.equal(h.surface, "AuthPage");
});

test("une restauration obsolète ne réactive pas un compte après déconnexion", async t => {
  const h = harness(t); await h.start();
  h.restore(signed("pilot-b"), "/journal");
  h.render();
  await h.auth.signOut();
  await flush();
  assert.equal(h.render(), null);
  assert.equal(h.auth.state, "SIGNED_OUT");
  assert.deepEqual(h.migrations, ["pilot-a"]);
});

test("vol actif : bloquer les changements volontaires et conserver le GPS après SIGNED_OUT", async t => {
  const h = harness(t), flight = await h.start();
  flight.recording = true;
  flight.points.push("fix-A");
  h.auth.setFlightProtected(true);
  h.render();
  await assert.rejects(h.auth.signOut(), /FLIGHT_PROFILE_LOCKED/);
  await assert.rejects(h.auth.signIn({ email: "b", password: "test" }), /FLIGHT_PROFILE_LOCKED/);
  assert.deepEqual(h.calls, ["save:pilot-a"]);
  h.authEvent("SIGNED_OUT", null);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  assert.equal(h.auth.user.id, "pilot-a");
  assert.equal(flight.recording, true);
  assert.deepEqual(flight.points, ["fix-A"]);
  assert.deepEqual(h.calls, ["save:pilot-a"]);
  flight.recording = false;
  h.auth.setFlightProtected(false);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  assert.deepEqual(h.calls, ["save:pilot-a"]);
});

test("A → B → A : la restauration du pilote d’origine annule la transition différée", async t => {
  const h = harness(t), flight = await h.start();
  h.auth.setFlightProtected(true); h.render();
  h.restore(signed("pilot-b"), "/journal");
  h.render(); await flush();
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  assert.equal(h.auth.user.id, "pilot-a");
  h.restore(signed("pilot-a"), "/flight");
  h.render(); await flush(); h.render();
  h.auth.setFlightProtected(false);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "SIGNED_IN");
  assert.deepEqual(h.migrations, ["pilot-a"]);
  assert.ok(!h.calls.includes("save:pilot-b"));
});

test("A → B : le nouveau compte attend la finalisation et reçoit un runtime vierge", async t => {
  const h = harness(t), flight = await h.start();
  flight.points.push("private-A");
  h.auth.setFlightProtected(true); h.render();
  h.restore(signed("pilot-b"), "/weather");
  h.render(); await flush();
  assert.equal(h.render(), flight);
  assert.deepEqual(h.migrations, ["pilot-a"]);
  h.auth.setFlightProtected(false);
  assert.equal(h.render(), null);
  assert.deepEqual(h.migrations, ["pilot-a", "pilot-b"]);
  h.finishMigration(); await flush();
  assert.deepEqual(h.render().points, []);
  assert.equal(h.auth.user.id, "pilot-b");
});

test("une réponse tardive ne remplace pas le profil après nouvelle tentative", async t => {
  const h = harness(t), late = deferred();
  h.restore(() => late.promise, "/prepare");
  h.render(); await flush();
  h.restore({ state: "UNKNOWN", user: null }, "/journal");
  h.render(); await flush(); h.render();
  const retry = h.surface.props.children[1];
  assert.equal(retry.props.children, "Réessayer");
  h.restore(signedOut, "/journal");
  retry.props.onClick();
  h.render(); await flush(); h.render();
  assert.equal(h.surface.type.name, "ProfileChoice");
  late.resolve(signed("pilot-b"));
  await flush(); h.render();
  assert.equal(h.auth.state, "SIGNED_OUT");
  assert.deepEqual(h.migrations, []);
});

test("une déconnexion reçue pendant une restauration invalide son résultat", async t => {
  const h = harness(t), flight = await h.start(), late = deferred();
  h.auth.setFlightProtected(true); h.render();
  h.restore(() => late.promise, "/map");
  h.render();
  h.authEvent("SIGNED_OUT", null);
  late.resolve(signed("pilot-b"));
  await flush();
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  h.auth.setFlightProtected(false);
  h.render();
  assert.equal(h.auth.state, "OFFLINE_SESSION");
});

test("un accès direct à une confirmation pendant le vol ne démonte pas le runtime", async t => {
  const h = harness(t), flight = await h.start();
  h.auth.setFlightProtected(true); h.render();
  h.restore(signed(), "/auth/confirmed");
  assert.equal(h.render(), flight);
  assert.equal(await h.auth.confirmEmail("code"), false);
  await flush();
  assert.equal(h.render(), flight);
});

test("le verrou précède le premier enregistrement durable et se libère si le départ échoue", async t => {
  const h = harness(t), flight = await h.start();
  const write = deferred();
  const starting = h.auth.protectFlightStart(() => write.promise);
  h.authEvent("SIGNED_OUT", null);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  write.resolve(false);
  assert.equal(await starting, false);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
});

test("une écriture initiale réussie maintient le verrou jusqu’à la fin du vol", async t => {
  const h = harness(t), flight = await h.start();
  assert.equal(await h.auth.protectFlightStart(async () => true), true);
  h.authEvent("SIGNED_OUT", null);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  h.auth.setFlightProtected(false);
  assert.equal(h.render(), flight);
});

test("une perte réseau pendant le vol conserve le profil et exige la même identité avant reprise", async t => {
  const h = harness(t), flight = await h.start();
  h.auth.setFlightProtected(true); h.render();
  window.dispatchEvent(new Event("offline"));
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  window.dispatchEvent(new Event("online"));
  await flush();
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "SIGNED_IN");
  assert.deepEqual(h.migrations, ["pilot-a"]);
});

test("une autorisation cloud expirée ne supprime pas l’identité locale au terme du vol", async t => {
  const h = harness(t), flight = await h.start();
  h.auth.setFlightProtected(true); h.render();
  h.restore(signedOut, "/flight/complete");
  h.render(); await flush();
  assert.equal(h.render(), flight);
  assert.equal(h.auth.state, "OFFLINE_SESSION");
  h.auth.setFlightProtected(false);
  assert.equal(h.render(), flight);
  assert.equal(h.auth.user.id, "pilot-a");
  assert.ok(!h.calls.includes("clear"));
});
