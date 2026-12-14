// The analytics events the app records itself (Product Bible 10.1). The database accepts only
// these names and properties (analytics_event_props() in the Sprint 5 migration); events about
// real actions, such as a ticked task or a new goal, are recorded by the database instead.
// Properties are ids, numbers, true or false and short codes: never names or free text.

export type ClientEvent =
  | { name: 'onboarding_step_completed'; props: { step: number } }
  | { name: 'onboarding_completed'; props?: Record<string, never> }
  | { name: 'study_session_started'; props: { subject_id?: string } }
  | { name: 'lesson_opened'; props: { mls_number: number } }
  | { name: 'lesson_completed'; props: { mls_number: number } }
  | { name: 'assessment_started'; props: { questionnaire_id: string } }
  | { name: 'assessment_completed'; props: { questionnaire_id: string; is_retake: boolean } }
  | { name: 'ai_tutor_opened'; props?: Record<string, never> }
  | { name: 'ai_question_asked'; props: { had_source: boolean } }
  | { name: 'strategy_viewed'; props: { content_id: string } }
  | { name: 'tip_viewed'; props: { tip_id: string } }
  | { name: 'next_win_shown'; props: { rule_code: string } }
  | { name: 'next_win_acted'; props: { rule_code: string } }
  | { name: 'library_download'; props: { file_id: string } }

export type ClientEventName = ClientEvent['name']

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Ids from the demo and tests are not uuids, and the database would refuse them, so they are
// left out of the event rather than sent.
export function eventProps(event: ClientEvent): Record<string, string | number | boolean> {
  const props: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(event.props ?? {})) {
    if (value === undefined) continue
    if (key.endsWith('_id') && (typeof value !== 'string' || !uuid.test(value))) continue
    props[key] = value
  }
  return props
}
