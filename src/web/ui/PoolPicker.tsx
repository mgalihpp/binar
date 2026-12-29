import type { PoolAssessment } from "../../domain/Assessment.ts"
import { say } from "../../report/language.ts"
import { Menu } from "./Menu.tsx"
import { Bone, FeeBadge, FeesBadge, PoolIcons, PoolName, StepBadge, TvlBadge, VerdictBadge, VolumeBadge } from "./parts.tsx"
import { WatchButton } from "./WatchButton.tsx"

const PoolLine = ({ assessment: { pool, score, verdict } }: { assessment: PoolAssessment }) => (
  <>
    <span className="who">
      <PoolIcons pool={pool} />
      <span className="stack"><PoolName pool={pool} /><span className="sub"><StepBadge pool={pool} /><FeeBadge pool={pool} /><TvlBadge pool={pool} /><VolumeBadge pool={pool} /><FeesBadge pool={pool} /></span></span>
    </span>
    <VerdictBadge verdict={verdict} />
    <b className="num">{score.toFixed(0)}</b>
  </>
)

interface PoolPickerProps {
  readonly pools: ReadonlyArray<PoolAssessment>
  readonly selected: PoolAssessment | undefined
  readonly onChoose: (pool: string) => void
}

/** Pemilih pool token ini. */
export const PoolPicker = ({ onChoose, pools, selected }: PoolPickerProps) =>
  selected === undefined
    ? (
      <div className="menu pool-picker" aria-hidden="true">
        <span className="menu-trigger">
          <span className="who">
            <span className="pool-icons"><i className="token-icon bone" /><i className="token-icon bone" /></span>
            <span className="stack"><b className="name"><Bone>TOKEN/SOL</Bone></b><span className="sub"><Bone>Bin 100, fee 2.00%</Bone></span></span>
          </span>
        </span>
      </div>
    )
    : (
      <Menu
        className="pool-picker"
        label={say("Pilih pool", "Choose pool")}
        options={pools.map((assessment) => ({
          key: assessment.pool.address,
          content: <PoolLine assessment={assessment} />,
          aside: <WatchButton pool={assessment.pool} />
        }))}
        selected={selected.pool.address}
        onChoose={onChoose}
      >
        <PoolLine assessment={selected} />
      </Menu>
    )
