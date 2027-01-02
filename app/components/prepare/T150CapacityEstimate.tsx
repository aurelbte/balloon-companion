"use client";

import { useMassPresentation } from "../../hooks/useMassPresentation";
import { useLanguage } from "../../contexts/LanguageContext";
import { useId } from "react";
import type { BalloonWeights } from "../../lib/balloons";
import type { LoadCalculationInput } from "../../lib/loadPerformance/types";
import { estimateUltramagicRemainingCapacity } from "../../lib/t150CapacityEstimate";


export default function T150CapacityEstimate({ input, weights }: { input: LoadCalculationInput; weights: BalloonWeights }) {
  const { phase: t } = useLanguage();
  const { mass, loadCopy } = useMassPresentation();
  const kg = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? t("notAvailable") : mass(value);
  const id = useId();
  const estimate = estimateUltramagicRemainingCapacity(input, weights);
  if (!estimate) return null;
  return <section aria-labelledby={`${id}-title`} className="mt-4 space-y-3 border-t pt-3">
    <h3 id={`${id}-title`} className="font-semibold">{estimate.model || "Ultramagic"} · {t("estimate")}</h3>
    <p role="status" className="text-lg font-semibold">{kg(estimate.remainingKg)} · {t("notVerified")}</p>
    {estimate.remainingKg !== null && <p className="text-xs">{estimate.remainingKg < 0 ? t("overload") : t("estimated")} · {t("limit")} {estimate.limitingConstraint && loadCopy(estimate.limitingConstraint)}.</p>}
    <p className="text-xs">{t("estimateHelp")}</p>
    <p className="text-xs font-semibold">{t("notCertified")}</p>
    <ul className="list-disc space-y-1 pl-4 text-xs">{estimate.warnings.map(warning => <li key={warning}>{loadCopy(warning)}</li>)}</ul>
    {estimate.issues.length > 0 && <ul className="list-disc space-y-1 pl-4 text-xs">{estimate.issues.map(issue => <li key={issue}>{loadCopy(issue)}</li>)}</ul>}
    <details className="text-xs">
      <summary className="flex min-h-11 cursor-pointer items-center">{t("ultramagicChecks")}</summary>
      <dl className="space-y-1">
        {[[t("lift"), estimate.theoreticalLiftKg], [t("envelope"), weights.envelopeKg], [t("basket"), weights.basketKg], [t("burner"), weights.burnerKg], ...weights.fullCylinders.map((cylinder, index) => [t("fuel", { label: cylinder.label || t("cylinder", { number: index + 1 }) }), cylinder.fullWeightKg]), [t("equippedFuel"), input.balloonEquipmentWeightKg], [t("pilotPassengers"), input.occupantsWeightKg], [t("massUsed"), estimate.actualTotalMassKg], [t("profileMtom"), input.applicableMtowKg], [t("minimumTom"), estimate.minimumTomKg]].map(([label, value], index) => <div key={index} className="flex flex-wrap justify-between gap-x-3"><dt>{label}</dt><dd>{kg(value as number | null | undefined)}</dd></div>)}
        {estimate.headrooms.map(row => <div key={row.label} className="flex flex-wrap justify-between gap-x-3"><dt>{t("difference")} · {loadCopy(row.label)}</dt><dd>{kg(row.remainingKg)}</dd></div>)}
      </dl>
      <p className="mt-2">{t("t150Notice")}</p>
    </details>
  </section>;
}
