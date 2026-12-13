/**
 * Valid payloads for the stub, copied from the app's own types so a flow worker
 * does not have to re-derive them.
 *
 * `stubPersona()` matches `PersonaSchema` in `src/domain/entities/Persona.ts`.
 * The Big Five are FLAT numbers 0-100 (`openness`, not `personality.openness`),
 * and `educationLevel`, `interests`, `values`, `fears`, `communicationStyle`
 * and `decisionStyle` are required. A persona missing them is dropped before it
 * renders, so the run looks broken when only the fixture is wrong.
 */

/** One persona the UI accepts. Override any field with `overrides`. */
export function stubPersona(overrides = {}) {
  return {
    id: "stub-persona-1",
    name: "Stub Persona",
    age: 34,
    occupation: "Marketing lead",
    educationLevel: "Bachelor's degree",
    interests: ["category design", "running"],
    goals: ["grow qualified pipeline"],
    conscientiousness: 72,
    neuroticism: 38,
    openness: 64,
    extraversion: 51,
    agreeableness: 66,
    values: ["clarity", "craft"],
    fears: ["wasting budget on the wrong message"],
    communicationStyle: "direct, examples first",
    decisionStyle: "data-driven, asks for proof",
    decisionRole: "influencer",
    currentAlternative: "a spreadsheet and gut feel",
    switchingTrigger: "one clear before-and-after from a peer company",
    backstory: "Runs demand generation for a 40-person B2B SaaS company. Owns the pipeline number.",
    generationMode: "research",
    ...overrides,
  };
}

/** The body `GET /api/vps/persona-result` answers for a completed run. */
export function personaResult(overrides = {}) {
  return { found: true, personas: [stubPersona()], error: null, completedAt: new Date().toISOString(), ...overrides };
}

/** The body `GET /api/vps/analyze-result` answers for a completed run. */
export function analysisResult(overrides = {}) {
  return {
    found: true,
    analyses: [],
    error: null,
    completedAt: new Date().toISOString(),
    synthesis: null,
    artifactProfile: null,
    ...overrides,
  };
}

/** The body `GET /api/vps/analyze-progress` answers while a run is working. */
export function progress(step = "DONE") {
  return { found: true, progress: { step } };
}

/** The body `GET /api/vps/analyze-progress` answers when the run is unknown. */
export const NOT_FOUND = { found: false };

/** The body `POST /api/vps/generate-personas` and `/analyze` answer with. */
export function started(runId) {
  return { runId };
}

/** The body `POST /api/vps/requests` answers with on a successful cancel. */
export const CANCELLED = { success: true, message: "Request cancelled." };
