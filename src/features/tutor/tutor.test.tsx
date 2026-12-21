import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TutorReply } from '../../data/tutor'
import { AppError } from '../../data/errors'
import { resetTrackedOnce } from '../../data/useTrack'
import { createDemoRepository } from '../../demo/demoRepository'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'

function reply(overrides: Partial<TutorReply> = {}): TutorReply {
  return {
    conversationId: 'conversation-1',
    kind: 'no_lessons',
    text: null,
    sources: [],
    usedToday: 1,
    dailyLimit: 20,
    ...overrides,
  }
}

function setup(overrides: Parameters<typeof mockRepository>[0] = {}) {
  const repository = mockRepository({
    getTutorStatus: async () => ({ hasContent: false, dailyLimit: 20, usedToday: 0 }),
    askTutor: async () => reply(),
    ...overrides,
  })
  return { user: userEvent.setup(), ...renderWithBackend('/app/tutor', { repository }) }
}

async function askQuestion(
  user: ReturnType<typeof userEvent.setup>,
  text: string,
  labels = { box: 'Ask the Tutor', send: 'Send' },
) {
  const box = await screen.findByLabelText(labels.box)
  await user.type(box, text)
  await user.click(screen.getByRole('button', { name: labels.send }))
}

beforeEach(() => {
  resetTrackedOnce()
})

