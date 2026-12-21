import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

// The ICP flow (usePersonaFlow) must always generate strategy-mode personas.
const mockGeneratePersonasAction = vi.hoisted(() => vi.fn());

vi.mock("@/actions/generatePersonas", () => ({
  generatePersonasAction: mockGeneratePersonasAction,
}));
vi.mock("@/actions/getPersonaGenerationResult", () => ({
  getPersonaGenerationResultAction: vi.fn(),
}));
vi.mock("@/actions/getProgress", () => ({
  getProgressAction: vi.fn(),
}));
vi.mock("@/actions/generateBatchTitleAction", () => ({
  generateBatchTitleAction: vi.fn(async () => ({ title: null })),
}));
vi.mock("@ai-sdk/rsc", () => ({
  readStreamableValue: (v: unknown) => v,
}));

import { usePersonaFlow } from "../usePersonaFlow";
import { usePersonaStore } from "@/ui/stores/personaStore";
import type { Persona } from "@/domain/entities/Persona";

const strategyPersona: Persona = {
  id: "p1",
  name: "Alice Chen",
  age: 38,
  occupation: "CTO",
  educationLevel: "MSc",
  interests: ["cloud"],
  goals: ["scale"],
  conscientiousness: 80,
  neuroticism: 60,
  openness: 60,
  extraversion: 40,
  agreeableness: 30,
  values: ["security"],
  fears: ["breach"],
  communicationStyle: "direct",
  decisionStyle: "data-driven",
  pricingSensitivity: 60,
  typicalBudget: "$100/mo",
  generationMode: "strategy",
};

describe("usePersonaFlow (ICP screen)", () => {
  beforeEach(() => {
    mockGeneratePersonasAction.mockReset();
    usePersonaStore.setState({
      batches: [],
      activeBatchId: null,
      activeGenerationRunIds: [],
    });
  });

  it("generates personas in strategy mode", async () => {
    mockGeneratePersonasAction.mockResolvedValue({
      runId: "run-1",
      streamData: (async function* () {
        yield { step: "GENERATING_BACKSTORIES", completedCount: 0, totalCount: 1 };
        yield { step: "DONE", personas: [strategyPersona] };
      })(),
    });

    const { result } = renderHook(() => usePersonaFlow());

    // setCustomerProfile triggers a re-render; handleGeneratePersonas is a
    // useCallback that closes over customerProfile, so grab it after the update.
    await act(async () => {
      result.current.setCustomerProfile("B2B SaaS founders");
    });

    await act(async () => {
      result.current.handleGeneratePersonas();
    });

    // The strategy-mode request is what makes the description pipeline return
    // storytelling personas instead of the default mode.
    expect(mockGeneratePersonasAction).toHaveBeenCalledWith(
      "B2B SaaS founders",
      5,
      "strategy",
    );

    // What the caller observes once the stream reports DONE: the batch and its
    // personas are in the store and surfaced by the hook.
    await act(async () => {
      await vi.waitFor(() => {
        expect(usePersonaStore.getState().batches).toHaveLength(1);
      });
    });

    const batch = usePersonaStore.getState().batches[0];
    expect(batch.source).toBe("description");
    expect(batch.personas).toEqual([strategyPersona]);
    expect(result.current.personas).toEqual([strategyPersona]);
    expect(result.current.lastCompletedBatchId).toBe(batch.id);
  });

  it("refuses a second submit while the first run is still in flight", async () => {
    // A gate the test opens, so the run is observably mid-flight: the action
    // has not returned yet and the stream has not reached DONE.
    let openGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    mockGeneratePersonasAction.mockImplementation(async () => {
      await gate;
      return {
        runId: "run-gated",
        streamData: (async function* () {
          yield { step: "GENERATING_BACKSTORIES", completedCount: 0, totalCount: 1 };
          yield { step: "DONE", personas: [strategyPersona] };
        })(),
      };
    });

    const { result } = renderHook(() => usePersonaFlow());
    await act(async () => {
      result.current.setCustomerProfile("B2B SaaS founders");
    });

    // Two presses inside one task: this is the same-tick double click the
    // browser sends with clickCount 2. Both handlers read the state from the
    // render before either press, so only a synchronous ref can refuse the
    // second one.
    act(() => {
      result.current.handleGeneratePersonas();
      result.current.handleGeneratePersonas();
    });

    expect(mockGeneratePersonasAction).toHaveBeenCalledTimes(1);
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      openGate();
      await new Promise((r) => setTimeout(r, 300));
    });

    // A terminal state releases the guard, so the next run can start.
    expect(result.current.personas).toEqual([strategyPersona]);
    expect(result.current.isPending).toBe(false);

    mockGeneratePersonasAction.mockResolvedValue({
      runId: "run-second",
      streamData: (async function* () {
        yield { step: "DONE", personas: [strategyPersona] };
      })(),
    });
    await act(async () => {
      result.current.handleGeneratePersonas();
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(mockGeneratePersonasAction).toHaveBeenCalledTimes(2);
  });

  it("keeps the button disabled after a fast action returns, until the run settles", async () => {
    // The measured defect: the action answers in the same tick, so the old
    // guard released `isPending` while the stream was still open, and a press
    // 50 ms later started a second run.
    let releaseStream: () => void = () => {};
    const streamGate = new Promise<void>((resolve) => {
      releaseStream = resolve;
    });
    mockGeneratePersonasAction.mockResolvedValue({
      runId: "run-fast",
      streamData: (async function* () {
        yield { step: "GENERATING_BACKSTORIES", completedCount: 0, totalCount: 1 };
        await streamGate;
        yield { step: "DONE", personas: [strategyPersona] };
      })(),
    });

    const { result } = renderHook(() => usePersonaFlow());
    await act(async () => {
      result.current.setCustomerProfile("B2B SaaS founders");
    });

    await act(async () => {
      result.current.handleGeneratePersonas();
      await new Promise((r) => setTimeout(r, 300));
    });

    // The action returned and the stream is only part-way: that is the moment
    // the old code re-enabled the form.
    expect(mockGeneratePersonasAction).toHaveBeenCalledTimes(1);
    expect(result.current.personaProgress?.step).toBe("GENERATING_BACKSTORIES");
    expect(result.current.isPending).toBe(true);

    // The second press of a double-click now arrives against a live run.
    act(() => {
      result.current.handleGeneratePersonas();
    });
    expect(mockGeneratePersonasAction).toHaveBeenCalledTimes(1);

    await act(async () => {
      releaseStream();
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(result.current.personas).toEqual([strategyPersona]);
    expect(result.current.isPending).toBe(false);
  });
  it("releases the guard when a run never settles (the ceiling, not forever)", async () => {
    vi.useFakeTimers();
    try {
      // A run the backend never settles: no DONE, no ERROR, no found result.
      mockGeneratePersonasAction.mockResolvedValue({
        runId: "run-stuck",
        streamData: undefined,
      });

      const { result } = renderHook(() => usePersonaFlow());
      await act(async () => {
        result.current.setCustomerProfile("B2B SaaS founders");
      });
      await act(async () => {
        result.current.handleGeneratePersonas();
      });

      expect(result.current.isPending).toBe(true);

      // The poll budget is 300 x 2 s; the watchdog sits just past it.
      await act(async () => {
        vi.advanceTimersByTime(300 * 2000 + 60_000 + 1000);
      });

      expect(result.current.isPending).toBe(false);
      expect(result.current.error).toMatch(/timed out/i);

      // Released, so the next press is accepted rather than locked out.
      act(() => {
        result.current.handleGeneratePersonas();
      });
      expect(mockGeneratePersonasAction).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
