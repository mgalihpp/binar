import { useEffect, useState } from "react"
import { computeBubbleLayout, type BubbleLayout, type BubbleLayoutInput } from "./bubbleLayout.ts"

interface Job {
  readonly input: BubbleLayoutInput
  readonly done: (layout: BubbleLayout) => void
}

const jobs = new Map<number, Job>()
let worker: Worker | null = null
let canUseWorker = true
let nextId = 0

const getWorker = (): Worker | null => {
  if (worker !== null || !canUseWorker) return worker
  try {
    // Fungsi perhitungan mandiri, sehingga worker tidak memerlukan bundel tambahan.
    const source = `const compute = (${computeBubbleLayout.toString()}); self.onmessage = ({data}) => {
      try { self.postMessage({id: data.id, layout: compute(data.input)}); }
      catch { self.postMessage({id: data.id, failed: true}); }
    };`
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
    try { worker = new Worker(url) } finally { URL.revokeObjectURL(url) }
    worker.onmessage = ({ data }: MessageEvent<{ id: number; layout?: BubbleLayout; failed?: boolean }>) => {
      const job = jobs.get(data.id)
      if (job === undefined) return
      jobs.delete(data.id)
      job.done(data.layout ?? computeBubbleLayout(job.input))
    }
    worker.onerror = () => {
      worker?.terminate()
      worker = null
      canUseWorker = false
      for (const [id, job] of jobs) {
        jobs.delete(id)
        setTimeout(() => job.done(computeBubbleLayout(job.input)), 0)
      }
    }
  } catch {
    canUseWorker = false
  }
  return worker
}

const requestLayout = (input: BubbleLayoutInput, done: Job["done"]): (() => void) => {
  const id = ++nextId
  // Gabungkan perubahan ukuran yang datang berdekatan sebelum menghitung ulang.
  const timer = setTimeout(() => {
    const active = getWorker()
    if (active === null) {
      done(computeBubbleLayout(input))
      return
    }
    jobs.set(id, { input, done })
    active.postMessage({ id, input })
  }, 40)
  return () => {
    clearTimeout(timer)
    jobs.delete(id)
  }
}

const EMPTY: BubbleLayout = { circles: [], height: 160 }

export const useBubbleLayout = (input: BubbleLayoutInput): BubbleLayout => {
  const [result, setResult] = useState<{ input: BubbleLayoutInput; layout: BubbleLayout } | null>(null)
  useEffect(() => requestLayout(input, (layout) => setResult({ input, layout })), [input])
  // Pertahankan posisi lama selama ukuran dan jumlah bubble masih cocok.
  return result !== null && result.input.width === input.width && result.input.weights.length === input.weights.length
    ? result.layout
    : EMPTY
}
