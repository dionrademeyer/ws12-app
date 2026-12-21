import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { maxMessageLength } from '../../ai/gateway'
import { useSession } from '../../auth/useSession'
import { errorCodeOf, type ErrorCode } from '../../data/errors'
import type { TutorReply, TutorStatus } from '../../data/tutor'
import { useLearnerProfile } from '../../data/useLearnerProfile'
import { useRepositoryQuery } from '../../data/useRepositoryQuery'
import { useTrack, useTrackOnce } from '../../data/useTrack'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { LoadError, SkeletonLines } from '../../ui/LoadStates'
import { Notice } from '../../ui/Notice'
import { useOnline } from '../../ui/useOnline'
import { SuggestedActions } from './SuggestedActions'
import { LearnerBubble, ThinkingBubble, TutorBubble } from './TutorBubble'

type NewEntry = { from: 'learner'; text: string } | { from: 'tutor'; reply: TutorReply }
type ThreadEntry = NewEntry & { id: number }

const remainingOf = (status: TutorStatus) => Math.max(0, status.dailyLimit - status.usedToday)

// AI Tutor (Product Bible 3.10 and 7.4). The greeting with the first name is built here and never
// sent anywhere; only the question and the language go to the ai-gateway edge function.
export function TutorScreen() {
  const { t, language } = useI18n()
  const { repository } = useSession()
  const profile = useLearnerProfile()
  const status = useRepositoryQuery((repo) => repo.getTutorStatus(language))
  const online = useOnline()
  const track = useTrack()
  useTrackOnce({ name: 'ai_tutor_opened' }, 'ai_tutor_opened')

  const [thread, setThread] = useState<ThreadEntry[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<{ message: string; code: ErrorCode } | null>(null)
  const conversationId = useRef<string | null>(null)
  const nextId = useRef(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const latest = useRef<HTMLDivElement>(null)

  // Whether approved content exists depends on the language, so a switch loads the status again.
  const shownLanguage = useRef(language)
  const { retry: reloadStatus } = status
  useEffect(() => {
    if (shownLanguage.current === language) return
    shownLanguage.current = language
    reloadStatus()
  }, [language, reloadStatus])

  useEffect(() => {
    latest.current?.scrollIntoView?.({ block: 'nearest' })
  }, [thread.length, pending])

  const firstName = profile.status === 'ready' ? profile.profile.firstName : null
  const ready = status.state.status === 'ready' ? status.state.data : null
  const limitReached = ready ? remainingOf(ready) === 0 : false
  const consentNeeded = failed?.code === 'consent_required'
  // The box stays open at the daily limit: the server still answers a learner in distress with
  // the support reply (Product Bible 7.4) and answers anything else with the limit.
  const canAsk = Boolean(repository) && online && !pending && !consentNeeded

  function add(entry: NewEntry) {
    nextId.current += 1
    const withId: ThreadEntry = { ...entry, id: nextId.current }
    setThread((current) => [...current, withId])
  }

  async function ask(message: string) {
    if (!repository) return
    setFailed(null)
    setPending(true)
    try {
      const reply = await repository.askTutor({
        message,
        language,
        conversationId: conversationId.current,
      })
      if (reply.conversationId) conversationId.current = reply.conversationId
      add({ from: 'tutor', reply })
      track({ name: 'ai_question_asked', props: { had_source: reply.kind === 'answer' } })
      const { usedToday, dailyLimit } = reply
      if (usedToday !== null && dailyLimit !== null) {
        status.updateData(() => ({ hasContent: ready?.hasContent ?? false, usedToday, dailyLimit }))
      }
    } catch (error) {
      const code = errorCodeOf(error)
      if (code === 'rate_limited') {
        status.updateData((current) => ({ ...current, usedToday: current.dailyLimit }))
      }
      setFailed({ message, code })
    } finally {
      setPending(false)
      requestAnimationFrame(() => input.current?.focus())
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault()
    const message = draft.trim()
    if (!message || !canAsk) return
    add({ from: 'learner', text: message })
    setDraft('')
    void ask(message)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  function start(text: string) {
    setDraft(text)
    requestAnimationFrame(() => {
      const box = input.current
      if (!box) return
      box.focus()
      box.setSelectionRange(text.length, text.length)
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-navy">{t('nav.tutor')}</h1>
        <p className="text-lg text-navy/90">
          {firstName ? t('tutor.greeting', { name: firstName }) : t('tutor.greetingNoName')}
        </p>
      </div>

      {status.state.status === 'loading' && <SkeletonLines lines={2} />}
      {status.state.status === 'error' &&
        (status.state.code === 'consent_required' ? (
          <Notice>{t('tutor.consentNeeded')}</Notice>
        ) : (
          <LoadError message={t('tutor.statusError')} onRetry={status.retry} />
        ))}

      {ready && (
        <>
          {!ready.hasContent && <Notice>{t('tutor.noLessonsYet')}</Notice>}
          {!online && <Notice tone="error">{t('tutor.offline')}</Notice>}
          {consentNeeded && <Notice>{t('tutor.consentNeeded')}</Notice>}

          {thread.length === 0 && (
            <SuggestedActions disabled={!canAsk || limitReached} onStart={start} />
          )}

          {(thread.length > 0 || pending) && (
            <ol aria-label={t('tutor.thread')} aria-live="polite" className="flex flex-col gap-3">
              {thread.map((entry) =>
                entry.from === 'learner' ? (
                  <LearnerBubble key={entry.id} text={entry.text} />
                ) : (
                  <TutorBubble key={entry.id} reply={entry.reply} />
                ),
              )}
              {pending && <ThinkingBubble />}
            </ol>
          )}
          <div ref={latest} />

          {failed && !consentNeeded && failed.code !== 'rate_limited' && (
            <div role="alert" className="flex flex-col gap-3 rounded-2xl bg-red-50 px-4 py-3">
              <p className="text-sm font-medium text-red-800">{t('tutor.error')}</p>
              <Button
                variant="secondary"
                className="self-start"
                disabled={!online || pending}
                onClick={() => void ask(failed.message)}
              >
                {t('common.retry')}
              </Button>
            </div>
          )}
          {limitReached && <Notice>{t('tutor.limitReached')}</Notice>}
          {/* Always mounted, so a question that the limit stopped is announced each time. */}
          <p role="status" aria-live="polite" className="sr-only">
            {failed?.code === 'rate_limited' ? t('tutor.limitNotAnswered') : ''}
          </p>

          <form onSubmit={submit} className="flex flex-col gap-2">
            <label htmlFor="tutor-question" className="font-semibold">
              {t('tutor.input.label')}
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="tutor-question"
                ref={input}
                rows={2}
                maxLength={maxMessageLength}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t('tutor.input.placeholder')}
                disabled={consentNeeded}
                aria-describedby="tutor-remaining"
                className="min-h-12 w-full min-w-0 flex-1 resize-none rounded-2xl border-2 border-navy/20 bg-white px-4 py-2 text-base text-navy disabled:opacity-60"
              />
              <Button type="submit" busy={pending} disabled={!canAsk || draft.trim() === ''}>
                {t('tutor.send')}
              </Button>
            </div>
            <p id="tutor-remaining" className="text-sm text-navy/80">
              {t('tutor.remaining', { remaining: remainingOf(ready), limit: ready.dailyLimit })}
            </p>
          </form>

          <p className="text-sm text-navy/80">{t('tutor.disclaimer')}</p>
        </>
      )}
    </div>
  )
}
