import { Archive, CreditCard, RefreshCw, TriangleAlert } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

type RegenerateConfirmationDialogProps = {
  open: boolean
  isRegenerating: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

export const RegenerateConfirmationDialog = ({
  open,
  isRegenerating,
  onOpenChange,
  onConfirm,
}: RegenerateConfirmationDialogProps) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent className="border-white/12 bg-[#0c1018]/96 p-5 text-white shadow-[0_28px_90px_rgba(0,0,0,0.58)] backdrop-blur-xl">
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-amber-300/12 text-amber-200">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </AlertDialogMedia>
        <AlertDialogTitle>Start a fresh rebuild?</AlertDialogTitle>
        <AlertDialogDescription className="text-white/58">
          Ship Fast will generate a completely new site from the original brief.
        </AlertDialogDescription>
      </AlertDialogHeader>

      <div className="grid gap-2 rounded-xl border border-white/10 bg-white/[0.035] p-3 text-xs text-white/68">
        <div className="flex items-start gap-2">
          <CreditCard className="mt-0.5 size-3.5 shrink-0 text-cyan-200" />
          <span>
            <strong className="font-medium text-white/90">
              Uses 1 credit.
            </strong>{' '}
            A new generation starts immediately.
          </span>
        </div>
        <div className="flex items-start gap-2">
          <Archive className="mt-0.5 size-3.5 shrink-0 text-amber-200" />
          <span>
            <strong className="font-medium text-white/90">
              Current edits do not carry over.
            </strong>{' '}
            This version remains available separately.
          </span>
        </div>
      </div>

      <AlertDialogFooter className="border-white/10 bg-white/[0.025] sm:flex-wrap">
        <AlertDialogCancel disabled={isRegenerating}>
          Keep current site
        </AlertDialogCancel>
        <AlertDialogAction
          disabled={isRegenerating}
          onClick={onConfirm}
          className="bg-cyan-200 text-slate-950 hover:bg-cyan-100"
        >
          <RefreshCw
            className={isRegenerating ? 'animate-spin' : undefined}
            aria-hidden="true"
          />
          Use 1 credit & rebuild
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
)