afterEach(() => {
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('AI Tutor screen', () => {
  it('greets the learner by first name and says honestly that there are no lessons yet', async () => {
    const { repository } = setup()
    expect(await screen.findByText('Hi Thabo, what are we working on today?')).toBeInTheDocument()
    expect(
      await screen.findByText(/The Tutor has no approved WS12 lessons to answer from yet/),
    ).toBeInTheDocument()
    expect(screen.getByText('20 of 20 questions left today')).toBeInTheDocument()
    expect(
      screen.getByText("WS12 Tutor uses the WS12 book. Check with your teacher if you're unsure."),
    ).toBeInTheDocument()
    expect(repository.getTutorStatus).toHaveBeenCalledWith('en')
    await waitFor(() =>
      expect(repository.trackEvent).toHaveBeenCalledWith({ name: 'ai_tutor_opened' }),
    )
  })

  it('shows the suggested actions, which start the question in the box', async () => {
    const { user } = setup()
    const actions = await screen.findByRole('region', { name: 'Try one of these' })
    for (const label of [
      'Explain a concept',
      'Help me study',
      'Give me a quiz',
      'Explain my mistake',
    ]) {
      expect(within(actions).getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(within(actions).getByRole('link', { name: 'Create a study plan' })).toHaveAttribute(
      'href',
      '/app/planner',
    )
    await user.click(within(actions).getByRole('button', { name: 'Explain a concept' }))
    const box = screen.getByLabelText('Ask the Tutor')
    expect(box).toHaveValue('Explain this concept: ')
    await waitFor(() => expect(box).toHaveFocus())
  })

  it('sends only the question and language, and shows the "I don\'t know" reply', async () => {
    const { user, repository } = setup()
    await askQuestion(user, 'What is momentum?')
    expect(
      await screen.findByText(/^I don't know\. I don't have any approved WS12 lessons/),
    ).toBeInTheDocument()
    expect(repository.askTutor).toHaveBeenCalledWith({
      message: 'What is momentum?',
      language: 'en',
      conversationId: null,
    })
    const thread = screen.getByRole('list', { name: 'Your chat with the Tutor' })
    expect(within(thread).getByText('What is momentum?')).toBeInTheDocument()
    expect(screen.getByText('19 of 20 questions left today')).toBeInTheDocument()
    expect(repository.trackEvent).toHaveBeenCalledWith({
      name: 'ai_question_asked',
      props: { had_source: false },
    })
    expect(screen.queryByRole('region', { name: 'Try one of these' })).not.toBeInTheDocument()
  })

  it('continues the same conversation', async () => {
    const { user, repository } = setup()
    await askQuestion(user, 'One')
    await screen.findByText(/^I don't know/)
    await askQuestion(user, 'Two')
    await waitFor(() => expect(repository.askTutor).toHaveBeenCalledTimes(2))
    expect(repository.askTutor).toHaveBeenLastCalledWith({
      message: 'Two',
      language: 'en',
      conversationId: 'conversation-1',
    })
  })

  it('shows an answer with its source', async () => {
    const { user } = setup({
      getTutorStatus: async () => ({ hasContent: true, dailyLimit: 20, usedToday: 0 }),
      askTutor: async () =>
        reply({
          kind: 'answer',
          text: 'TEST FIXTURE answer text.',
          sources: [{ id: 'chunk-1', label: 'MLS 14' }],
        }),
    })
    await askQuestion(user, 'Question')
    expect(await screen.findByText('TEST FIXTURE answer text.')).toBeInTheDocument()
    expect(screen.getByText('From MLS 14')).toBeInTheDocument()
    expect(screen.queryByText(/no approved WS12 lessons/)).not.toBeInTheDocument()
  })

  it.each([
    ['no_content', /^I don't know\. I don't have WS12 content on that yet/],
    ['not_configured', /the Tutor is not switched on/],
    ['refused_fabrication', /I can't make up lessons, quotes, statistics or testimonials/],
    ['refused_assignment', /I can't do work for you to hand in/],
  ] as const)('shows the fixed %s reply', async (kind, text) => {
    const { user } = setup({ askTutor: async () => reply({ kind }) })
    await askQuestion(user, 'Question')
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('points to a trusted adult without inventing support numbers', async () => {
    const { user } = setup({ askTutor: async () => reply({ kind: 'support' }) })
    await askQuestion(user, 'I feel terrible')
    expect(await screen.findByText(/Please talk to a trusted adult today/)).toBeInTheDocument()
    expect(screen.getByText(/go to a trusted adult straight away/)).toBeInTheDocument()
    expect(screen.getByText(/once the WS12 team has verified them/)).toBeInTheDocument()
    const thread = screen.getByRole('list', { name: 'Your chat with the Tutor' })
    expect(thread.textContent).not.toMatch(/\d{3}/)
  })

  it('shows a thinking state while waiting', async () => {
    let answer: (value: TutorReply) => void = () => undefined
    const { user } = setup({
      askTutor: () => new Promise<TutorReply>((resolve) => (answer = resolve)),
    })
    await askQuestion(user, 'Question')
    expect(await screen.findByText('The Tutor is thinking')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    answer(reply())
    await waitFor(() => expect(screen.queryByText('The Tutor is thinking')).not.toBeInTheDocument())
  })

  it('offers a retry when the Tutor could not answer', async () => {
    const askTutor = vi
      .fn()
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValueOnce(reply({ kind: 'no_content' }))
    const { user } = setup({ askTutor })
    await askQuestion(user, 'Question')
    expect(await screen.findByText(/The Tutor could not answer just now/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/^I don't know\. I don't have WS12 content/)).toBeInTheDocument()
    expect(askTutor).toHaveBeenCalledTimes(2)
    expect(askTutor.mock.calls[1]![0]).toMatchObject({ message: 'Question' })
  })

  it('keeps the box open at the daily limit so a learner in distress still gets support', async () => {
    const askTutor = vi.fn(async (question: { message: string }) => {
      if (question.message.includes('want to die')) {
        return reply({ kind: 'support', conversationId: null, usedToday: null, dailyLimit: null })
      }
      throw new AppError('rate_limited')
    })
    const { user } = setup({
      getTutorStatus: async () => ({ hasContent: false, dailyLimit: 20, usedToday: 20 }),
      askTutor,
    })
    expect(await screen.findByText(/You've used today's Tutor questions/)).toBeInTheDocument()
    expect(
      screen.getByText(/you can still tell the Tutor, or talk to a trusted adult/),
    ).toBeInTheDocument()
    expect(screen.getByText('0 of 20 questions left today')).toBeInTheDocument()
    expect(screen.getByLabelText('Ask the Tutor')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Explain a concept' })).toBeDisabled()

    await askQuestion(user, 'I want to die')
    expect(await screen.findByText(/Please talk to a trusted adult today/)).toBeInTheDocument()
    expect(screen.getByText('0 of 20 questions left today')).toBeInTheDocument()

    await askQuestion(user, 'What is momentum?')
    await waitFor(() => expect(askTutor).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(/could not answer just now/)).not.toBeInTheDocument()
    expect(screen.getByText(/You've used today's Tutor questions/)).toBeInTheDocument()
    expect(
      screen.getByText(
        "That question was not answered because today's Tutor questions are used up.",
      ),
    ).toHaveAttribute('aria-live', 'polite')
  })

  it('gives the support reply at the limit in the demo too', async () => {
    const user = userEvent.setup()
    const repository = createDemoRepository()
    for (let index = 0; index < 20; index += 1) {
      await repository.askTutor({ message: `Q${index}`, language: 'en', conversationId: null })
    }
    renderWithBackend('/app/tutor', { repository })
    expect(await screen.findByText(/You've used today's Tutor questions/)).toBeInTheDocument()
    await askQuestion(user, 'I want to take my own life')
    expect(await screen.findByText(/Please talk to a trusted adult today/)).toBeInTheDocument()
  })

  it('shows the limit message when the server says the limit is reached', async () => {
    const { user } = setup({
      askTutor: async () => {
        throw new AppError('rate_limited')
      },
    })
    await askQuestion(user, 'Question')
    expect(await screen.findByText(/You've used today's Tutor questions/)).toBeInTheDocument()
    expect(screen.queryByText(/could not answer just now/)).not.toBeInTheDocument()
  })

  it('needs a connection', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    setup()
    expect(await screen.findByText('The Tutor needs a connection.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Explain a concept' })).toBeDisabled()
  })

  it('shows a retry when the Tutor could not load', async () => {
    const getTutorStatus = vi
      .fn()
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValueOnce({ hasContent: false, dailyLimit: 20, usedToday: 0 })
    const { user } = setup({ getTutorStatus })
    expect(await screen.findByText('The Tutor could not load.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Ask the Tutor')).toBeInTheDocument()
  })

  it('works in Afrikaans', async () => {
    window.localStorage.setItem('ws12.language', 'af')
    const { user, repository } = setup()
    expect(await screen.findByText('Hallo Thabo, waaraan werk ons vandag?')).toBeInTheDocument()
    expect(
      await screen.findByText(/Die tutor het nog geen goedgekeurde WS12-lesse/),
    ).toBeInTheDocument()
    expect(repository.getTutorStatus).toHaveBeenCalledWith('af')
    await askQuestion(user, 'Wat is momentum?', { box: 'Vra die tutor', send: 'Stuur' })
    expect(await screen.findByText(/^Ek weet nie\./)).toBeInTheDocument()
    expect(repository.askTutor).toHaveBeenCalledWith(expect.objectContaining({ language: 'af' }))
  })
})

describe('AI Tutor in the demo', () => {
  it('answers honestly that it has no lessons yet', async () => {
    const user = userEvent.setup()
    renderWithBackend('/app/tutor', { repository: createDemoRepository() })
    await askQuestion(user, 'What is momentum?')
    expect(
      await screen.findByText(/^I don't know\. I don't have any approved WS12 lessons/),
    ).toBeInTheDocument()
  })
})
