export interface DeployTutorialParticle {
  id: number
  burstX: number
  burstY: number
  curveX: number
  curveY: number
  delayMs: number
  durationMs: number
  sizePx: number
  color: string
  rotationDeg: number
}

const COLORS = ['#f8fafc', '#f97316', '#fb7185', '#facc15'] as const

export const createDeployTutorialParticles = (): DeployTutorialParticle[] =>
  Array.from({ length: 18 }, (_, index) => {
    const angle = (index / 18) * Math.PI * 2
    const radius = 34 + (index % 5) * 9

    return {
      id: index,
      burstX: Math.round(Math.cos(angle) * radius),
      burstY: Math.round(Math.sin(angle) * radius),
      curveX: Math.round(
        Math.cos(angle - Math.PI / 3) * (54 + (index % 4) * 12),
      ),
      curveY: -72 - (index % 6) * 11,
      delayMs: index * 18,
      durationMs: 1_150 + (index % 5) * 90,
      sizePx: 3 + (index % 6),
      color: COLORS[index % COLORS.length],
      rotationDeg: 120 + index * 37,
    }
  })
