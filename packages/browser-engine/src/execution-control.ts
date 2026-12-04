import { createId } from '@bas/workflow-core';
import type { ExecutionState } from '@bas/workflow-core';

export class ExecutionCancelledError extends Error {
  constructor() {
    super('Execution was stopped by the user.');
    this.name = 'ExecutionCancelledError';
  }
}

type StateListener = (state: ExecutionState) => void;

export class ExecutionControl {
  readonly runId = createId('run');

  private currentState: ExecutionState = 'idle';
  private stopRequested = false;
  private pausedGate: Promise<void> | null = null;
  private releasePause: (() => void) | null = null;
  private completedSteps = 0;
  private pauseAfterNextStep = false;
  private readonly listeners = new Set<StateListener>();

  get state(): ExecutionState {
    return this.currentState;
  }

  get executedNodes(): number {
    return this.completedSteps;
  }

  onState(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  start(): void {
    if (this.stopRequested || this.currentState !== 'idle') {
      throw new ExecutionCancelledError();
    }
    this.transition('running');
  }

  pause(): void {
    if (this.currentState !== 'running') {
      throw new Error('Only a running execution can be paused.');
    }
    this.pausedGate = new Promise<void>((resolve) => {
      this.releasePause = resolve;
    });
    this.transition('paused');
  }

  resume(): void {
    if (this.currentState !== 'paused') {
      throw new Error('Only a paused execution can be resumed.');
    }
    this.pauseAfterNextStep = false;
    this.releasePausedExecution();
  }

  step(): void {
    if (this.currentState !== 'paused') {
      throw new Error('Execution must be paused before stepping.');
    }
    this.pauseAfterNextStep = true;
    this.releasePausedExecution();
  }

  private releasePausedExecution(): void {
    const release = this.releasePause;
    this.pausedGate = null;
    this.releasePause = null;
    this.transition('running');
    release?.();
  }

  stop(): void {
    if (this.isTerminal() || this.currentState === 'stopping') return;
    this.stopRequested = true;
    this.pauseAfterNextStep = false;
    this.transition('stopping');
    const release = this.releasePause;
    this.pausedGate = null;
    this.releasePause = null;
    release?.();
  }

  markStepCompleted(): void {
    this.completedSteps += 1;
    if (this.pauseAfterNextStep && this.currentState === 'running') {
      this.pauseAfterNextStep = false;
      this.pause();
    }
  }

  async checkpoint(): Promise<void> {
    if (this.stopRequested) throw new ExecutionCancelledError();
    const gate = this.pausedGate;
    if (gate) await gate;
    if (this.stopRequested) throw new ExecutionCancelledError();
  }

  async delay(durationMs: number): Promise<void> {
    const endAt = Date.now() + Math.max(0, durationMs);
    while (Date.now() < endAt) {
      await this.checkpoint();
      const remaining = endAt - Date.now();
      if (remaining <= 0) break;
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(100, remaining)));
    }
    await this.checkpoint();
  }

  complete(): void {
    if (this.stopRequested) throw new ExecutionCancelledError();
    this.transition('completed');
  }

  cancel(): void {
    this.transition('cancelled');
  }

  fail(): void {
    this.transition(this.stopRequested ? 'cancelled' : 'failed');
  }

  private isTerminal(): boolean {
    return this.currentState === 'completed'
      || this.currentState === 'failed'
      || this.currentState === 'cancelled';
  }

  private transition(state: ExecutionState): void {
    if (this.currentState === state) return;
    this.currentState = state;
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch {
        // A UI event listener must never interrupt the browser runtime.
      }
    }
  }
}
