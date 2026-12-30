import { useRef } from 'react'

import {
  useDeterministicSiteMount,
  type DeterministicGenerationPacing,
} from '@/features/generation/hooks/useDeterministicSiteMount'

export function DeterministicSitePreview({
  pacing,
  onReady,
}: {
  pacing: DeterministicGenerationPacing | null
  onReady: () => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  useDeterministicSiteMount(hostRef, pacing, onReady)
  return <div ref={hostRef} data-flyout-root className="size-full" />
}
