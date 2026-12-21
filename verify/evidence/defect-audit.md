# Funnel defect audit — read from source only

Tree audited: `/Users/jeremykamber/Developer/repos/kynd` (branch `dev`, uncommitted), read-only.
No server was started; no browser was run. Every claim below is quoted from the live `src/`.

| defect | holds/refuted | file:line | quoted code |
| --- | --- | --- | --- |
| 1. CANCELLED is unreachable from any user control | **holds** | `src/ui/stores/analysisStore.ts:117-128` | `markCancelled: (id) => set((state) => ({ analyses: state.analyses.map((a) => a.id === id ? { ...a, status: 'CANCELLED' as AnalysisStatus, completedAt: new Date().toISOString() } : a) }))` |
| 1a. Its only caller reads a server stream step | **holds** | `src/ui/hooks/useAnalysisFlow.ts:174-176` | `if (update.step === 'CANCELLED') { clearScreenshotPoll(); useAnalysisStore.getState().markCancelled(analysisId)` |
| 1b. Server emits CANCELLED only on its abort signal | **holds** | `src/actions/analyzeArtifactAction.ts:106`, `:193`, `:198` | `stream.done({ step: "CANCELLED", requestId: id });` — gated on `abortSignal.aborted`, from `cancellationManager.createRequest(id)` (`:84`) |
| 1c. Abort signal is tripped only by `cancelRequestAction` | **holds** | `src/actions/cancelRequest.ts:14` | `const cancelled = cancellationManager.cancelRequest(requestId);` |
| 1d. `cancelRequestAction`'s only caller is `handleCancel`, which nothing in the UI calls | **holds** | `src/ui/hooks/useAnalysisFlow.ts:72-84` | `const handleCancel = async () => { ... if (currentRequestId) { await cancelRequestAction(currentRequestId) } ... }` — no UI component references `handleCancel`; `AnalysisProvider`/`useAnalysis` is not mounted anywhere |
| 1e. Even `handleCancel` never writes CANCELLED (it aborts locally and sets an error string) | **holds** | `src/ui/hooks/useAnalysisFlow.ts:80-83`, `:168-171` | `setError('Analysis cancelled by user')`; stream loop: `if (controller.signal.aborted) { clearScreenshotPoll(); return }` before the `CANCELLED` branch |
| 1f. Remote/VPS path never delivers CANCELLED to the client | **holds** | `src/actions/analyzeArtifactAction.ts:217-240`; `src/app/api/vps/analyze/route.ts:150-152,223-227` | `return { streamData: undefined as unknown as StreamableValue, requestId: data.runId }`; VPS route stores `analysisResultStore.saveError(id, "Request was cancelled")` with no `CANCELLED` stream step → client polls `getAnalysisResultAction` and calls `markError`, not `markCancelled` |
| 1g. `personaRunOutcome.ts` has no CANCELLED path | **holds** | `src/lib/personaRunOutcome.ts:85,111` | only `track({ name: 'run_completed', ... })` and `track({ name: 'run_failed', ... })`; no CANCELLED status exists for persona runs |
| 2. Dedupe guard for a run is per-tab, not cross-tab | **holds** | `src/ui/stores/analysisStore.ts:80,97` | `const startedInFlight = get().getAnalysis(id)?.status === 'IN_PROGRESS'` … `if (startedInFlight) track({ name: 'run_completed', source: 'analysis', runId: id, personaCount: responses.length })` |
| 2a. Store persistence has no cross-tab sync | **holds** | `src/ui/stores/analysisStore.ts:139`; `src/infrastructure/services/indexedDBStorage.ts:13-24` | `storage: createJSONStorage(() => indexedDBStorage)` — plain `idb-keyval` get/set/del, no listener. Repo-wide grep finds no `BroadcastChannel`, no `storage` event listener |
| 2b. Persona dedupe guard is also per-tab module memory + in-tab store read | **holds** | `src/lib/personaRunOutcome.ts:32,65-66,114-115` | `const namingInFlight = new Set<string>()`; `if (namingInFlight.has(runId) || hasBatchForRun(runId)) return null`; `usePersonaStore.getState().batches.some((b) => b.runId === runId)` |
| 3. Double-click submit has no re-entrancy latch in `usePersonaFlow` | **holds** | `src/ui/hooks/usePersonaFlow.ts:170-180` | `const handleGeneratePersonas = useCallback((promptOverride?: string) => { const prompt = promptOverride ?? customerProfile; if (!prompt.trim()) return; ... setPersonaProgress({ step: 'BRAINSTORMING_PERSONAS' }); setIsPending(true);` — no ref latch; `setIsPending(false)` at `:192` fires as soon as the action returns, re-enabling the button mid-run |
| 3a. Only guard is React `disabled` (`isPending`), which a same-tick double click bypasses | **holds** | `src/ui/dashboard/components/views/SetupView.tsx:148-149`; `src/components/custom/PersonaSurveyForm.tsx:274-275` | `disabled={!personaFlow.customerProfile.trim() || personaFlow.isPending}` / `onClick={() => personaFlow.handleGeneratePersonas()}`; `onClick={handleSubmit}` / `disabled={!isComplete || isPending}` |
| 3b. Interview variant has the same gap | **holds** | `src/ui/hooks/useInterviewPipeline.ts:166-175`; `src/ui/interviews/InterviewUploadClient.tsx:317-318` | `const handleSubmit = useCallback(() => { if (files.length === 0) return; ... setIsPending(true)` — no ref latch; `setIsPending(false)` at `:191`; button `disabled={files.length === 0 || isPending}` |
| 3c. Live tree has no `runInFlightRef` (the fixed reference copy adds one) | **holds** | grep over live `src/` returns nothing; reference copy `verify/app-fixed/src/ui/hooks/usePersonaFlow.ts:84` | `const runInFlightRef = useRef(false)` — `runInFlightRef.current` is absent from the live shipped tree |
| 4. Generic HTTP adapter posts no identity field | **holds** | `src/infrastructure/analytics/HttpAnalyticsAdapter.ts:29` | `const body = JSON.stringify({ ...event, sentAt: new Date().toISOString() })` — body is the `FunnelEvent` fields (`name`, `source`, `runId`, `personaCount`, `reason`, `cta`) plus `sentAt`; no `distinct_id` |
| 4a. Caveat: PostHog adapter is preferred when a key is set, and it does send `distinct_id` | **holds** | `src/lib/funnel.ts:31`; `src/infrastructure/analytics/PostHogAnalyticsAdapter.ts:59-67` | `provider = createPostHogAnalyticsProvider() ?? createAnalyticsProvider()`; `toPostHogBody` returns `{ api_key, event, distinct_id: id, properties, timestamp }` |
| 5. `source` is `"description"` for both survey and freeform | **holds** | `src/ui/hooks/usePersonaFlow.ts:191` | `track({ name: 'run_started', source: 'description', runId: id, personaCount })` |
| 5a. Survey and freeform both enter the same hook call | **holds** | `src/ui/dashboard/components/views/SetupView.tsx:33-36,149` | survey: `const handleSurveySubmit = (survey: PersonaSurvey) => { const prompt = surveyToPrompt(survey); personaFlow.handleGeneratePersonas(prompt) }`; freeform: `onClick={() => personaFlow.handleGeneratePersonas()}` |
| 5b. Other `run_started` sites | **holds** | `src/ui/hooks/useInterviewPipeline.ts:190`; `src/ui/hooks/useAnalysisFlow.ts:131` | interviews: `track({ name: 'run_started', source: 'interviews', runId: id, personaCount })`; analysis: `track({ name: 'run_started', source: 'analysis', runId: analysisId, personaCount: personas.length })` |

