import type { SVGProps } from 'react'

// Filled icons from the Main mockup (DESIGN.md: filled icons, 18 px in menus).
// Generic outline icons (close, chevrons, check) come from lucide-react.

type IconProps = SVGProps<SVGSVGElement>

function Icon({ children, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      {children}
    </svg>
  )
}

export const HomeIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M11.3 2.6a1 1 0 0 1 1.4 0l8 7a1 1 0 0 1 .3.8V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.6a1 1 0 0 1 .3-.8z" />
  </Icon>
)

export const FolderIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" />
  </Icon>
)

export const ApprovalIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fillRule="evenodd"
      d="M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2zm-1 13.4 5.2-5.2-1.4-1.4-3.8 3.8-1.8-1.8-1.4 1.4z"
    />
  </Icon>
)

export const DocumentIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fillRule="evenodd"
      d="M6 2h8l6 6v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm2 11v2h8v-2zm0 4v2h6v-2z"
    />
  </Icon>
)

export const CalendarIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fillRule="evenodd"
      d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2zM5 9v10h14V9z"
    />
  </Icon>
)

export const StorageIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 5.5C4 3.6 7.6 2 12 2s8 1.6 8 3.5S16.4 9 12 9 4 7.4 4 5.5z" />
    <path d="M4 8.6C5.6 10 8.6 11 12 11s6.4-1 8-2.4V12c0 1.9-3.6 3.5-8 3.5S4 13.9 4 12z" />
    <path d="M4 15.1c1.6 1.4 4.6 2.4 8 2.4s6.4-1 8-2.4v3.4C20 20.4 16.4 22 12 22s-8-1.6-8-3.5z" />
  </Icon>
)

export const BellIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 2a6 6 0 0 0-6 6c0 5.4-2.5 8-2.5 8h17S18 13.4 18 8a6 6 0 0 0-6-6z" />
    <path d="M9.5 19a2.5 2.5 0 0 0 5 0z" />
  </Icon>
)

export const HelpIcon = (props: IconProps) => (
  <Icon fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.3" />
    <circle cx="12" cy="17" r=".6" fill="currentColor" />
  </Icon>
)

export const PersonIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="7.5" r="4.5" />
    <path d="M3.5 21a8.5 8.5 0 0 1 17 0z" />
  </Icon>
)

export const SidebarIcon = (props: IconProps) => (
  <Icon fill="none" stroke="currentColor" strokeWidth={2} {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
  </Icon>
)

export const SlackIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2" y="9" width="9" height="4" rx="2" fill="#38BDF8" />
    <rect x="13" y="11" width="9" height="4" rx="2" fill="#22C55E" />
    <rect x="9" y="2" width="4" height="9" rx="2" fill="#F43F5E" />
    <rect x="11" y="13" width="4" height="9" rx="2" fill="#EAB308" />
  </Icon>
)

export const GitHubIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="6" cy="5" r="3" />
    <circle cx="6" cy="19" r="3" />
    <circle cx="18" cy="8" r="3" />
    <path d="M5 7h2v10H5z" />
    <path d="M17 10h2c0 4.4-3.6 6-7 6H7v-2h5c2.6 0 5-1.1 5-4z" />
  </Icon>
)

export const PennylaneIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fill="#22C55E"
      fillRule="evenodd"
      d="M5 2h14a1 1 0 0 1 1 1v19l-3-2-2.5 2-2.5-2-2.5 2L7 20l-3 2V3a1 1 0 0 1 1-1zm3 5v2h8V7zm0 4v2h8v-2zm0 4v2h5v-2z"
    />
  </Icon>
)

export const ShieldIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" />
  </Icon>
)

export const GearIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fillRule="evenodd"
      d="M10.3 2h3.4l.6 2.6 1.6.9 2.5-.9 1.7 2.9-2 1.8v1.8l2 1.8-1.7 2.9-2.5-.9-1.6.9-.6 2.6h-3.4l-.6-2.6-1.6-.9-2.5.9-1.7-2.9 2-1.8v-1.8l-2-1.8 1.7-2.9 2.5.9 1.6-.9zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"
    />
  </Icon>
)

