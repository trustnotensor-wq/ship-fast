import { createFileRoute } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { GalleryPage } from '@/features/gallery/components/GalleryPage'

export const Route = createFileRoute('/gallery')({
  head: () => marketingHead('/gallery', 'Gallery — Ship Fast'),
  component: GalleryPage,
})