## Detail on defect 1 (CANCELLED)

Every writer of the `CANCELLED` analysis status:

- `src/ui/stores/analysisStore.ts:117-128` — `markCancelled`, the only store mutation that writes `status: 'CANCELLED'`.
- `src/domain/entities/ArtifactAnalysis.ts:8,17` — the type only (`AnalysisStatus` union).
- Display-only references: `src/app/(app)/dashboard/analyses/page.tsx:47,625`, `src/app/(app)/dashboard/analyses/[id]/page.tsx:326,328`, `src/components/custom/AnalysisToaster.tsx:66,254`.
- Server-side `stream.done({ step: "CANCELLED" })`: `src/actions/analyzeArtifactAction.ts:106,193,198` (local stream only, gated on `abortSignal.aborted`).

Call chain needed for a user to reach it:
`markCancelled` ← `useAnalysisFlow.ts:176` ← `update.step === 'CANCELLED'` ← `analyzeArtifactAction` local stream ← `abortSignal.aborted` ← `cancellationManager.cancelRequest` ← `cancelRequestAction` ← `useAnalysisFlow.handleCancel` ← **no caller in the UI**.

`handleCancel` is returned from `useAnalysisFlow` (`:311`) and exposed through `AnalysisProvider` (`:24,39`), but:
- `src/app/(app)/dashboard/analyses/page.tsx:610-639` uses `useAnalysisFlow` directly and never calls `handleCancel`.
- `src/ui/dashboard/components/views/AudienceView.tsx:62-63` uses only `handleAnalyzeArtifact`.
- `AnalysisProvider` is never mounted; `useAnalysis` is never called anywhere in `src/`.

