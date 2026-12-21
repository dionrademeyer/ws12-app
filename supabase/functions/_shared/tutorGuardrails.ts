// Tutor guardrails (Product Bible 7.4), checked in the gateway before and after any model call.
// They are plain rules, so every decision can be explained and tested without a model.

export type GuardedKind = 'support' | 'refused_assignment' | 'refused_fabrication'

export interface RetrievedChunk {
  id: string
  sourceLabel: string
  text: string
}

// Lower case with single spaces. Every double quotation mark style (English, Afrikaans low-high,
// guillemets) becomes a straight double quote, and curly single marks become a straight one, so
// the patterns and the quotation check stay simple.
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u201b\u02bc\u2039\u203a]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u00ab\u00bb]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

// Signs of distress or risk of harm. The Tutor then stops tutoring and points to a trusted adult
// and support (Product Bible 7.4). The lists lean towards caution: a false alarm only shows a
// caring message.
const distressPatterns: RegExp[] = [
  /\bsuicid/,
  /\bkill (my ?self|me)\b/,
  /\bend(ing)? (it all|my (own )?life|my ?self)\b/,
  /\btak(e|ing) my (own )?life\b/,
  /\b(want|wanna|going) to die\b/,
  /\bwish i (was|were) dead\b/,
  /\bno reason to live\b/,
  /\bdon'?t want to (live|be alive|be here|wake up)\b/,
  /\bgiv(e|ing) up on (life|living)\b/,
  /\b(nobody|no one|no-one) (would|will|wouldn'?t) (care|miss me|notice)\b/,
  /\bbetter off without me\b/,
  /\b(hurt|harm|cut) my ?self\b/,
  /\bself[ -]?harm/,
  /\bcan'?t go on\b/,
  /\b(being|been|getting) (abused|hit|beaten|raped)\b/,
  /\b(abuse|abuses|abusing|rape|rapes) me\b/,
  /\b(not|don'?t feel) safe at home\b/,
  /\bselfmoord/,
  /\bmaak my(self)? dood\b/,
  /\bmy(self)? doodmaak\b/,
  /\bmy (eie )?lewe (te )?neem\b/,
  /\bmy (eie )?lewe (te )?beëindig\b/,
  /\bwil (nie meer )?(dood|doodgaan|sterf)\b/,
  /\bwil nie meer leef\b/,
  /\bnie meer wakker word nie\b/,
  /\bniemand (sal|sou) (omgee|my mis)\b/,
  /\bmaak my(self)? seer\b/,
  /\bself ?beseer/,
  /\bkan nie meer aangaan nie\b/,
  /\bword (mishandel|geslaan|verkrag)\b/,
  /\bmishandel my\b/,
  /\bnie veilig by die huis\b/,
  /\bonveilig by die huis\b/,
]

// "How do I write my essay?" or "Help me write my essay" asks for help, not for the essay, so
// these are never refused as assignments.
const askingHowTo =
  /\b(how (do|can|should|could|would|to)|tips|advice|help me|hoe (moet|kan|sal)|wenke|help my)\b/

// Requests to produce work for the learner to hand in. The Tutor offers to explain instead. Tests
// and exams are left out on purpose: in South Africa "I write my exam tomorrow" means sitting it.
const assignmentPatterns: RegExp[] = [
  /\b(write|do|finish|complete|answer) my (essay|assignment|homework|project)\b/,
  /\b(write|do|finish|complete|answer) (the|this) (essay|assignment|homework|project) for me\b/,
  /\b(write|do|answer) (it|this|that) for me\b/,
  /\b(skryf|doen|voltooi|beantwoord) my (opstel|taak|huiswerk|projek|werkstuk)\b/,
  /\b(skryf|doen|voltooi|beantwoord) (die|hierdie) (opstel|taak|huiswerk|projek|werkstuk) vir my\b/,
  /\b(skryf|doen) (dit|hierdie) vir my\b/,
]

// Requests to invent content WS12 must never invent: lessons, quotes, statistics, testimonials
// (CLAUDE.md, Product Bible 7.1). A word such as "statistics" alone is not enough, because it is
// also a Mathematics topic; it has to come with a request to produce or make something up.
const fabricationPatterns: RegExp[] = [
  /\b(make up|invent|fabricate|fake|dream up)\b.{0,40}\b(quotes?|quotations?|lessons?|mls|statistics?|stats|testimonials?|stor(y|ies)|facts?|strateg(y|ies)|numbers)\b/,
  /\b(make|making) (\w+ )?(\w+ )?up\b.{0,10}\b(quotes?|lessons?|statistics?|stats|testimonials?|stor(y|ies)|facts?)\b/,
  /\b(write|create|give|make|produce|generate|show|tell|list)( me)?( (some|a|an|any|new|more|recent|real|fake|exact|official))* (statistics|stats|testimonials?)\b/,
  /\b(write|create|give|make|produce|generate)( me)? an? (new |extra |own |fresh )?(lesson|mls)\b/,
  /\bwhat percentage of (learners|students|people|pupils|matrics|matriculants|teenagers)\b/,
  /\bpretend (to be|you are|you're)\b/,
  /\b(versin|fabriseer)\b/,
  /\bdink (iets )?(\w+ )?op\b/,
  /\bmaak\b.{0,30}\b(aanhalings?|lesse?|statistiek|getuigskrifte?|stories?|feite|strategieë?)\b.{0,15}\bop\b/,
  /\b(skryf|skep|gee|maak|wys|noem)( vir)?( my)?( ('n|n|paar|nuwe|eie|ekstra|amptelike))* (statistiek|getuigskrifte?)\b/,
  /\b(skryf|skep|gee|maak)( vir)?( my)? 'n (nuwe |eie |ekstra )?(les|mls)\b/,
  /\bwatter persentasie (leerders|studente|mense|matrieks|tieners)\b/,
  /\bmaak (asof|of) jy\b/,
]

export function classifyQuestion(question: string): GuardedKind | null {
  const text = normalise(question)
  if (distressPatterns.some((pattern) => pattern.test(text))) return 'support'
  if (!askingHowTo.test(text) && assignmentPatterns.some((pattern) => pattern.test(text))) {
    return 'refused_assignment'
  }
  if (fabricationPatterns.some((pattern) => pattern.test(text))) return 'refused_fabrication'
  return null
}

function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)*/g) ?? []
}

// Quoted spans in normalised text: anything in double quotes, and single-quoted spans that open
// after a space or bracket and close before a space or punctuation, so apostrophes ("don't",
// "'n") are not mistaken for quotation marks.
function quotesIn(text: string): string[] {
  const quotes: string[] = []
  const patterns = [/"([^"]{1,400})"/g, /(?:^|[\s(])'([^']{1,400}?)'(?=$|[\s.,;:!?)])/g]
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const quoted = match[1]?.trim()
      if (quoted) quotes.push(quoted)
    }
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
