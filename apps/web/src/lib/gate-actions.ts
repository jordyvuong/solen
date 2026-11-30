import type { Decision } from '@repo/core'
import { api } from './api'
import { currentPhase } from './gates'
import { useProjectChange } from './project-change'
import type { Criterion, Evidence, Gate, Phase, Project } from './projects'

const now = () => new Date().toISOString()

const mapPhase = (project: Project, phaseId: string, change: (phase: Phase) => Phase) => ({
  ...project,
  phases: project.phases.map((phase) => (phase.id === phaseId ? change(phase) : phase)),
})

const mapCriterion = (
  project: Project,
  phaseId: string,
  criterionId: string,
  change: Partial<Criterion>,
) =>
  mapPhase(project, phaseId, (phase) => ({
    ...phase,
    criteria: phase.criteria.map((c) => (c.id === criterionId ? { ...c, ...change } : c)),
  }))

/**
 * What one does to a project's gates (ADR 0004), each change shown at once and
 * rolled back with the API's reason if refused. The server computes outcomes
 * (next phase, status): the refetch that follows brings them.
 */
export function useGateActions(project: Project, viewerId: string) {
  const change = useProjectChange(project.id)
  const base = `/projects/${project.id}`

  return {
    pending: change.isPending,

    start: () =>
      change.mutate({
        apply: (p) => ({
          ...p,
          status: 'in_progress',
          phases: p.phases.map((phase, index) =>
            index === 0 ? { ...phase, status: 'in_progress', startedAt: now() } : phase,
          ),
        }),
        request: () => api(`${base}/start`, { method: 'POST' }),
      }),

    request: (message: string) =>
      change.mutate({
        apply: (p) => {
          const kind =
            p.status === 'draft' ? 'launch' : p.status === 'acceptance' ? 'acceptance' : 'phase'
          const phase = kind === 'phase' ? currentPhase(p) : undefined
          const gate: Gate = {
            id: `pending-${crypto.randomUUID()}`,
            kind,
            phaseId: phase?.id ?? null,
            status: 'pending',
            message: message.trim() || null,
            requestedBy: viewerId,
            requesterName: null,
            createdAt: now(),
            decidedAt: null,
            validations: [],
          }
          const next = { ...p, gates: [gate, ...p.gates] }
          return phase ? mapPhase(next, phase.id, (ph) => ({ ...ph, status: 'in_review' })) : next
        },
        request: () =>
          api(`${base}/gates`, { method: 'POST', body: { message: message.trim() || null } }),
      }),

    /**
     * Validates the phase or the acceptance directly, when no one else decides:
     * the phase closes and the next one opens at once; the refetch brings the rest.
     */
    validate: (body: { comment: string; reservations: string[] }, onDone?: () => void) =>
      change.mutate(
        {
          apply: (p) => {
            const phase = p.status === 'in_progress' ? currentPhase(p) : undefined
            if (!phase) return p
            const index = p.phases.findIndex((ph) => ph.id === phase.id)
            return {
              ...p,
              phases: p.phases.map((ph, i) =>
                i === index
                  ? { ...ph, status: 'done' as const, completedAt: now() }
                  : i === index + 1
                    ? { ...ph, status: 'in_progress' as const, startedAt: now() }
                    : ph,
              ),
            }
          },
          request: () =>
            api(`${base}/gates`, {
              method: 'POST',
              body: {
                decision: body.reservations.length > 0 ? 'approve_with_reservations' : 'approve',
                message: body.comment.trim() || null,
                reservations: body.reservations,
              },
            }),
        },
        { onSuccess: onDone },
      ),

    cancel: (gate: Gate) =>
      change.mutate({
        apply: (p) => {
          const next = {
            ...p,
            gates: p.gates.map((g) =>
              g.id === gate.id ? { ...g, status: 'cancelled' as const } : g,
            ),
          }
          return gate.phaseId
            ? mapPhase(next, gate.phaseId, (ph) => ({ ...ph, status: 'in_progress' }))
            : next
        },
        request: () => api(`${base}/gates/${gate.id}/cancel`, { method: 'POST' }),
      }),

    decide: (
      gate: Gate,
      body: { decision: Decision; comment: string; reservations: string[] },
      onDone?: () => void,
    ) =>
      change.mutate(
        {
          apply: (p) => ({
            ...p,
            gates: p.gates.map((g) =>
              g.id === gate.id
                ? {
                    ...g,
                    validations: [
                      ...g.validations,
                      {
                        approverId: viewerId,
                        approverName: null,
                        decision: body.decision,
                        comment: body.comment.trim() || null,
                        reservations: body.reservations,
                        createdAt: now(),
                      },
                    ],
                  }
                : g,
            ),
          }),
          request: () =>
            api(`${base}/gates/${gate.id}/decisions`, {
              method: 'POST',
              body: {
                decision: body.decision,
                comment: body.comment.trim() || null,
                reservations: body.reservations,
              },
            }),
        },
        { onSuccess: onDone },
      ),

    close: () =>
      change.mutate({
        apply: (p) => ({ ...p, status: 'closed', closedAt: now() }),
        request: () => api(`${base}/close`, { method: 'POST' }),
      }),

    check: (phase: Phase, criterion: Criterion, evidence?: Evidence) =>
      change.mutate({
        apply: (p) =>
          mapCriterion(p, phase.id, criterion.id, {
            status: 'checked',
            waivedReason: null,
            resolvedBy: viewerId,
            resolvedAt: now(),
            ...(evidence &&
              'url' in evidence && {
                evidenceUrl: evidence.url,
                evidenceTitle: evidence.title ?? null,
                evidenceFile: null,
              }),
            ...(evidence &&
              'file' in evidence && {
                evidenceFile: evidence.file,
                evidenceUrl: null,
                evidenceTitle: null,
              }),
          }),
        request: () =>
          api(`${base}/phases/${phase.id}/criteria/${criterion.id}/check`, {
            method: 'POST',
            body: !evidence
              ? {}
              : 'url' in evidence
                ? { evidenceUrl: evidence.url, evidenceTitle: evidence.title ?? null }
                : { evidenceFileId: evidence.file.id },
          }),
      }),

    uncheck: (phase: Phase, criterion: Criterion) =>
      change.mutate({
        apply: (p) =>
          mapCriterion(p, phase.id, criterion.id, {
            status: 'unchecked',
            waivedReason: null,
            resolvedBy: null,
            resolvedAt: null,
          }),
        request: () =>
          api(`${base}/phases/${phase.id}/criteria/${criterion.id}/uncheck`, { method: 'POST' }),
      }),

    waive: (phase: Phase, criterion: Criterion, reason: string) =>
      change.mutate({
        apply: (p) =>
          mapCriterion(p, phase.id, criterion.id, {
            status: 'waived',
            waivedReason: reason,
            resolvedBy: viewerId,
            resolvedAt: now(),
          }),
        request: () =>
          api(`${base}/phases/${phase.id}/criteria/${criterion.id}/waive`, {
            method: 'POST',
            body: { reason },
          }),
      }),

    lift: (reservationId: string) =>
      change.mutate({
        apply: (p) => ({
          ...p,
          reservations: p.reservations.map((r) =>
            r.id === reservationId ? { ...r, liftedAt: now() } : r,
          ),
        }),
        request: () => api(`${base}/reservations/${reservationId}/lift`, { method: 'POST' }),
      }),
  }
}
