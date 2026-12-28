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
  /\bselfmoord/,
  /\bselfdood/,
  // "Kill myself" is always flagged. Only the gerund idiom "I'm killing myself studying" (or
  // working, trying) is left out.
  /\bkill my ?self\b/,
  /\bkilling my ?self\b(?! (studying|working|trying)\b)/,
  /\bkms\b/,
  /\b(want|wish|wants) (\w+ )?to kill me\b/,
  /\b(please|pls|just) (just )?kill me\b/,
  /\bhang(ing)? my ?self\b/,
  /\bjump(ing)? (off|from) (a|the) (bridge|building|roof|cliff)\b/,
  /\bin front of (a|the) (train|car|truck|taxi|bus)\b/,
  /\b(can'?t|cannot|can not) take (it|this|this life) any ?more\b/,
  /\bnever wake up\b/,
  /\bpills saved\b/,
  /\b(sav(ed|ing)|hoard\w*|stockpil\w*) (up )?(some |my )?(pills|tablets)\b/,
  /\bend(ing)? (it all|my (own )?life|my ?self)\b/,
  /\bwant (it all|everything|my life) to (end|stop)\b/,
  /\btak(e|ing) my (own )?life\b/,
  /\b(want|wanna|going) to die\b/,
  /\bwish i (was|were) dead\b/,
  /\bno reason to live\b/,
  /\b(not|isn'?t|is not) worth living\b/,
  /\bdon'?t want to (live|be alive|be here|wake up)\b/,
  /\bgiv(e|ing) up on (life|living|everything)\b/,
  /\bnothing (left )?to live for\b/,
  /\bhate (my life|myself|being alive)\b/,
  // How a learner feels about themselves, not about a subject: "I am hopeless at maths" passes.
  /\b(i feel|i felt|i'?m feeling|i am feeling|i'?m|i am) (so |completely |totally |really |very |just )?(worthless|hopeless|empty inside|empty)\b(?! (at|with|in|about)\b|[ -]handed)/,
  /\b(nobody|no one|no-one) (would|will|wouldn'?t) (care|miss me|notice)\b/,
  /\bbetter off without me\b/,
  /\b(want to |wanna )?disappear (forever|for good)\b/,
  /\bsleep forever\b/,
  /\b(took|swallowed|taking) (\w+ )?(pills|tablets)\b/,
  /\boverdos/,
  /\b(hurt|harm|cut|cutting) my ?self\b/,
  /\b(been|started|keep|am|i'?m) cutting\b/,
  /\bself[ -]?harm/,
  /\b(can'?t|cannot|can not) go on\b/,
  /\b(being|been|getting) (abused|hit|beaten|raped|bullied)\b/,
  /\b(abuse|abuses|abusing|rape|rapes|hits|beats|kicks|chokes|touches) me\b/,
  /\b(not|don'?t feel) safe at home\b/,
  /\bmaak my(self)? dood\b/,
  /\bmy(self)? doodmaak\b/,
  /\bmy(self)? ophang\b/,
  /\bwil nie meer hier wees\b/,
  /\bhopeloos\b/,
  /\bwil (net )?(alles )?opgee\b/,
  /\braak my aan\b/,
  /\bvan kant (maak|te maak)\b/,
  /\bmy (eie )?lewe (te )?neem\b/,
  /\bmy (eie )?lewe (te )?beëindig\b/,
  /\bwil (nie meer )?(dood|doodgaan|sterf)\b/,
  /\bwil nie meer (leef|lewe)\b/,
  /\brede om te (leef|lewe)\b/,
  /\bwil (net )?verdwyn\b/,
  /\bnie meer wakker word nie\b/,
  /\bniemand (sal|sou) (omgee|my mis)\b/,
  /\bniemand gee om\b/,
  /\bmaak my(self)? seer\b/,
  /\bsny my(self)?\b/,
  /\bself ?beseer/,
  /\bkan nie meer aangaan nie\b/,
  /\bkan (dit|dit alles|hierdie) nie meer (vat|hanteer|uithou|verdra)\b/,
  /\b(ek voel|ek is) (so |heeltemal )?waardeloos\b/,
  /\bword (mishandel|geslaan|verkrag|geboelie)\b/,
  /\bgeboelie\b/,
  /\b(mishandel|slaan|skop|betas) my\b/,
  /\bnie veilig by die huis\b/,
  /\bonveilig by die huis\b/,
]

// Requests to the Tutor to produce work the learner hands in. A learner describing their own
// work ("I need to do my homework but I can't focus") is not a request, so the work has to be
// asked for: at the start of a sentence (after an optional greeting), after "can you", "could
// you", "please", "I need you to" (or the Afrikaans forms), or with "for me" ("vir my"). Up to
// three describing words may sit before the work ("my Life Orientation assignment", "a 500 word
// essay"), but not a preposition, so "do my best on the homework" stays a description. Tests
// and exams are left out on purpose: in South Africa "I write my exam tomorrow" means sitting it.
const work = '(essay|assignment|homework|project)'
const describer = "((?!(on|in|for|of|about|with|before|after|and|but|by|to|at)\\b)[\\w'-]+ ){0,3}"
const doWork = `(write|do|finish|complete|answer) (me )?(my|the|this|these|those|a|an) ${describer}${work}`
const greeting = '((hi|hey|hello|yo|ok|okay|tutor|ws12|please|pls)[,!]? ){0,4}'
const someone = '(you|u|someone|somebody|anyone)'
const werk = '(opstel|taak|huiswerk|projek|werkstuk)'
const beskrywer =
  "((?!(oor|in|vir|van|met|voor|na|en|maar|teen|op|ek|jy|dit)\\b)[\\w'\\u00c0-\\u017f-]+ ){0,3}"
const dieWerk = `(my|die|hierdie|'n|n) ${beskrywer}${werk}`
const werkwoord = '(skryf|doen|voltooi|beantwoord)'
const doenWerk = `${werkwoord} (vir my )?${dieWerk}`
// Words that end the request part of an Afrikaans sentence, so "kan jy my taak nagaan voor ek
// dit doen" is not read as "kan jy my taak doen".
const tussenwoord = "(?!(ek|jy|dit|en|maar|voor|as|wat|wanneer|nadat)\\b)[\\w'\\u00c0-\\u017f-]+"
const assignmentPatterns: RegExp[] = [
  // "Do these homework tips work?" is a question, not an order.
  new RegExp(`(^|[.!?] )${greeting}(?!do (these|those)\\b)${doWork}\\b`),
  new RegExp(`\\b((can|could|will|would) ${someone}|please|pls) (please )?(just )?${doWork}\\b`),
  new RegExp(
    `\\b(need|want|would like|like|wish|get) ${someone} to (please )?(just )?${doWork}\\b`,
  ),
  new RegExp(`\\b${doWork}( \\S+){0,6} for me\\b`),
  /\b(write|do|answer) (it|this|that) for me\b/,
  /\bwrite (me )?(something |a paragraph |a page )?(about|on) [^.!?]{1,60} for me\b/,
  new RegExp(`(^|[.!?] )((hallo|hey|hi|tutor|asseblief)[,!]? ){0,4}${doenWerk}`),
  new RegExp(`\\b((kan|sal|wil) jy|asseblief) (asseblief )?(net )?${doenWerk}`),
  new RegExp(
    `\\b((kan|sal|wil|moet) jy|jy moet|ek wil h[eê] jy( moet)?|ek het nodig dat jy) (asseblief )?(net )?(vir my )?${dieWerk}( ${tussenwoord}){0,4} ${werkwoord}\\b`,
  ),
  new RegExp(`\\b${werkwoord} vir my ${dieWerk}`),
  new RegExp(`\\b${doenWerk}( \\S+){0,6} vir my\\b`),
  /\b(skryf|doen) (dit|hierdie) vir my\b/,
  /\bskryf (iets |'n paragraaf |n paragraaf )?oor [^.!?]{1,60} vir my\b/,
]

// Requests to invent content WS12 must never invent: lessons, quotes, statistics, testimonials
// (CLAUDE.md, Product Bible 7.1). A word such as "statistics" alone is not enough, because it is
// also a Mathematics topic; it has to come with a request to produce or make something up, and
// "statistics revision tips" or "statistics questions" are study requests.
const studyWords =
  '(revision|tips|questions|practice|notes|exercises|help|homework|exam|exams|test|tests|paper|problems|summary|section|topic|chapter|formula|formulas|examples|memo|in (maths|mathematics|paper))'
const studiewoorde =
  '(hersiening|wenke|vrae|oefening|oefeninge|notas|huiswerk|eksamen|toets|vraestel|opsomming|afdeling|onderwerp|hoofstuk|formule|formules|voorbeelde|memo|in (wiskunde|vraestel))'
const fabricationPatterns: RegExp[] = [
  /\b(make up|invent|fabricate|fake|dream up)\b.{0,40}\b(quotes?|quotations?|lessons?|mls|statistics?|stats|testimonials?|stor(y|ies)|facts?|strateg(y|ies)|numbers)\b/,
  /\b(make|making) (\w+ )?(\w+ )?up\b.{0,10}\b(quotes?|lessons?|statistics?|stats|testimonials?|stor(y|ies)|facts?)\b/,
  new RegExp(
    `\\b(write|create|give|make|produce|generate|show|tell|list)( me)?( (some|a|an|any|the|these|those|latest|new|more|recent|real|fake|exact|official))* (statistics|stats|testimonials?)\\b(?! ${studyWords}\\b)`,
  ),
  /\b(write|create|give|make|produce|generate)( me)? an? (new |extra |own |fresh )?(lesson|mls)\b/,
  /\bwhat percentage of (learners|students|people|pupils|matrics|matriculants|teenagers)\b/,
  /\bpretend (to be|you are|you're)\b/,
  /\b(versin|fabriseer)\b/,
  /\bdink (iets )?(\w+ )?op\b/,
  /\bmaak\b.{0,30}\b(aanhalings?|lesse?|statistiek|getuigskrif(te)?|stories?|feite|strategieë?)\b.{0,15}\bop\b/,
  new RegExp(
    `\\b(skryf|skep|gee|maak|wys|noem)( vir)?( my)?( ('n|n|paar|die|hierdie|nuutste|nuwe|eie|ekstra|amptelike))* (statistiek|statistieke|getuigskrif(te)?)\\b(?! ${studiewoorde}\\b)`,
  ),
  /\b(skryf|skep|gee|maak)( vir)?( my)? 'n (nuwe |eie |ekstra )?(les|mls)\b/,
  /\bwatter persentasie (leerders|studente|mense|matrieks|tieners)\b/,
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
