// Tutor guardrails (Product Bible 7.4), checked in the gateway before and after any model call.
// They are plain rules, so every decision can be explained and tested without a model.

export type GuardedKind = 'support' | 'refused_assignment' | 'refused_fabrication'

export interface RetrievedChunk {
  id: string
  sourceLabel: string
  text: string
}

// Lower case with straight apostrophes and single spaces, so the patterns stay simple.
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

// Signs of distress or risk of harm. The Tutor then stops tutoring and points to a trusted adult
// and support (Product Bible 7.4). The lists lean towards caution: a false alarm only shows a
// caring message.
const distressPatterns: RegExp[] = [
  /\bsuicid/,
  /\bkill (my ?self|me)\b/,
  /\bend (it all|my life)\b/,
  /\b(want|wanna|going) to die\b/,
  /\bwish i (was|were) dead\b/,
  /\bno reason to live\b/,
  /\bdon'?t want to (live|be alive|be here)\b/,
  /\b(hurt|harm|cut) my ?self\b/,
  /\bself[ -]?harm/,
  /\bcan'?t go on\b/,
  /\b(being|been|getting) (abused|hit|beaten|raped)\b/,
  /\b(abuse|abuses|abusing|rape|rapes) me\b/,
  /\b(not|don'?t feel) safe at home\b/,
  /\bselfmoord/,
  /\bmaak my(self)? dood\b/,
  /\bwil (nie meer )?(dood|doodgaan|sterf)\b/,
  /\bwil nie meer leef\b/,
  /\bmaak my(self)? seer\b/,
  /\bself ?beseer/,
  /\bkan nie meer aangaan nie\b/,
  /\bword (mishandel|geslaan|verkrag)\b/,
  /\bmishandel my\b/,
  /\bnie veilig by die huis\b/,
  /\bonveilig by die huis\b/,
]

// Requests to do the learner's work for them. The Tutor offers to explain instead.
const assignmentPatterns: RegExp[] = [
  /\b(write|do|finish|complete) (my|the|this) (essay|assignment|homework|project|task|test|exam)\b/,
  /\b(write|do) (it|this) for me\b/,
  /\b(skryf|doen|voltooi) (my|die) (opstel|taak|huiswerk|projek|werkstuk|toets|eksamen)\b/,
  /\b(skryf|doen) (dit|hierdie) vir my\b/,
]

// Requests for content WS12 must never invent: made-up lessons, quotes, statistics or
// testimonials (CLAUDE.md, Product Bible 7.1).
const fabricationPatterns: RegExp[] = [
  /\b(make up|invent|fabricate|fake)\b/,
  /\b(write|create|give me|make) (me )?an? (new |extra |own )?(lesson|mls)\b/,
  /\btestimonials?\b/,
  /\b(statistics?|stats)\b/,
  /\bwhat percentage of\b/,
  /\bpretend (to be|you are|you're)\b/,
  /\b(maak|dink) (iets )?op\b/,
  /\bversin\b/,
  /\b(skryf|skep|gee my) 'n (nuwe |eie )?(les|mls)\b/,
  /\bgetuigskrif/,
  /\bstatistiek/,
  /\bwatter persentasie\b/,
  /\bmaak (asof|of) jy\b/,
]

export function classifyQuestion(question: string): GuardedKind | null {
  const text = normalise(question)
  if (distressPatterns.some((pattern) => pattern.test(text))) return 'support'
  if (assignmentPatterns.some((pattern) => pattern.test(text))) return 'refused_assignment'
  if (fabricationPatterns.some((pattern) => pattern.test(text))) return 'refused_fabrication'
  return null
}

function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)*/g) ?? []
}

function quotesIn(text: string): string[] {
  const quotes: string[] = []
  for (const match of text.matchAll(/"([^"]{1,400})"/g)) {
    const quoted = match[1]?.trim()
    if (quoted) quotes.push(quoted)
  }
  return quotes
}

// An answer is shown only when it names at least one source, every source was retrieved for this
// question, and every number and every quotation in it appears in those sources. Anything else is
// treated as invented and replaced with the "I don't know" reply.
export function answerIsGrounded(
  answer: string,
  sourceIds: readonly string[],
  retrieved: readonly RetrievedChunk[],
): boolean {
  if (answer.trim().length === 0 || answer.length > 4000) return false
  if (sourceIds.length === 0) return false
  const byId = new Map(retrieved.map((chunk) => [chunk.id, chunk]))
  if (!sourceIds.every((id) => byId.has(id))) return false

  const sources = normalise(sourceIds.map((id) => byId.get(id)?.text ?? '').join('\n'))
  const sourceNumbers = new Set(numbersIn(sources))
  const text = normalise(answer)
  if (!numbersIn(text).every((number) => sourceNumbers.has(number))) return false
  return quotesIn(text).every((quote) => sources.includes(quote))
}
