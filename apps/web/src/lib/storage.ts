import type { ProjectIcon } from '@repo/core'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { formatSize } from './files'

export type StorageDriver = 'local' | 's3' | 'webdav'

/** What GET /api/organization/storage says: never a secret, only whether one is kept. */
export interface StorageView {
  /** STORAGE_DRIVER in the .env: the host chose, nobody changes it here. */
  managedByEnv: boolean
  driver: StorageDriver
  config: Record<string, string | boolean | null | undefined>
  hasSecret: boolean
  status: 'active' | 'migrating'
  progress: { files: number; totalFiles: number; bytes: number; totalBytes: number }
  target: { driver: StorageDriver | null } | null
  /** Why the last migration stopped. */
  error: string | null
  usage: {
    files: number
    /** Every version of every file, trash included. */
    bytes: number
    /** What each project's current files take, the heaviest first. */
    projects: { id: string; name: string; icon: ProjectIcon; bytes: number }[]
    /** Versions a newer one replaced. */
    oldVersionsBytes: number
  }
  /** The files that take the most room, all their versions together. */
  heaviest: {
    id: string
    name: string
    projectId: string
    projectName: string
    projectIcon: ProjectIcon
    versions: number
    bytes: number
  }[]
  disk: { totalBytes: number; freeBytes: number; nearlyFull: boolean } | null
  /** Where the project folders are, readable without Ariane. */
  path: string
  /** Largest file accepted: set by the host. */
  maxFileBytes: number
  allowPrivateNetwork: boolean
}

export const STORAGE_KEY = ['organization', 'storage'] as const

/** Under ['organization']: refetched every 2 s while the files are being copied. */
export const storageQuery = queryOptions({
  queryKey: STORAGE_KEY,
  queryFn: () => api<StorageView>('/organization/storage'),
  refetchInterval: (query) => (query.state.data?.status === 'migrating' ? 2000 : false),
})

export const DRIVER_LABELS: Record<StorageDriver, string> = {
  local: 'Disque du serveur',
  s3: 'Compatible S3',
  webdav: 'WebDAV',
}

export const DRIVER_HINTS: Record<StorageDriver, string> = {
  local: 'Les fichiers restent sur le serveur d’Ariane',
  s3: 'MinIO, OVH, Scaleway, AWS',
  webdav: 'Nextcloud, Synology, QNAP',
}

/** What the admin types for S3 or WebDAV (the secret may stay empty to keep the stored one). */
export type StorageForm =
  | { driver: 'local' }
  | {
      driver: 's3'
      endpoint: string
      region: string
      bucket: string
      accessKeyId: string
      secretAccessKey: string
      forcePathStyle: boolean
      prefix: string
    }
  | { driver: 'webdav'; url: string; username: string; password: string; prefix: string }

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** The form of a driver, filled from what is stored when it is the one in use. */
export function formFor(driver: StorageDriver, view: StorageView): StorageForm {
  const c = view.driver === driver ? view.config : {}
  switch (driver) {
    case 'local':
      return { driver }
    case 's3':
      return {
        driver,
        endpoint: text(c.endpoint),
        region: text(c.region) || 'us-east-1',
        bucket: text(c.bucket),
        accessKeyId: text(c.accessKeyId),
        secretAccessKey: '',
        forcePathStyle: c.forcePathStyle !== false,
        prefix: text(c.prefix),
      }
    case 'webdav':
      return {
        driver,
        url: text(c.url),
        username: text(c.username),
        password: '',
        prefix: text(c.prefix),
      }
  }
}

/** Whether the required fields are filled (the secret too, unless one is already kept). */
export function isFilled(form: StorageForm, view: StorageView) {
  const kept = view.hasSecret && view.driver === form.driver
  switch (form.driver) {
    case 'local':
      return true
    case 's3':
      return Boolean(
        form.endpoint.trim() &&
        form.bucket.trim() &&
        form.accessKeyId.trim() &&
        (form.secretAccessKey || kept),
      )
    case 'webdav':
      return Boolean(form.url.trim() && form.username.trim() && (form.password || kept))
  }
}

/** The request body: optional fields left empty are not sent. */
export function bodyOf(form: StorageForm) {
  const body: Record<string, unknown> = { ...form }
  for (const [key, value] of Object.entries(body)) if (value === '') delete body[key]
  return body
}

function hostOf(address: string) {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

/** Where the files are, in a few words. */
export function locationOf(view: StorageView) {
  const c = view.config
  switch (view.driver) {
    case 'local':
      return view.disk
        ? `Disque de ${formatSize(view.disk.totalBytes)} · ${formatSize(view.disk.freeBytes)} libres`
        : 'Disque du serveur'
    case 's3':
      return `Bucket ${text(c.bucket)} · ${hostOf(text(c.endpoint))}${c.prefix ? ` · ${text(c.prefix)}` : ''}`
    case 'webdav':
      return `${hostOf(text(c.url))}${c.prefix ? ` · ${text(c.prefix)}` : ''}`
  }
}

export type TestResult =
  { ok: true } | { ok: false; step: 'write' | 'read' | 'remove'; code: string }

const TEST_STEPS = {
  write: 'Écriture impossible',
  read: 'Lecture impossible',
  remove: 'Suppression impossible',
} as const

const TEST_CAUSES: Record<string, string> = {
  unreachable: 'le serveur ne répond pas : vérifiez l’adresse et le réseau.',
  unauthorized: 'identifiant ou mot de passe refusé.',
  bucket_not_found: 'ce bucket n’existe pas.',
  not_found: 'l’adresse ne mène à rien : vérifiez-la.',
  blocked_address: 'l’hébergeur d’Ariane interdit les serveurs d’un réseau privé.',
  mismatch: 'le fichier relu n’est pas celui qui a été écrit.',
  unknown: 'le serveur a refusé sans dire pourquoi.',
}

export function testFailureMessage(result: Extract<TestResult, { ok: false }>) {
  return `${TEST_STEPS[result.step]} : ${TEST_CAUSES[result.code] ?? TEST_CAUSES.unknown}`
}
