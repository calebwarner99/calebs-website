import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Review, ReviewSummary, savedForm } from './reviews';

const REVIEWS_URL = `${environment.apiBaseUrl}/finance/reviews`;

const BACKUPS_URL = `${environment.apiBaseUrl}/backups`;

const MAPPINGS_URL = `${environment.apiBaseUrl}/finance/csv-mappings`;

export const isNotFound = (error: unknown) =>
  error instanceof HttpErrorResponse && error.status === 404;

export const isRejected = (error: unknown) =>
  error instanceof HttpErrorResponse && error.status === 400;

/** Why the backend refused, in its words if it gave a reason. */
export function reasonOf(error: unknown): string {
  const answer: unknown = error instanceof HttpErrorResponse ? error.error : undefined;
  const { detail } = (answer ?? {}) as { detail?: unknown };
  return typeof detail === 'string' && detail ? detail : 'the backend did not say why.';
}

/** What a name in a CSV stands for, in every Review: a Bucket by its name, or null to ignore it. */
export interface CsvMapping {
  /** In lower case. */
  csvName: string;
  bucket: string | null;
}

export interface ReviewStorage {
  /** The most recently edited first. A higher id was created later. */
  list(): Promise<ReviewSummary[]>;
  find(id: number): Promise<Review>;
  /** Returns the id of the new Review. */
  create(review: Review): Promise<number>;
  /** Replaces the whole Review. */
  update(id: number, review: Review): Promise<void>;
  delete(id: number): Promise<void>;
  mappings(): Promise<CsvMapping[]>;
  /** Adds these, or replaces the ones for the same names. */
  saveMappings(mappings: readonly CsvMapping[]): Promise<void>;
  /** Backs up everything that is saved, with the Reviews. */
  backUp(): Promise<void>;
}

/** Keeps Reviews in the backend's database. */
@Injectable({ providedIn: 'root' })
export class SavedReviews implements ReviewStorage {
  private readonly http = inject(HttpClient);

  /**
   * Everything waits for it, so that writes arrive in order and nothing is read from before one. That
   * also goes for an Applet that is opened again while its last change is still being saved.
   */
  private lastWrite: Promise<unknown> = Promise.resolve();

  list() {
    return this.read<ReviewSummary[]>(REVIEWS_URL);
  }

  find(id: number) {
    return this.read<Review>(`${REVIEWS_URL}/${id}`);
  }

  async create(review: Review) {
    const { id } = await this.write(() =>
      this.http.post<ReviewSummary>(REVIEWS_URL, savedForm(review)),
    );
    return id;
  }

  async update(id: number, review: Review) {
    await this.write(() => this.http.put(`${REVIEWS_URL}/${id}`, savedForm(review)));
  }

  async delete(id: number) {
    await this.write(() => this.http.delete(`${REVIEWS_URL}/${id}`));
  }

  mappings() {
    return this.read<CsvMapping[]>(MAPPINGS_URL);
  }

  async saveMappings(mappings: readonly CsvMapping[]) {
    await this.write(() => this.http.put(MAPPINGS_URL, mappings));
  }

  /** Does not wait for writes: when one hangs, there is still a backup of the rest. */
  async backUp() {
    await firstValueFrom(this.http.post(BACKUPS_URL, null));
  }

  private async read<T>(url: string): Promise<T> {
    await this.lastWrite;
    return firstValueFrom(this.http.get<T>(url));
  }

  private write<T>(send: () => Observable<T>): Promise<T> {
    const result = this.lastWrite.then(() => firstValueFrom(send()));
    this.lastWrite = result.catch(() => undefined);
    return result;
  }
}

/** Keeps Reviews until the visitor leaves, for when saving is off. Nothing is sent or stored anywhere. */
export class MemoryReviews implements ReviewStorage {
  /** The most recently edited last. */
  private readonly reviews = new Map<number, Review>();
  private lastId = 0;
  private readonly mappingsByName = new Map<string, CsvMapping>();

  async list() {
    return [...this.reviews]
      .map(([id, { name, startMonth, endMonth }]) => ({ id, name, startMonth, endMonth }))
      .reverse();
  }

  async find(id: number) {
    return this.reviews.get(id)!;
  }

  async create(review: Review) {
    this.reviews.set(++this.lastId, review);
    return this.lastId;
  }

  async update(id: number, review: Review) {
    this.reviews.delete(id);
    this.reviews.set(id, review);
  }

  async delete(id: number) {
    this.reviews.delete(id);
  }

  async mappings() {
    return [...this.mappingsByName.values()];
  }

  async saveMappings(mappings: readonly CsvMapping[]) {
    for (const mapping of mappings) this.mappingsByName.set(mapping.csvName, mapping);
  }

  /** There is nothing to back up. */
  async backUp() {}
}
