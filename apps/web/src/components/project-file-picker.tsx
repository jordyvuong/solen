import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@repo/ui/components/command'
import { useQuery } from '@tanstack/react-query'
import { Command as CommandPrimitive } from 'cmdk'
import { ArrowDown, ArrowUp, CornerDownLeft, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { FileBadge } from '#components/project-files'
import { ago, filesQuery, fileWhere, formatSize, type ProjectFile } from '#lib/files'

/**
 * The project's files, searchable, to pick one (mockup "Preuve"): one surface,
 * the search on top, recent files first with their type, where they are, when
 * and how big; ↑ ↓ to move, ↵ to take. A footer can be given (a drop button).
 */
export function ProjectFilePicker({
  projectId,
  exclude = [],
  onPick,
  footer,
}: {
  projectId: string
  exclude?: string[]
  onPick: (file: ProjectFile) => void
  footer?: ReactNode
}) {
  const { data: tree } = useQuery(filesQuery(projectId))
  const taken = new Set(exclude)
  const files = (tree?.files ?? [])
    .filter((file) => !taken.has(file.id))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return (
    <Command className="rounded-none bg-transparent p-0">
      <div className="flex h-11 items-center gap-2.5 border-b px-3.5 text-muted-foreground">
        <Search aria-hidden className="size-4 flex-none text-subtle" />
        <CommandPrimitive.Input
          autoFocus
          placeholder="Chercher dans les fichiers du projet"
          className="h-full flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-subtle"
        />
      </div>
      <CommandList className="max-h-72 p-1.5">
        <CommandEmpty className="px-3 py-6 text-center text-[13px] text-muted-foreground">
          {tree && tree.files.length === 0
            ? 'Le projet n’a encore aucun fichier.'
            : 'Aucun fichier ne correspond.'}
        </CommandEmpty>
        {files.length > 0 ? (
          <CommandGroup
            heading="Récents"
            className="p-0 **:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-1.5 **:[[cmdk-group-heading]]:text-[11px] **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:tracking-[0.06em] **:[[cmdk-group-heading]]:text-subtle **:[[cmdk-group-heading]]:uppercase"
          >
            {files.map((file) => {
              const where = fileWhere(tree?.folders ?? [], file.folderId)
              return (
                <CommandItem
                  key={file.id}
                  value={`${file.name} ${where} ${file.id}`}
                  onSelect={() => onPick(file)}
                  className="gap-3 rounded-[9px] px-2.5 py-2"
                >
                  <FileBadge file={file} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{file.name}</span>
                    <span className="num mt-0.5 block truncate text-xs text-muted-foreground">
                      {where} · {ago(file.updatedAt)} · {formatSize(file.size)}
                    </span>
                  </span>
                  {/* A shortcut slot: shadcn then drops the item's check mark, and the key sits
                      at the right edge, centred, on the active line only. */}
                  <CommandShortcut
                    aria-hidden
                    className="invisible flex size-[18px] items-center justify-center self-center rounded-[5px] bg-foreground/8 tracking-normal text-foreground-2 group-data-[selected=true]/command-item:visible"
                  >
                    <CornerDownLeft className="size-3" />
                  </CommandShortcut>
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null}
      </CommandList>
      {footer ? (
        <div className="flex items-center gap-2.5 border-t bg-background/50 py-2 pr-3.5 pl-2">
          {footer}
        </div>
      ) : null}
    </Command>
  )
}

/**
 * "↑ ↓  ↵ ajouter": the keys of the list, for the footer. Drawn as icons: the
 * arrow characters sit high in Inter and look off-centre in their box.
 */
export function PickerKeys({ action }: { action: string }) {
  const key =
    'flex size-[18px] items-center justify-center rounded-[5px] bg-foreground/8 text-foreground-2 [&_svg]:size-3'
  return (
    <span aria-hidden className="ml-auto flex items-center gap-2.5 text-xs text-muted-foreground">
      <span className="flex gap-1">
        <kbd className={key}>
          <ArrowUp />
        </kbd>
        <kbd className={key}>
          <ArrowDown />
        </kbd>
      </span>
      <span className="flex items-center gap-1">
        <kbd className={key}>
          <CornerDownLeft />
        </kbd>{' '}
        {action}
      </span>
    </span>
  )
}
