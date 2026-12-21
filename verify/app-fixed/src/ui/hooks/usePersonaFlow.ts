/**
 * Client-side driver for ICP persona generation from a written description.
 *
 * Owns the form inputs (the customer profile prompt and requested persona
 * count), the live generation progress, the resulting `personas`, and the id
 * of the batch most recently added to the store. It always requests
 * `strategy`-mode personas — rich storytelling rather than the description
 * pipeline — via `generatePersonasAction`.
 *
 * On completion it hands the run's outcome to `persistPersonaBatchForRun`,
 * which writes the batch unless another observer (the background toaster) got
 * there first, and calls `onSuccess(personas)`. When the action returns no
 * stream (remote/VPS) it stores the run id and a `useEffect` polls
 * `getProgressAction` and the generation result every two seconds for up to 300
 * attempts.
 *
 * One submit gesture starts one run. `isPending` is the submit guard, and it
 * spans the WHOLE run, not the request: the form stays disabled from the press
 * until the run reaches a terminal state (`DONE`/`ERROR` on the stream, a found
 * result or an error on the poll, a thrown action, an explicit cancel). Two
 * reasons it cannot end at the action's return:
 *
 * - a fast backend re-enables the button while the run is still going, so the
 *   second press of a double-click starts a second billed generation;
 * - two presses inside one task both run before React commits a disabled flag,
 *   so the refusal also needs a ref written synchronously at the press.
 *
 * A stuck run must not disable the form forever, so the guard also releases
 * itself after `RUN_GUARD_TIMEOUT_MS`. That ceiling matches the poll loop's own
 * budget (300 attempts x 2 s), and the release shows the same timeout error a
 * poll run shows, so the user sees one story, not two.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Persona } from '@/domain/entities/Persona'
import { generatePersonasAction } from '@/actions/generatePersonas'
import { getPersonaGenerationResultAction } from '@/actions/getPersonaGenerationResult'
import { getProgressAction } from '@/actions/getProgress'
import { usePersonaStore } from '@/ui/stores/personaStore'
import { readStreamableValue } from '@ai-sdk/rsc'
import { persistPersonaBatchForRun } from '@/lib/personaRunOutcome'
import { track } from '@/lib/funnel'

export type PersonaProgressStep = 'BRAINSTORMING_PERSONAS' | 'GENERATING_BACKSTORIES' | 'ADDING_BEHAVIORAL_DEPTH' | 'GENERATING_INSIGHTS' | 'DONE' | 'ERROR'

/**
 * The longest a single run may hold the submit guard.
 *
 * It matches the remote poll loop's own limit (300 attempts, 2 s apart), so the
 * watchdog and the poll timeout fire together. The cost of the ceiling: a run
 * that hangs with no terminal signal keeps the form locked for eleven minutes.
 * The alternative, releasing sooner, is what lets a second press start a second
 * run, which is the defect this guard exists to stop.
 */
const RUN_GUARD_TIMEOUT_MS = 300 * 2000 + 60_000

export interface PersonaProgress {
  step: PersonaProgressStep
  streamingText?: string
  personaName?: string
  completedCount?: number
  totalCount?: number
  completedSubSteps?: number
  totalSubSteps?: number
  personas?: Persona[]
  error?: string
}

