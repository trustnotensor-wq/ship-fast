import { Skeleton } from '@/components/ui/skeleton'

/** Loading state that mirrors the panel's real layout to avoid a jump on load. */
export const AdminMaintenanceSkeleton = () => (
  <div className="space-y-8">
    <div className="space-y-2">
      <Skeleton className="h-7 w-44" />
      <Skeleton className="h-4 w-80" />
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((index) => (
        <Skeleton key={index} className="h-[92px] rounded-xl" />
      ))}
    </div>
    <Skeleton className="h-44 rounded-xl" />
    <Skeleton className="h-72 rounded-xl" />
  </div>
)
