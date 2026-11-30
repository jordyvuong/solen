import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog'
import { ShieldAlert } from 'lucide-react'
import { FileIcon } from '#components/project-files'
import { refusalText, type Refusal } from '#lib/files'

/**
 * Files that did not go in, each with its reason and what to do: a dialog, not a
 * toast, so the person reads it and knows which files to handle another way.
 */
export function UploadRefusals({
  refusals,
  sent,
  maxFileBytes,
  onClose,
}: {
  refusals: Refusal[]
  /** How many files of the same drop did go in. */
  sent: number
  maxFileBytes: number | undefined
  onClose: () => void
}) {
  const one = refusals.length === 1
  return (
    <AlertDialog open={refusals.length > 0} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert aria-hidden className="size-5 text-destructive-soft" />
            {one
              ? `« ${refusals[0]!.name} » n’a pas été déposé`
              : `${refusals.length} fichiers n’ont pas été déposés`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {sent > 0
              ? `${sent === 1 ? '1 autre fichier a bien été déposé' : `${sent} autres fichiers ont bien été déposés`}. `
              : ''}
            {one ? 'Voici pourquoi.' : 'Voici pourquoi, fichier par fichier.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul
          aria-label="Fichiers refusés"
          className="flex max-h-80 flex-col divide-y overflow-y-auto rounded-lg border"
        >
          {refusals.map((refusal, index) => {
            const text = refusalText(refusal, maxFileBytes)
            return (
              <li key={`${refusal.name}-${index}`} className="flex gap-3 px-3 py-2.5">
                <FileIcon file={{ name: refusal.name, contentType: '' }} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{refusal.name}</div>
                  <div className="text-[13px] font-medium text-destructive-soft">{text.reason}</div>
                  <p className="mt-0.5 text-[13px] leading-normal text-muted-foreground">
                    {text.help}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
        <AlertDialogFooter>
          <AlertDialogAction onClick={onClose}>Compris</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