export const LayoutIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 4h16v6H4zM4 14h7v6H4zm9 0h7v6h-7z" />
  </Icon>
)

export const PeopleIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="9" cy="8" r="4" />
    <path d="M1.5 21a7.5 7.5 0 0 1 15 0z" />
    <circle cx="18" cy="9" r="3" />
    <path d="M17 14.2a6 6 0 0 1 5.5 6.8H18a9 9 0 0 0-1-6.8z" />
  </Icon>
)

export const TemplatesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 3h7v7H4zm9 0h7v7h-7zM4 14h7v7H4zm9 0h7v7h-7z" opacity=".9" />
  </Icon>
)

export const PlugIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 2v5H7v4a5 5 0 0 0 4 4.9V22h2v-6.1A5 5 0 0 0 17 11V7h-2V2h-2v5h-2V2z" />
  </Icon>
)

export const BackupIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-2.1-5L14 10h7V3l-2.6 2.6A9 9 0 0 0 12 3z" />
  </Icon>
)

// Outline pictograms of the settings mockup (empty states, devices).
const outline = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 } as const

export const GlobeIcon = (props: IconProps) => (
  <Icon {...outline} {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
  </Icon>
)

export const MonitorIcon = (props: IconProps) => (
  <Icon {...outline} {...props}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M8 20h8M12 16v4" />
  </Icon>
)

export const PhoneIcon = (props: IconProps) => (
  <Icon {...outline} {...props}>
    <rect x="6" y="2" width="12" height="20" rx="2" />
    <path d="M11 18h2" />
  </Icon>
)

export const TrashIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fillRule="evenodd"
      d="M9 2a1 1 0 0 0-1 1v1H4a1 1 0 0 0 0 2h16a1 1 0 1 0 0-2h-4V3a1 1 0 0 0-1-1zM5 8h14l-.9 12.1A2 2 0 0 1 16.1 22H7.9a2 2 0 0 1-2-1.9zm5 3a1 1 0 0 0-1 1v6a1 1 0 1 0 2 0v-6a1 1 0 0 0-1-1zm4 0a1 1 0 0 0-1 1v6a1 1 0 1 0 2 0v-6a1 1 0 0 0-1-1z"
    />
  </Icon>
)

// Colored illustrations of empty states (CreationFin mockup), 22 px.

export const TasksDoneIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fill="var(--success)"
      fillRule="evenodd"
      d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm-1.2-6.2 6-6-1.4-1.4-4.6 4.6-2.2-2.2-1.4 1.4z"
    />
  </Icon>
)

export const FilesFolderIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fill="#38BDF8"
      d="M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"
    />
    <path fill="#7DD3FC" d="M2 9h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" />
  </Icon>
)

// Project modules (Tâches mockup, project sub-menu): one colour each (index.css, --module-*).

export const OverviewIcon = (props: IconProps) => (
  <Icon {...props}>
    <path fill="var(--module-overview)" d="M11 2.05A10 10 0 1 0 21.95 13H11z" />
    <path fill="#FDBA74" d="M13 2.05V11h8.95A10 10 0 0 0 13 2.05z" />
  </Icon>
)

export const PhasesIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle
      cx="12"
      cy="12"
      r="8.5"
      fill="none"
      stroke="var(--module-phases)"
      strokeWidth="3"
      strokeDasharray="4 3"
    />
  </Icon>
)

export const SpecIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fill="var(--module-spec)"
      fillRule="evenodd"
      d="M6 2h8l6 6v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm2 11v2h8v-2zm0 4v2h6v-2z"
    />
  </Icon>
)

export const MinutesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path
      fill="var(--module-minutes)"
      d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"
    />
    <path fill="#DDD6FE" d="M7 8h10v2H7zm0 4h6v2H7z" />
  </Icon>
)

export const BudgetIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="9" cy="9" r="7" fill="var(--module-budget)" />
    <circle cx="15" cy="15" r="7" fill="#FDE047" stroke="var(--background)" strokeWidth="1.5" />
  </Icon>
)
