/**
 * Cancel one analysis run, from any analysis surface.
 *
 * A cancel has two halves and they must not be separated: tell the backend to
 * stop the work, then mark the durable record CANCELLED. One call does both so
 * a new surface cannot wire its button to a half-cancel.
 *
 * Remote mode is the case this exists for. `cancelRequestAction` POSTs the run
 * id to the VPS `/api/vps/requests`, so the abort reaches the server that is
 * doing the work; locally it aborts that process's own request.
 *
 * If the backend call fails the record is still marked CANCELLED. The user's
 * intent is to stop watching the run, and leaving it IN_PROGRESS forever is the
 * defect this fixes. The failure is returned rather than thrown, so the caller
 * can say the server did not confirm.
 *
 * No funnel event is emitted. `markCancelled` writes none, and the terminal
 * writers refuse a record that is already CANCELLED, so a cancelled run gets no
 * `run_completed` and no `run_failed`.
 */
import { cancelRequestAction } from '@/actions/cancelRequest'
import { useAnalysisStore } from '@/ui/stores/analysisStore'

export interface CancelOutcome {
  /** True when the backend confirmed it stopped the run. */
  stopped: boolean
  message: string
}

export async function cancelAnalysisRun(analysisId: string): Promise<CancelOutcome> {
  // Mark the record FIRST, before the network call. The click and the backend
  // confirm are not instant: a server action can take seconds to compile on a
  // cold dev server, and an answer that arrives in that window would complete
  // the run the user just stopped. The user's intent wins the race, and every
  // poller stops at once because the record is no longer IN_PROGRESS.
  useAnalysisStore.getState().markCancelled(analysisId)

  let stopped = false
  let message = 'Analysis cancelled'

  try {
    const response = await cancelRequestAction(analysisId)
    stopped = Boolean(response && response.success)
    if (response && response.message) message = response.message
  } catch (err) {
    message = 'Cancelled here, but the server did not confirm: ' + (err as Error).message
  }

  return { stopped, message }
}
