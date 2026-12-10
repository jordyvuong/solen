import type { EmailJob } from '@repo/queue'

export interface RenderedEmail {
  subject: string
  text: string
  html: string
}

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

/** Plain, light layout: email clients render dark themes unreliably. */
function layout(paragraphs: string[], action: { label: string; url: string }, footer: string) {
  const body = paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#27272a">${p}</p>`)
    .join('')
  return `<!doctype html>
<html lang="fr"><body style="margin:0;padding:32px 16px;background:#f4f4f5;font-family:Inter,ui-sans-serif,system-ui,sans-serif">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:14px">
<tr><td style="padding:28px">
${body}
<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 16px;border-radius:9px;background:#111113;color:#fafafa;font-size:14px;font-weight:500;text-decoration:none">${escapeHtml(action.label)}</a></p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#63636b">${footer}</p>
</td></tr></table></body></html>`
}

export function renderEmail(job: EmailJob): RenderedEmail {
  switch (job.template) {
    case 'invitation': {
      const { organizationName, inviterName, url } = job.data
      return {
        subject: `${inviterName} vous invite à rejoindre ${organizationName} sur Ariane`,
        text: `${inviterName} vous invite à rejoindre ${organizationName} sur Ariane.\n\nAccepter l'invitation : ${url}\n\nCe lien est valable 7 jours. Si vous ne vous attendiez pas à cette invitation, ignorez ce message.`,
        html: layout(
          [
            `<strong>${escapeHtml(inviterName)}</strong> vous invite à rejoindre <strong>${escapeHtml(organizationName)}</strong> sur Ariane.`,
          ],
          { label: "Accepter l'invitation", url },
          'Ce lien est valable 7 jours. Si vous ne vous attendiez pas à cette invitation, ignorez ce message.',
        ),
      }
    }
    case 'gate-requested': {
      const { name, requesterName, projectName, subject, message, url } = job.data
      const ask = `${requesterName} demande la validation de ${subject} du projet « ${projectName} ».`
      return {
        subject: `Validation demandée : ${projectName}`,
        text: `Bonjour ${name},\n\n${ask}${message ? `\n\n« ${message} »` : ''}\n\nExaminer la demande : ${url}`,
        html: layout(
          [
            `Bonjour ${escapeHtml(name)},`,
            escapeHtml(ask),
            ...(message ? [`« ${escapeHtml(message)} »`] : []),
          ],
          { label: 'Examiner la demande', url },
          'Vous recevez ce message parce que vous êtes valideur de cette étape.',
        ),
      }
    }
    case 'gate-decided': {
      const { name, projectName, subject, outcome, deciderName, comment, url } = job.data
      const verdict =
        outcome === 'rejected'
          ? 'est refusée'
          : outcome === 'approved_with_reservations'
            ? 'est validée avec réserves'
            : 'est validée'
      const line = `La validation de ${subject} du projet « ${projectName} » ${verdict}, par ${deciderName}.`
      return {
        subject: `${outcome === 'rejected' ? 'Validation refusée' : 'Validation accordée'} : ${projectName}`,
        text: `Bonjour ${name},\n\n${line}${comment ? `\n\n« ${comment} »` : ''}\n\nVoir le projet : ${url}`,
        html: layout(
          [
            `Bonjour ${escapeHtml(name)},`,
            escapeHtml(line),
            ...(comment ? [`« ${escapeHtml(comment)} »`] : []),
          ],
          { label: 'Voir le projet', url },
          'Vous recevez ce message parce que vous avez demandé cette validation.',
        ),
      }
    }
    case 'task-mention': {
      const { name, authorName, projectName, taskKey, taskTitle, comment, url } = job.data
      const line = `${authorName} vous a mentionné dans un commentaire de la tâche ${taskKey} « ${taskTitle} » du projet « ${projectName} ».`
      return {
        subject: `${authorName} vous a mentionné : ${taskKey}`,
        text: `Bonjour ${name},\n\n${line}\n\n« ${comment} »\n\nRépondre : ${url}`,
        html: layout(
          [`Bonjour ${escapeHtml(name)},`, escapeHtml(line), `« ${escapeHtml(comment)} »`],
          { label: 'Répondre', url },
          'Vous recevez ce message parce que votre nom est suivi d’un @ dans ce commentaire.',
        ),
      }
    }
    case 'document-mention': {
      const { name, authorName, projectName, comment, url } = job.data
      const line = `${authorName} vous a mentionné dans un commentaire du cahier des charges du projet « ${projectName} ».`
      return {
        subject: `${authorName} vous a mentionné : ${projectName}`,
        text: `Bonjour ${name},\n\n${line}\n\n« ${comment} »\n\nRépondre : ${url}`,
        html: layout(
          [`Bonjour ${escapeHtml(name)},`, escapeHtml(line), `« ${escapeHtml(comment)} »`],
          { label: 'Répondre', url },
          'Vous recevez ce message parce que votre nom est suivi d’un @ dans ce commentaire.',
        ),
      }
    }
    case 'reset-password': {
      const { name, url } = job.data
      return {
        subject: 'Réinitialiser votre mot de passe Ariane',
        text: `Bonjour ${name},\n\nPour choisir un nouveau mot de passe : ${url}\n\nCe lien est valable 1 heure. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.`,
        html: layout(
          [`Bonjour ${escapeHtml(name)},`, 'Vous avez demandé à réinitialiser votre mot de passe.'],
          { label: 'Choisir un nouveau mot de passe', url },
          "Ce lien est valable 1 heure. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.",
        ),
      }
    }
    case 'magic-link': {
      const { name, url } = job.data
      return {
        subject: 'Votre lien de connexion à Ariane',
        text: `Bonjour ${name},\n\nPour vous connecter : ${url}\n\nCe lien est valable 15 minutes et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez ce message.`,
        html: layout(
          [`Bonjour ${escapeHtml(name)},`, 'Voici votre lien de connexion à Ariane.'],
          { label: 'Me connecter', url },
          "Ce lien est valable 15 minutes et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez ce message.",
        ),
      }
    }
    case 'magic-link-unavailable': {
      const { name, url } = job.data
      const reason =
        'Votre compte est protégé par la double authentification : la connexion par lien n’est pas disponible. Connectez-vous avec votre mot de passe et votre code.'
      return {
        subject: 'Connexion à Ariane : utilisez votre mot de passe',
        text: `Bonjour ${name},\n\n${reason}\n\nSe connecter : ${url}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
        html: layout(
          [`Bonjour ${escapeHtml(name)},`, reason],
          { label: 'Se connecter', url },
          "Si vous n'avez rien demandé, ignorez ce message.",
        ),
      }
    }
    case 'verify-email': {
      const { name, url } = job.data
      return {
        subject: 'Confirmez votre adresse e-mail',
        text: `Bonjour ${name},\n\nConfirmez votre adresse e-mail : ${url}`,
        html: layout(
          [`Bonjour ${escapeHtml(name)},`, 'Confirmez votre adresse e-mail pour continuer.'],
          { label: 'Confirmer mon adresse', url },
          "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
        ),
      }
    }
  }
}
