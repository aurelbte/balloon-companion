import { useClock } from "../hooks/useClock";
import { useLanguage } from "../contexts/LanguageContext";
import type { FlightDossierWeather } from "../lib/flightDossierWeather";

export default function FlightDossierWeatherSummary({ data }: { data: FlightDossierWeather }) {
  const { phase: t, label, bulletin, formats, coverage } = useLanguage();
  const { clock } = useClock();
  return <details>
    <summary>{t("weatherDossier")} · {data.weatherModel}</summary>
    <p>{data.window.startAt} → {data.window.endAt} (UTC)</p>
    {(["departure", "landing"] as const).map((location) => <section key={location}>
      <strong>{location === "departure" ? t("start") : t("landingExpected")}</strong>
      {(["metar", "taf"] as const).map((product) => {
        const item = data.aviation[location][product];
        const weather = item.result.data;
        return <div key={product}>
          <p>{product.toUpperCase()} · {item.station ? `${item.station.icao} · ${item.station.name} · ${item.station.distanceKm.toFixed(1)} km (${item.station.latitude}, ${item.station.longitude})` : t("noStation")} · {item.status}</p>
          <p>{weather ? (product === "metar" ? weather.metarRaw : weather.tafRaw) ?? t("noMessage") : coverage(item.result.error?.message ?? "")}</p>
          {item.freshness && <p>{bulletin(item.freshness.label)}</p>}
          {weather && <p>{t("issuedAt")} {(product === "metar" ? weather.metarIssuedAt : weather.tafIssuedAt) ?? t("dateUnavailable")} · {t("fetchedAt")} {weather.sourceUpdatedAt}</p>}
        </div>;
      })}
    </section>)}
    {([data.altitudeWind, data.landingGroundWind] as const).map((series, index) => <section key={index}>
      <strong>{index === 0 ? t("departureWind") : t("landingWind")} · {series.status}</strong>
      <p>{t(formats.one(series.points.length) ? "timesOne" : "timesOther", { count: series.points.length })} · {t("fetchedAt")} {series.fetchedAt ? clock(series.fetchedAt) : t("lowerUnavailable")}</p>
      {series.missingHours.length > 0 && <p>{t("missingHours")} {series.missingHours.join(", ")}</p>}
      {series.error && <p>{label(series.error)}</p>}
    </section>)}
    {data.altitudeWind.points.filter((point) => point.rejectedLevels.length > 0).map((point) => <p key={point.validAt}>{point.validAt} · {t("missingLevels")} {point.rejectedLevels.map((level) => `${level.sourceLevel} (${level.reason})`).join(", ")}</p>)}
    {data.landingGroundWind.points.filter((point) => point.unavailableFields.length > 0).map((point) => <p key={point.validAt}>{point.validAt} · {t("missingGround")} {point.unavailableFields.join(", ")}</p>)}
    {data.notices.map((notice) => <p key={notice}>{label(notice)}</p>)}
  </details>;
}
