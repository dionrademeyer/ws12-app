import type { ReplyKind } from '../../ai/gateway'
import type { MessageKey } from '../../i18n/messages'

// Fixed Tutor replies come from the English and Afrikaans strings, never from a model, so they
// read the same every time and follow the learner's language.
export const fixedReplyKeys: Record<Exclude<ReplyKind, 'answer'>, MessageKey> = {
  no_lessons: 'tutor.reply.noLessons',
  no_content: 'tutor.reply.noContent',
  not_configured: 'tutor.reply.notConfigured',
  support: 'tutor.reply.support',
  refused_fabrication: 'tutor.reply.refusedFabrication',
  refused_assignment: 'tutor.reply.refusedAssignment',
}
