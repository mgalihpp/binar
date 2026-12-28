import type { PoolAssessment } from "../../domain/Assessment.ts"
import { percent } from "../../report/format.ts"
import { say, tell } from "../../report/language.ts"
import { kindLabel, stepName } from "../../report/summary.ts"
import type { SelectPool } from "./data.ts"
import { FeeBadge, PoolName, StepBadge, TokenIcon } from "./parts.tsx"
import { type CSSProperties, useState } from "react"
import { HEAT_KEYS, HEAT_METRICS, heatColor, type HeatMetric, rankHeatmap } from "./heatmap.ts"
import { Choice, Menu } from "./Menu.tsx"

export const PoolHeatmap = ({ pools, loading, onSelect }: { pools: ReadonlyArray<PoolAssessment>; loading: boolean; onSelect: SelectPool }) => {
  const [metric, setMetric] = useState<HeatMetric>("apr")
  const [limit, setLimit] = useState(12)
  const entries = rankHeatmap(pools, metric)
  const selected = HEAT_METRICS[metric]
  return (
    <section className="pool-heatmap" aria-busy={loading} aria-label="Heatmap">
      <header className="heatmap-head">
        <div><h2>Heatmap</h2><p>{metric === "apr" ? say("Estimasi Fee/TVL 24 jam × 365, tanpa bunga majemuk atau perubahan harga.", "Estimated 24h fee/TVL × 365, excluding compounding and price changes.") : say("Diurutkan berdasarkan metrik yang dipilih.", "Ranked by the selected metric.")}</p></div>
        <div className="heatmap-actions">
          <div className="heatmap-legend" title={say("Warna berdasarkan nilai relatif pool yang tampil", "Colors reflect relative values among displayed pools")}><span>{say("Rendah", "Low")}</span><i /><span>{say("Tinggi", "High")}</span></div>
          <Menu className="heatmap-menu" label={say("Metrik heatmap", "Heatmap metric")} selected={metric} onChoose={(next) => { setMetric(next); setLimit(12) }}
            options={HEAT_KEYS.map((key) => ({ key, content: <Choice isActive={metric === key}><span>{tell(HEAT_METRICS[key].label)}</span></Choice> }))}>
            <span>{tell(selected.label)}</span>
          </Menu>
        </div>
      </header>
      <div className="heatmap-grid">
        {loading ? Array.from({ length: 12 }, (_, i) => <span key={i} className="heatmap-tile heatmap-bone" aria-hidden="true"><i /><i /><i /></span>) : entries.slice(0, limit).map(({ assessment, value, strength }) => {
          const { pool } = assessment
          return (
            <button key={pool.address} type="button" className="heatmap-tile"
              style={{ "--heat": heatColor(strength) } as CSSProperties}
              onClick={() => onSelect(assessment)} aria-label={`${pool.name}, ${kindLabel(pool)}, ${stepName(pool)} ${pool.step}, ${say("Fee", "Fee")} ${percent(pool.baseFeePct)}, ${tell(selected.label)} ${value === null ? "n/a" : selected.format(value)}`}>
              <span className="heatmap-title">
                <span className="heatmap-icon"><TokenIcon token={pool.base} /></span>
                <PoolName pool={pool} />
              </span>
              <strong>{value === null ? "n/a" : selected.format(value)}</strong>
              <span className="heatmap-badges"><StepBadge pool={pool} /><FeeBadge pool={pool} /></span>
            </button>
          )
        })}
        {!loading ? Array.from({ length: Math.max(0, 12 - entries.length) }, (_, i) => <span key={`empty-${i}`} className="heatmap-tile heatmap-placeholder" aria-hidden="true" />) : null}
      </div>
      <div className="heatmap-more">
        {loading ? <span className="heatmap-more-bone heatmap-bone" aria-hidden="true" /> : entries.length > limit ? (
          <button type="button" className="button" onClick={() => setLimit((current) => current + 12)}>{say("Tampilkan lagi", "Show more")}</button>
        ) : null}
      </div>
    </section>
  )
}
