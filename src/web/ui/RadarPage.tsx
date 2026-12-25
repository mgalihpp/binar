import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { RadarHit, RadarResult, SignalKind } from "../../domain/Radar.ts"
import { age, compact, percent, usd } from "../../report/format.ts"
import { stepLabel } from "../../report/summary.ts"
import type { Remote } from "./data.ts"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { Bone, Facts, Notice, PageHead, PoolIcons, PoolName, toneOf, VerdictBadge } from "./parts.tsx"
import { type Words, words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"

const SIGNALS: Record<SignalKind, Words> = {
  "volume-spike": words("Volume melonjak", "Volume spike"),
  "lp-rush": words("Ramai buka LP", "LP rush"),
  "new-pool": words("Pool baru ramai", "Busy new pool")
}

const factLabels = () => [say("Volume 30 menit", "Volume 30m"), say("Posisi LP baru", "New LP positions"), say("Trader", "Traders"), say("Setoran bersih", "Net deposits"), say("Fee/TVL 30 menit", "Fee/TVL 30m"), "TVL", say("Skor", "Score")]

const HitCard = ({ hit: { assessment, pulse, signals }, now, onSelect }: { hit: RadarHit; now: number; onSelect: () => void }) => {
  const { pool, score, verdict } = assessment
  return (
    <li>
      <button type="button" className="hit" onClick={onSelect}>
        <span className="who">
          <PoolIcons pool={pool} />
          <span className="stack"><PoolName pool={pool} /><span className="sub">{stepLabel(pool)}{say(`, umur ${age(pool.createdAt, now)}`, `, ${age(pool.createdAt, now)} old`)}</span></span>
          <VerdictBadge verdict={verdict} />
        </span>
        <span className="signals">
          {signals.map(({ kind, ratio }) => (
            <span key={kind} className={`signal ${kind}`}>{tell(SIGNALS[kind])}{ratio === null ? null : <b>{ratio.toFixed(1)}x</b>}</span>
          ))}
        </span>
        <Facts
          items={[
            [say("Volume 30 menit", "Volume 30m"), usd(pulse.volume)],
            [say("Posisi LP baru", "New LP positions"), compact(pulse.positionsCreated)],
            [say("Trader", "Traders"), compact(pulse.uniqueTraders)],
            [say("Setoran bersih", "Net deposits"), usd(pulse.netDeposits), toneOf(pulse.netDeposits)],
            [say("Fee/TVL 30 menit", "Fee/TVL 30m"), percent(pulse.feeTvlPct)],
            ["TVL", usd(pool.tvl)],
            [say("Skor", "Score"), score.toFixed(0)]
          ]}
        />
      </button>
    </li>
  )
}

const HitSkeleton = () => (
  <li aria-hidden="true">
    <div className="hit">
      <span className="who">
        <span className="pool-icons"><i className="token-icon bone" /><i className="token-icon bone" /></span>
        <span className="stack"><b className="name"><Bone>TOKEN/SOL</Bone></b><span className="sub"><Bone>{say("Bin 100, umur 2 jam", "Bin 100, 2 hours old")}</Bone></span></span>
        <span className="badge bone">{say("Pantau dulu", "Watch first")}</span>
      </span>
      <span className="signals"><span className="signal bone">{say("Volume melonjak 4.2x", "Volume spike 4.2x")}</span></span>
      <Facts items={factLabels().map((label) => [label, <Bone>$23.4K</Bone>])} />
    </div>
  </li>
)

export const RadarPage = ({ onSelect, remote }: { remote: Remote<RadarResult>; onSelect: (assessment: PoolAssessment) => void }) => {
  const { data, error, isLoading, reload } = remote
  const isFirstLoad = data === null && error === null
  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Radar">
        {data === null
          ? say("Memeriksa 30 menit terakhir", "Checking the last 30 minutes")
          : say(`${data.hits.length} dari ${data.scanned} pool sedang lebih ramai dari biasanya`, `${data.hits.length} of ${data.scanned} pools are busier than usual`)}
      </PageHead>
      {error === null ? null : <Notice isFloating={data !== null} onRetry={reload}>{tell(error)}{data === null ? null : ` ${say("Menampilkan data terakhir.", "Showing the last data.")}`}</Notice>}
      {data?.hits.length === 0
        ? <Notice>{say("Belum ada lonjakan.", "No spikes right now.")}</Notice>
        : null}
      <ul className="hits" aria-busy={isFirstLoad}>
        {isFirstLoad ? Array.from({ length: 6 }, (_, i) => <HitSkeleton key={i} />) : null}
        {data?.hits.map((hit) => (
          <HitCard key={hit.assessment.pool.address} hit={hit} now={data.generatedAt} onSelect={() => onSelect(hit.assessment)} />
        ))}
      </ul>
    </>
  )
}
