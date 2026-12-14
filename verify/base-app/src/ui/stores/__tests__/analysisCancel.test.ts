/**
 * A cancelled run is final.
 *
 * These are the cases a user can reach but the browser flow cannot drive fast
 * enough: cancelling twice, and an answer that arrives after the user has
 * already stopped the run. Both must leave the record CANCELLED and emit NO
 * run_completed and NO run_failed for that runId.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAnalysisStore } from '../analysisStore'
import type { ArtifactAnalysis } from '@/domain/entities/ArtifactAnalysis'

const track = vi.fn()
vi.mock('@/lib/funnel', () => ({ track: (...args: unknown[]) => track(...args) }))

function record(overrides?: Partial<ArtifactAnalysis>): ArtifactAnalysis {
  return {
    id: 'run-1',
    inputKind: 'text',
    label: 'brief.md',
    text: 'Feature brief body.',
    sourceFiles: [],
    url: '',
    name: 'Analysis — brief.md',
    status: 'IN_PROGRESS',
    createdAt: new Date().toISOString(),
    ...overrides,
  } as ArtifactAnalysis
}

describe('cancelling an analysis run', () => {
  beforeEach(() => {
    track.mockClear()
    useAnalysisStore.setState({ analyses: [record()], dismissedAnalysisIds: [] })
  })

  it('marks the record CANCELLED and emits no terminal event', () => {
    useAnalysisStore.getState().markCancelled('run-1')

    const saved = useAnalysisStore.getState().getAnalysis('run-1')
    expect(saved?.status).toBe('CANCELLED')
    expect(saved?.completedAt).toBeTruthy()
    expect(track).not.toHaveBeenCalled()
  })

  it('cancelling twice is a no-op, so the first terminal state wins', () => {
    useAnalysisStore.getState().markCancelled('run-1')
    const first = useAnalysisStore.getState().getAnalysis('run-1')?.completedAt

    useAnalysisStore.getState().markCancelled('run-1')

    const saved = useAnalysisStore.getState().getAnalysis('run-1')
    expect(saved?.status).toBe('CANCELLED')
    expect(saved?.completedAt).toBe(first)
    expect(track).not.toHaveBeenCalled()
  })

  it('an answer that arrives after the cancel cannot revive the run', () => {
    useAnalysisStore.getState().markCancelled('run-1')

    useAnalysisStore.getState().markComplete('run-1', [{ personaId: 'p1' }] as never, null, null)

    const saved = useAnalysisStore.getState().getAnalysis('run-1')
    expect(saved?.status).toBe('CANCELLED')
    expect(track).not.toHaveBeenCalled()
  })

  it('a failure that arrives after the cancel cannot overwrite it', () => {
    useAnalysisStore.getState().markCancelled('run-1')

    useAnalysisStore.getState().markError('run-1', 'fetch failed')

    const saved = useAnalysisStore.getState().getAnalysis('run-1')
    expect(saved?.status).toBe('CANCELLED')
    expect(saved?.error).toBeUndefined()
    expect(track).not.toHaveBeenCalled()
  })

  it('cancelling a run that already completed keeps it COMPLETED', () => {
    useAnalysisStore.getState().markComplete('run-1', [{ personaId: 'p1' }] as never, null, null)
    expect(useAnalysisStore.getState().getAnalysis('run-1')?.status).toBe('COMPLETED')
    track.mockClear()

    useAnalysisStore.getState().markCancelled('run-1')

    expect(useAnalysisStore.getState().getAnalysis('run-1')?.status).toBe('COMPLETED')
  })

  it('still emits run_completed once for a run nobody cancelled', () => {
    useAnalysisStore.getState().markComplete('run-1', [{ personaId: 'p1' }] as never, null, null)

    expect(useAnalysisStore.getState().getAnalysis('run-1')?.status).toBe('COMPLETED')
    expect(track).toHaveBeenCalledTimes(1)
    expect(track.mock.calls[0][0]).toMatchObject({ name: 'run_completed', runId: 'run-1' })
  })
})