No button, menu, or keyboard path writes `CANCELLED`.

## Detail on defect 2 (two tabs → two `run_completed`)

The `analysisStore` guard is `startedInFlight` — a per-call read of this tab's in-memory zustand
state (`analysisStore.ts:80`). The store persists to IndexedDB (`:131,139`) through plain
`idb-keyval` (`indexedDBStorage.ts`), with no `BroadcastChannel`, no `storage` event listener and
no rehydration/sync listener anywhere in `src/`. Zustand `persist` does not subscribe to other
tabs. So each tab holds its own copy: two tabs observing one run each see `IN_PROGRESS` and each
emit `run_completed`. The persona path's guard (`personaRunOutcome.ts:32,65,114`) is likewise a
module-level `Set` plus an in-tab store read, so it is per-tab too.

## Detail on defect 3 (double-click)

`handleGeneratePersonas` (`usePersonaFlow.ts:170-249`) and the interview `handleSubmit`
(`useInterviewPipeline.ts:166-253`) have no ref, promise latch, or in-flight boolean checked at
entry. `setIsPending(true)` is React state, committed on the next render; two clicks dispatched
before that render both read `isPending === false` and both enter the async IIFE. The start lines:
`usePersonaFlow.ts:170-180` and `useInterviewPipeline.ts:166-175`; `setIsPending(false)` runs at
`usePersonaFlow.ts:192` and `useInterviewPipeline.ts:191` right after the action returns, which
also re-enables the button while the run is still streaming. The fixed reference copy at
`verify/app-fixed/src/ui/hooks/usePersonaFlow.ts:84` introduces `runInFlightRef`; that symbol does
not exist in the live tree.

## Verify commands used

- `grep -rn "CANCELLED" src/ --include=*.ts --include=*.tsx`
- `grep -rn "markCancelled" src/ --include=*.ts --include=*.tsx`
- `grep -rn "handleCancel" src/ --include=*.ts --include=*.tsx`
- `grep -rn "cancelRequestAction" src/ --include=*.ts --include=*.tsx`
- `grep -rn "BroadcastChannel\|addEventListener('storage'\|onstorage" src/`
- `grep -rn "track(" src/ --include=*.ts --include=*.tsx`
- `grep -rn "runInFlightRef" src/` (no matches in live tree)

audit complete
