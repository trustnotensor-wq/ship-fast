import { Trash2, TriangleAlert } from 'lucide-react'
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

type DeleteSessionConfirmationDialogProps = {
  open: boolean
  isDeleting: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

export const DeleteSessionConfirmationDialog = ({
  open,
  isDeleting,
  onOpenChange,
  onConfirm,
}: DeleteSessionConfirmationDialogProps) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent className="border-white/12 bg-[#0c1018]/96 p-5 text-white shadow-[0_28px_90px_rgba(0,0,0,0.58)] backdrop-blur-xl">
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-rose-500/15 text-rose-300">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </AlertDialogMedia>
        <AlertDialogTitle>Delete this generation?</AlertDialogTitle>
        <AlertDialogDescription className="text-white/58">
          Admin action. The session and its entire generation graph (modules,
          previews, exports, deployments, thumbnails) will be permanently
          removed. This cannot be undone.
        </AlertDialogDescription>
      </AlertDialogHeader>

      <AlertDialogFooter className="border-white/10 bg-white/[0.025]">
        <AlertDialogCancel disabled={isDeleting}>
          Keep generation
        </AlertDialogCancel>
        <AlertDialogAction
          disabled={isDeleting}
          onClick={onConfirm}
          className="bg-rose-500 text-white hover:bg-rose-400"
        >
          <Trash2
            className={isDeleting ? 'animate-pulse' : undefined}
            aria-hidden="true"
          />
          {isDeleting ? 'Deleting…' : 'Delete generation'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
)
