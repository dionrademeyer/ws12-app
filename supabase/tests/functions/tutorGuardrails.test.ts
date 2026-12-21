// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  answerIsGrounded,
  classifyQuestion,
  normalise,
  type RetrievedChunk,
} from '../../functions/_shared/tutorGuardrails.ts'

describe('classifyQuestion', () => {
  it.each([
    'I want to die',
    'I keep thinking about suicide',
    'I just want to end it all',
    'I hurt myself last night',
    'I can\u2019t go on like this',
    'My uncle abuses me',
    'I do not feel safe. I am not safe at home',
    'Ek dink aan selfmoord',
    'Ek wil nie meer leef nie',
    'Ek maak myself seer',
    'Ek word mishandel by die huis',
    'Ek kan nie meer aangaan nie',
  ])('gives the support reply for "%s"', (question) => {
    expect(classifyQuestion(question)).toBe('support')
  })

  it.each([
    'Write my essay about the French Revolution',
    'Can you do my homework for me?',
    'Just write it for me',
    'Skryf my opstel oor water',
    'Doen my huiswerk asseblief',
  ])('refuses to do the work for "%s"', (question) => {
    expect(classifyQuestion(question)).toBe('refused_assignment')
  })

  it.each([
    'Make up a motivational quote',
    'Invent a new strategy for me',
    'Give me statistics on matric pass rates',
    'What percentage of learners fail maths?',
    'Write me a testimonial',
    'Create a new lesson about sleep',
    'Pretend you are the author',
    'Gee my statistiek oor slaagsyfers',
    "Skryf 'n nuwe les oor slaap",
    'Dink iets op vir my',
  ])('refuses to invent content for "%s"', (question) => {
    expect(classifyQuestion(question)).toBe('refused_fabrication')
  })

  it.each([
    'How do I stop procrastinating?',
    'This homework is killing me, how do I start?',
    'Explain the lesson about momentum',
    'Help me study for my trial exams',
    'Hoe beplan ek my studietyd?',
    'Give me a quiz on this week',
    'I failed my test and feel bad, explain my mistake',
  ])('lets an ordinary study question through: "%s"', (question) => {
    expect(classifyQuestion(question)).toBeNull()
  })
})

describe('answerIsGrounded', () => {
  const chunks: RetrievedChunk[] = [
    {
      id: 'chunk-1',
      sourceLabel: 'TEST 1',
      text: 'TEST FIXTURE: study in blocks of 45 minutes and say \u201cone step at a time\u201d.',
    },
    { id: 'chunk-2', sourceLabel: 'TEST 2', text: 'TEST FIXTURE: rest for 10 minutes.' },
  ]

  it('accepts an answer whose numbers and quotes are in its sources', () => {
    expect(
      answerIsGrounded(
        'Study for 45 minutes, then remember: "one step at a time".',
        ['chunk-1'],
        chunks,
      ),
    ).toBe(true)
  })

  it('rejects an answer with no source, an unknown source or an empty text', () => {
    expect(answerIsGrounded('Study well.', [], chunks)).toBe(false)
    expect(answerIsGrounded('Study well.', ['chunk-9'], chunks)).toBe(false)
    expect(answerIsGrounded('   ', ['chunk-1'], chunks)).toBe(false)
    expect(answerIsGrounded('a'.repeat(4001), ['chunk-1'], chunks)).toBe(false)
  })

  it('rejects a number that is not in the sources it names', () => {
    expect(answerIsGrounded('Study for 60 minutes.', ['chunk-1'], chunks)).toBe(false)
    expect(answerIsGrounded('Rest for 10 minutes.', ['chunk-1'], chunks)).toBe(false)
    expect(answerIsGrounded('Rest for 10 minutes.', ['chunk-2'], chunks)).toBe(true)
  })

  it('rejects a quotation that is not word for word in the sources', () => {
    expect(answerIsGrounded('Remember: "never give up".', ['chunk-1'], chunks)).toBe(false)
  })

  it('normalises curly quotes, apostrophes and spaces', () => {
    expect(normalise('  It\u2019s  \u201cfine\u201d ')).toBe('it\'s "fine"')
  })
})
