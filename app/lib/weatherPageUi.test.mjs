import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../weather/page.tsx", import.meta.url), "utf8");
const cockpitCard = readFileSync(new URL("../components/cockpit/ConditionsCard.tsx", import.meta.url), "utf8");
const weatherContext = readFileSync(new URL("../contexts/WeatherPreferencesContext.tsx", import.meta.url), "utf8");

test("la carte météo ouvre la page dédiée", () => {
  assert.match(cockpitCard, /<Link[^>]+href=\{href\}/);
  assert.match(page, /href="\/"/);
});

test("Météo est sélectionné par défaut et Aviation reste indépendant", () => {
  assert.match(page, /useState<"weather" \| "aviation">\("weather"\)/);
  assert.match(page, /tab === "weather" \? <div className=\{styles\.content\}/);
  assert.match(page, />METAR TAF<\/button>/);
  assert.doesNotMatch(page, />Aviation<\/button>/);
});

test("le header aligne le retour et les onglets sans titre redondant", () => {
  assert.match(page, /<header><Link[^>]+><ArrowLeft \/><\/Link><div className=\{styles\.tabs\}/);
  assert.doesNotMatch(page, /<h1>Météo<\/h1>/);
  assert.match(page, /role="tab" aria-selected=\{tab === "weather"\}/);
  assert.match(page, /role="tab" aria-selected=\{tab === "aviation"\}/);
});

test("le header conserve un espacement discret avant les contenus des deux onglets", () => {
  const styles = readFileSync(new URL("../weather/weather.module.css", import.meta.url), "utf8");
  assert.match(styles, /\.screen > header \{[^}]*margin-bottom: 9px/);
  assert.match(page, /\{tab === "weather" \? <div className=\{styles\.content\}/);
  assert.match(page, /: <div className=\{styles\.content\}><AviationAirportPicker/);
});

test("les états vides météo, METAR et TAF sont prévus sans valeurs exemples", () => {
  assert.match(page, /t\("noWeatherLocation"\)/);
  assert.match(page, /t\("noAerodrome"\)/);
  assert.match(page, /t\("noMetar"\)/);
  assert.match(page, /t\("noTaf"\)/);
  assert.doesNotMatch(page, /LFQO|Lille|06:12|21:48/);
});

test("jour et heure ont des contrôles indépendants et une carte météo unique", () => {
  assert.match(weatherContext, /setSelectedDay/);
  assert.match(weatherContext, /setSelectedTime/);
  assert.match(page, /<Stepper label=\{t\("day"\)\}/);
  assert.match(page, /<Stepper label=\{t\("flightTime"\)\}/);
  assert.match(page, /<SelectedWeatherCard freshness=\{preferences\.freshness\} slot=\{preferences\.selectedPoint\}/);
  assert.doesNotMatch(page, /Heure par heure/);
});

test("la page consomme le service normalisé sans appeler Open-Meteo", () => {
  assert.match(weatherContext, /startHourlyForecastRuntime/);
  assert.match(readFileSync(new URL("./weather/hourlyForecastRuntime.ts", import.meta.url), "utf8"), /loadHourlyWeatherForecast/);
  assert.match(page, /WeatherHourlyPoint/);
  assert.doesNotMatch(page, /open-meteo\.com/);
});

test("le lieu, le chargement et l'erreur météo sont interactifs", () => {
  assert.match(weatherContext, /loadFavoriteWeatherPlaces/);
  assert.match(page, /preferences\.setFavoriteWeatherLocationId/);
  assert.match(page, /aria-pressed=\{favorite\.id === preferences\.favoriteWeatherLocationId\}/);
  assert.match(page, /t\("forecastLoading"\)/);
  assert.match(page, /t\("forecastUnavailable"\)/);
  assert.match(page, /t\("retry"\)/);
});

test("favoris et modèles utilisent des chips reliées au contexte global", () => {
  assert.match(page, /useWeatherPreferences/);
  assert.match(page, /preferences\.setWeatherModel/);
  assert.doesNotMatch(page, /<select/);
});

test("la navigation horaire traverse les frontières de journée", () => {
  assert.match(weatherContext, /offset > 0 \? adjacentTimes\[0\] : adjacentTimes\.at\(-1\)/);
  assert.match(weatherContext, /setSelectedDay\(adjacentDay\)/);
  assert.match(page, /previousTimeDisabled/);
  assert.match(page, /nextTimeDisabled/);
});

test("la grande carte utilise une hiérarchie unique sans encadrés internes", () => {
  assert.match(page, /WEATHER_LABELS\[slot\.weatherCode\]/);
  assert.match(page, /styles\.windFocus/);
  assert.match(page, /styles\.weatherSecondary/);
  assert.match(page, /t\("humidity"\)/);
  assert.match(page, /t\("precipitation"\)/);
  assert.match(page, /t\("cloudCover"\)/);
  assert.match(page, /t\("visibility"\)/);
  assert.doesNotMatch(page, /const details =/);
});

test("chaque état WMO normalisé possède une icône et un libellé dédiés", () => {
  assert.match(page, /<WeatherIcon code=\{slot\.weatherCode\}/);
  assert.match(page, /WEATHER_LABELS\[slot\.weatherCode\]/);
});

test("la consultation temporelle revient au créneau courant à l'entrée et à la sortie", () => {
  assert.match(page, /preferences\.resetToCurrent\(\)/);
  assert.match(page, /return preferences\.resetToCurrent/);
});
