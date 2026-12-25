import { Injectable } from '@angular/core';

/** How long the toast of a refusal stays. */
export const REFUSAL_LIFE_MS = 8000;

/**
 * When each refusal was last told, by the code it was worded as. Without a connection every read of
 * every section fails, and the one toast on screen already says why.
 */
@Injectable({ providedIn: 'root' })
export class ToldRefusals {
  // `performance.now`: like the toast's own timer, it does not follow a clock that is set anew.
  private readonly toldAt = new Map<string, number>();

  record(code: string): void {
    this.toldAt.set(code, performance.now());
  }

  /** The toasts are cleared, so none of them says anything any more. */
  forget(): void {
    this.toldAt.clear();
  }

  /** Less than a toast's life ago: that toast still stands, unless it was closed by hand. */
  toldRecently(code: string): boolean {
    const toldAt = this.toldAt.get(code);
    return toldAt !== undefined && performance.now() - toldAt < REFUSAL_LIFE_MS;
  }
}
