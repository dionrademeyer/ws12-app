import type { TutorReply } from '../../data/tutor'
import { useI18n } from '../../i18n/useI18n'
import { fixedReplyKeys } from './replyText'

export function LearnerBubble({ text }: { text: string }) {
  const { t } = useI18n()
  return (
    <li className="flex flex-col items-end gap-1">
      <span className="sr-only">{t('tutor.you')}</span>
      <p className="max-w-[85%] rounded-3xl rounded-br-md bg-indigo px-4 py-3 break-words whitespace-pre-wrap text-white">
        {text}
      </p>
    </li>
  )
}

function SupportReply() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-2">
      <p>{t('tutor.reply.support')}</p>
      <p className="font-semibold">{t('tutor.reply.supportUrgent')}</p>
      <p className="text-sm text-navy/80">{t('tutor.reply.supportLines')}</p>
    </div>
  )
}

export function TutorBubble({ reply }: { reply: TutorReply }) {
  const { t } = useI18n()
  const support = reply.kind === 'support'
  return (
    <li className="flex flex-col items-start gap-1">
      <span className="text-xs font-semibold text-navy/80">{t('tutor.name')}</span>
      <div
        className={`max-w-[85%] rounded-3xl rounded-bl-md px-4 py-3 break-words ${
          support ? 'bg-cream ring-2 ring-gold' : 'bg-white shadow-sm ring-1 ring-navy/5'
        }`}
      >
        {reply.kind === 'answer' ? (
          <>
            <p className="whitespace-pre-wrap">{reply.text}</p>
            <p className="mt-2 text-sm font-semibold text-indigo">
              {t('tutor.sources', {
                sources: reply.sources.map((source) => source.label).join(', '),
              })}
            </p>
          </>
        ) : support ? (
          <SupportReply />
        ) : (
          <p>{t(fixedReplyKeys[reply.kind])}</p>
        )}
      </div>
    </li>
  )
}

export function ThinkingBubble() {
  const { t } = useI18n()
  return (
    <li className="flex flex-col items-start gap-1">
      <span className="text-xs font-semibold text-navy/80">{t('tutor.name')}</span>
      <div
        role="status"
        className="flex items-center gap-1 rounded-3xl rounded-bl-md bg-white px-4 py-4 shadow-sm ring-1 ring-navy/5"
      >
        <span className="sr-only">{t('tutor.thinking')}</span>
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            aria-hidden="true"
            className="h-2 w-2 animate-bounce rounded-full bg-navy/50 motion-reduce:animate-none"
            style={{ animationDelay: `${dot * 150}ms` }}
          />
        ))}
      </div>
    </li>
  )
}
