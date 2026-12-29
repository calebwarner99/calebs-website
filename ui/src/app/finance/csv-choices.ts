import { computed, signal } from '@angular/core';
import { CsvMapping, ReviewStorage } from './review-storage';

/** Reading a CSV waits no longer than this for the choices from before. */
const LOAD_WITHIN_MS = 5000;

export interface EarlierChoices {
  mappings: readonly CsvMapping[];
  /** Whether some may be missing. */
  failed: boolean;
}

/** Remembers what the visitor chose for the names in a CSV, for every Review. */
export class CsvChoices {
  private readonly unsaved = signal<readonly CsvMapping[]>([]);
  /** Whether the last attempt to save failed. */
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly upToDate = computed(() => !this.unsaved().length);

  constructor(private readonly storage: ReviewStorage) {}

  async load(): Promise<EarlierChoices> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), LOAD_WITHIN_MS);
    });
    const saved = await Promise.race([this.storage.mappings().catch(() => undefined), late]);
    clearTimeout(timer);
    return { mappings: replaceSame(saved ?? [], this.unsaved()), failed: !saved };
  }

  /** Saves these, and any from before that could not be saved. */
  async remember(mappings: readonly CsvMapping[]) {
    this.unsaved.update((unsaved) => replaceSame(unsaved, mappings));
    await this.save();
  }

  /** Returns whether everything is saved. */
  async save(): Promise<boolean> {
    if (this.saving()) return false;
    this.saving.set(true);
    try {
      // Also what is chosen meanwhile.
      while (!this.upToDate()) {
        const sent = this.unsaved();
        await this.storage.saveMappings(sent);
        this.unsaved.update((unsaved) => unsaved.filter((mapping) => !sent.includes(mapping)));
      }
      this.failed.set(false);
      return true;
    } catch {
      this.failed.set(true);
      return false;
    } finally {
      this.saving.set(false);
    }
  }
}

const replaceSame = (list: readonly CsvMapping[], by: readonly CsvMapping[]) => [
  ...list.filter(({ csvName }) => !by.some((other) => other.csvName === csvName)),
  ...by,
];