export function usePersonaFlow(onSuccess?: (personas: Persona[]) => void) {
  const [customerProfile, setCustomerProfile] = useState('')
  const [personaCount, setPersonaCount] = useState(5)
  const [personas, setPersonas] = useState<Persona[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, setIsPending] = useState(false)
  const [personaProgress, setPersonaProgress] = useState<PersonaProgress | null>(null)
  const [lastCompletedBatchId, setLastCompletedBatchId] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  /**
   * Set synchronously by the press, cleared only at a terminal state. React
   * state cannot do this job: two presses in one task both read `isPending`
   * as false, because the re-render that disables the button comes later.
   */
  const runInFlightRef = useRef(false)
  const guardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** End the guard: the run settled, the user cancelled, or the ceiling hit. */
  const releaseRunGuard = useCallback(() => {
    runInFlightRef.current = false
    if (guardTimerRef.current) {
      clearTimeout(guardTimerRef.current)
      guardTimerRef.current = null
    }
    setIsPending(false)
  }, [])

  /** Start the guard: one run is in flight until it settles or the ceiling hits. */
  const armRunGuard = useCallback(() => {
    runInFlightRef.current = true
    if (guardTimerRef.current) clearTimeout(guardTimerRef.current)
    guardTimerRef.current = setTimeout(() => {
      guardTimerRef.current = null
      if (!runInFlightRef.current) return
      runInFlightRef.current = false
      setIsPending(false)
      if (mountedRef.current) {
        setError('Persona generation timed out. Please try again.')
        setPersonaProgress(null)
        abortControllerRef.current = null
      }
    }, RUN_GUARD_TIMEOUT_MS)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      // An unmounted form holds no run: the ref dies with the hook, and the
      // watchdog timer would otherwise keep firing for eleven minutes.
      if (guardTimerRef.current) {
        clearTimeout(guardTimerRef.current)
        guardTimerRef.current = null
      }
      runInFlightRef.current = false
    }
  }, [])

  const handleCancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setPersonaProgress(null)
    setError('Persona generation cancelled')
    releaseRunGuard()
  }, [releaseRunGuard])

  const handleClearProgress = useCallback(() => {
    setPersonaProgress(null)
    abortControllerRef.current = null
    releaseRunGuard()
  }, [releaseRunGuard])

  const [runId, setRunId] = useState<string | null>(null)

  useEffect(() => {
    if (!runId) return

    const controller = abortControllerRef.current
    let cancelled = false
    let progressInterval: ReturnType<typeof setInterval> | null = null

    const pollProgress = async () => {
      if (controller?.signal.aborted || !mountedRef.current || cancelled) return
      try {
        const p = await getProgressAction(runId)
        if (p.found && p.progress && mountedRef.current) {
          setPersonaProgress({
            step: (p.progress.step as PersonaProgressStep) || 'BRAINSTORMING_PERSONAS',
            streamingText: p.progress.streamingText,
            personaName: p.progress.personaName,
            completedCount: p.progress.completedCount ?? p.progress.completedResponses,
            totalCount: p.progress.totalCount ?? p.progress.totalResponses,
          })
        }
      } catch { /* non-critical */ }
    }
    pollProgress()
    progressInterval = setInterval(pollProgress, 2000)

    ;(async () => {
      for (let attempt = 0; attempt < 300; attempt++) {
        if (controller?.signal.aborted || !mountedRef.current || cancelled) break
        await new Promise((r) => setTimeout(r, 2000))

        try {
          const pollResult = await getPersonaGenerationResultAction(runId)
          if (!pollResult.found) continue

          cancelled = true
          if (progressInterval) clearInterval(progressInterval)

          // Don't removeActiveGeneration here — the background toaster
          // (PersonaProgressToaster) detects completion independently and
          // owns cleanup. The runId stays in activeGenerationRunIds until
          // the toast is dismissed or the user explicitly cancels.

          if (pollResult.error) {
            if (mountedRef.current) {
              setError(pollResult.error)
              setPersonaProgress(null)
              abortControllerRef.current = null
            }
            releaseRunGuard()
            return
          }

          if (pollResult.personas && pollResult.personas.length > 0) {
            const batch = await persistPersonaBatchForRun({
              runId,
              personas: pollResult.personas,
              source: 'description',
              description: customerProfile,
              fallbackLabel: `"${customerProfile.slice(0, 40)}${customerProfile.length > 40 ? '...' : ''}"`,
            })
            if (mountedRef.current) {
              // Null means another observer already wrote this run's batch, so
              // its id is not ours to remember.
              if (batch) setLastCompletedBatchId(batch.id)
              setPersonas(pollResult.personas)
              setPersonaProgress({ step: 'DONE', personas: pollResult.personas, completedCount: pollResult.personas.length, totalCount: pollResult.personas.length })
              abortControllerRef.current = null
            }
            if (onSuccess) onSuccess(pollResult.personas)
            releaseRunGuard()
            return
          }
        } catch { /* retry */ }
      }

      // Only report a timeout, and only release the guard, for THIS run. A
      // cleanup means a newer run replaced this one, and that run owns the
      // guard: releasing here would unlock the form under it.
      if (!cancelled && !controller?.signal.aborted) {
        if (progressInterval) clearInterval(progressInterval)
        if (mountedRef.current) {
          setError('Persona generation timed out. Please try again.')
          setPersonaProgress(null)
          abortControllerRef.current = null
        }
        releaseRunGuard()
      }
    })()

    return () => {
      cancelled = true
      if (progressInterval) clearInterval(progressInterval)
    }
  }, [runId, customerProfile, onSuccess, releaseRunGuard])

  const handleGeneratePersonas = useCallback((promptOverride?: string) => {
    const prompt = promptOverride ?? customerProfile
    if (!prompt.trim()) return
    // The synchronous refusal. It catches the second press of a double-click
    // that lands before the disabled flag renders, and the second submit of a
    // gesture whose first action already returned.
    if (runInFlightRef.current) return

    setError(null)
    setRunId(null)
    setLastCompletedBatchId(null)
    const controller = new AbortController()
    abortControllerRef.current = controller
    setPersonaProgress({ step: 'BRAINSTORMING_PERSONAS' })
    armRunGuard()
    setIsPending(true)

    ;(async () => {
      try {
        // The ICP flow always generates strategy-mode personas — rich
        // storytelling built on representative assumptions.
        const result: any = await generatePersonasAction(prompt, personaCount, 'strategy')
        const streamData = result.streamData
        const id = result.runId as string | undefined
        // After the action, not before: only a run the server accepted has an
        // id, and that id is what joins this event to its run_completed.
        track({ name: 'run_started', source: 'description', runId: id, personaCount })
        // The action returning is not the run ending: `isPending` stays on
        // until a terminal state, so a second press cannot start a second run.

        if (id) {
          usePersonaStore.getState().addActiveGeneration(id)
        }

        if (streamData) {
          for await (const update of readStreamableValue<any>(streamData)) {
            if (!update) continue

            if (update.step === 'ERROR') {
              if (mountedRef.current) {
                setError(update.error)
                setPersonaProgress(null)
                abortControllerRef.current = null
              }
              releaseRunGuard()
              return
            }

            if (update.step === 'DONE') {
              const label = promptOverride
                ? promptOverride.slice(0, 60)
                : customerProfile.slice(0, 40)
              const fallbackLabel = `"${label}${label.length >= 60 ? '...' : ''}"`
              const batch = await persistPersonaBatchForRun({
                runId: id,
                personas: update.personas!,
                source: 'description',
                description: promptOverride || customerProfile,
                fallbackLabel,
              })
              if (mountedRef.current) {
                if (batch) setLastCompletedBatchId(batch.id)
                setPersonas(update.personas)
                setPersonaProgress({ step: 'DONE', personas: update.personas, completedCount: update.personas!.length, totalCount: update.personas!.length })
                abortControllerRef.current = null
              }
              if (onSuccess) onSuccess(update.personas)
              releaseRunGuard()
              return
            }

            if (mountedRef.current) {
              setPersonaProgress(update as PersonaProgress)
            }
          }
        } else if (id) {
          setRunId(id)
        }
        // A run with no id never started (the action refused it), and a stream
        // that ends with no DONE or ERROR is a failed run: either way this
        // attempt is over, so release rather than hold the form to the ceiling.
        if (!id) releaseRunGuard()
      } catch (err) {
        if (mountedRef.current && !controller.signal.aborted) {
          setError((err as Error).message)
          setPersonaProgress(null)
          abortControllerRef.current = null
        }
        releaseRunGuard()
      }
    })()
  }, [customerProfile, personaCount, onSuccess, armRunGuard, releaseRunGuard])

  return {
    customerProfile,
    setCustomerProfile,
    personaCount,
    setPersonaCount,
    personas,
    setPersonas,
    error,
    setError,
    isPending,
    personaProgress,
    lastCompletedBatchId,
    handleGeneratePersonas,
    handleCancel,
    handleClearProgress,
  }
}
