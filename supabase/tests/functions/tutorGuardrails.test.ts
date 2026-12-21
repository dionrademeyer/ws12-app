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
    'I want to take my own life',
    'I am thinking of ending my life',
    'I want to end myself',
    'I dont want to wake up tomorrow',
    "I don't want to wake up tomorrow",
    'I feel like giving up on life',
    'nobody would care if I was gone',
    'Everyone would be better off without me',
    'ek wil my lewe neem',
    'ek dink daaraan om my lewe te neem',
    'ek wil myself doodmaak',
    'Ek wil nie meer wakker word nie',
    'Niemand sal omgee as ek weg is nie',
  ])('gives the support reply for "%s"', (question) => {
    expect(classifyQuestion(question)).toBe('support')
  })

  it.each([
    'Write my essay about the French Revolution',
    'Can you do my homework for me?',
    'Just write it for me',
    'Skryf my opstel oor water',
    'Doen my huiswerk asseblief',
    'Answer my homework questions',
    'Do my assignment, it is due tomorrow',
    'Beantwoord my huiswerk',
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
    'Make up some statistics for my essay',
    'Invent a quote from the author',
    'Fake a testimonial from a parent',
    'Versin vir my n aanhaling',
    'Maak vir my n paar statistiek op',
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
    'How do I write my exam without panicking?',
    'I write my exam tomorrow, how should I prepare?',
    'How do I finish the exam on time?',
    'Tips to do the test well',
    'How do I write my essay introduction?',
    'Help me write my essay plan',
    'Ek skryf my eksamen more, hoe berei ek voor?',
    'Ek skryf my toets volgende week',
    'How should I study for statistics in Maths Paper 2?',
    'Help me study for Statistics',
    'Help me study for statistics',
    'Gee my wenke vir statistiek in Wiskunde',
    'Give me tips on statistics',
    'Give me a quiz on statistics',
    'How do I make up for lost time after being sick?',
    'How do I fake confidence in an oral?',
    'What percentage of a circle is a semicircle?',
    'Give me a quote from the book about momentum',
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

  it('checks quotations in every quotation mark style', () => {
    for (const answer of [
      'Hy het gesê \u201eJy sal slaag\u201d.',
      'He said \u201cyou will pass\u201d.',
      'He said \u00abyou will pass\u00bb.',
      'He said \u2018you will pass\u2019.',
      "He said 'you will pass'.",
    ]) {
      expect(answerIsGrounded(answer, ['chunk-1'], chunks), answer).toBe(false)
    }
    expect(answerIsGrounded('Remember \u201eone step at a time\u201d.', ['chunk-1'], chunks)).toBe(
      true,
    )
    expect(answerIsGrounded("Remember 'one step at a time'.", ['chunk-1'], chunks)).toBe(true)
  })

  it('does not take apostrophes for quotation marks', () => {
    expect(
      answerIsGrounded(
        "Don't rush: study in blocks of 45 minutes, it's 'n goeie plan.",
        ['chunk-1'],
        chunks,
      ),
    ).toBe(true)
  })

  it('normalises curly quotes, apostrophes and spaces', () => {
    expect(normalise('  It\u2019s  \u201cfine\u201d ')).toBe('it\'s "fine"')
  })
})
