import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { environment } from '../../environments/environment';
import { download } from '../download';
import { FileDrop, refuseStrayFiles } from '../file-drop';
import { warnBeforeLeaving } from '../leave-warning';
import { LoadStatus } from '../load-status/load-status';
import { today } from '../today';
import { Autosave } from './autosave';
import { BalancesStep } from './balances-step/balances-step';
import { BucketsTable } from './buckets-table/buckets-table';
import { ChecklistStep } from './checklist-step/checklist-step';
import { CsvChoices } from './csv-choices';
import { CsvContents, CsvImport } from './csv-import/csv-import';
import { AcceptedCsv, CsvPreview } from './csv-preview/csv-preview';
import { EditSteps, StepsEdit } from './edit-steps/edit-steps';
import { changeEntry, keepNames, OpenReview, OpenStep, withKeys, withUsedNames } from './entries';
import { ExcelPreview } from './excel-preview/excel-preview';
import { FileImport } from './file-import/file-import';
import { defaultName, thisMonth } from './months';
import { NetWorth } from './net-worth/net-worth';
import { NotesStep } from './notes-step/notes-step';
import { ExcelContents, ReviewExcel } from './review-excel';
import { ReviewForm } from './review-form/review-form';
import { isNotFound, MemoryReviews, reasonOf, ReviewStorage, SavedReviews } from './review-storage';
import {
  AmountEntry,
  entriesOf,
  invalidEntries,
  isDone,
  newReview,
  Review,
  ReviewDetails,
  ReviewSummary,
  savedForm,
} from './reviews';
import { SummaryStep } from './summary-step/summary-step';
import { within } from './time-limit';

/** An export waits no longer than this for the last changes to be saved, and then for the backup. */
const SAVE_WITHIN_MS = 5000;
const BACK_UP_WITHIN_MS = 10_000;

const INSTEAD_OF_INVALID =
  'The file has the last valid amount or name instead. Where there was none, an amount is blank, and an ' +
  'entry without a name is left out.';

@Component({
  // Leaving a field saves at once, so that going elsewhere right after finds everything saved.
  host: { '(focusout)': 'autosave.hurry()' },
  imports: [
    BalancesStep,
    BucketsTable,
    ChecklistStep,
    CsvImport,
    CsvPreview,
    EditSteps,
    ExcelPreview,
    FileDrop,
    FileImport,
    LoadStatus,
    NetWorth,
    NotesStep,
    ReviewForm,
    SummaryStep,
  ],
  selector: 'app-finance',
  styleUrl: './finance.scss',
  templateUrl: './finance.html',
})
export class Finance implements OnInit {
  private readonly injector = inject(Injector);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly reviewForm = viewChild(ReviewForm);
  protected readonly csvImport = viewChild(CsvImport);
  protected readonly excelImport = viewChild<FileImport<ExcelContents>>('excelImport');

  protected readonly savingAvailable = environment.savingAvailable;
  private readonly excel = inject(ReviewExcel);
  private readonly storage: ReviewStorage = this.savingAvailable
    ? inject(SavedReviews)
    : new MemoryReviews();

  protected readonly review = signal<OpenReview | undefined>(undefined);
  /** For everywhere but "Edit Steps", which also shows the names that are not valid. */
  protected readonly shown = computed(() => {
    const review = this.review();
    return review && withUsedNames(review);
  });
  protected readonly autosave = new Autosave(this.review, this.storage);
  protected readonly csvChoices = new CsvChoices(this.storage);
  protected readonly saved = computed(() => this.autosave.upToDate() && this.csvChoices.upToDate());
  /** Every Review but the open one. */
  private readonly others = signal<ReviewSummary[]>([]);
  /** The form or screen that takes the place of the Steps. */
  protected readonly form = signal<'create' | 'details' | 'steps' | 'csv' | undefined>(undefined);
  /** What the CSV preview shows. */
  protected readonly csv = signal<CsvContents | undefined>(undefined);
  /** The button that opened "Edit Steps", and the position of the Step that was open. */
  private editedFrom = { button: '', index: 0 };
  protected readonly readExcel = (file: File) => this.excel.read(file);
  /** What the Excel preview shows, which takes the place of the form for a new Review. */
  protected readonly excelContents = signal<ExcelContents | undefined>(undefined);

  protected readonly loading = signal(false);
  private readonly loadError = signal<Error | undefined>(undefined);
  protected readonly loadStatus = {
    isLoading: this.loading,
    error: this.loadError,
    reload: () => {
      // Retry goes away once it worked, and the focus with it.
      void this.load().then(() => this.recoverFocus());
      return true;
    },
  };

  protected readonly busy = signal<'switch' | 'create' | 'delete' | 'export' | undefined>(
    undefined,
  );
  /** For the same status while another Review loads as while the first does. */
  protected readonly switchStatus = {
    isLoading: computed(() => this.busy() === 'switch'),
    error: signal(undefined),
    reload: () => false,
  };
  /** The latest choice of a Review. One from before it no longer opens anything. */
  private latestSwitch = 0;
  protected readonly failure = signal('');
  protected readonly notice = signal('');
  private readonly fileOutcome = signal('');
  protected readonly exportStatus = computed(() =>
    this.busy() === 'export' ? 'Exporting…' : this.fileOutcome(),
  );

  /** The newest months first. A Review that was never saved has no id. */
  protected readonly options = computed(() => {
    const open = this.review();
    const all: (ReviewDetails & { id?: number })[] = [...this.others()];
    if (open) all.push({ ...open, id: this.autosave.id() });
    return all
      .sort(
        (a, b) =>
          b.startMonth.localeCompare(a.startMonth) ||
          b.endMonth.localeCompare(a.endMonth) ||
          (b.id ?? Infinity) - (a.id ?? Infinity),
      )
      .map(({ id, name, startMonth, endMonth }) => ({
        id,
        label:
          name === defaultName({ startMonth, endMonth })
            ? name
            : `${name} (${startMonth} to ${endMonth})`,
      }));
  });

  /** What the form starts from. */
  protected readonly details = computed<ReviewDetails>(() => {
    if (this.form() === 'details') return this.review()!;
    const months = { startMonth: thisMonth(), endMonth: thisMonth() };
    return { ...months, name: defaultName(months) };
  });

  private readonly stepKey = signal<number | undefined>(undefined);
  /** -1 if there is none. */
  protected readonly stepIndex = computed(
    () => this.shown()?.steps.findIndex(({ key }) => key === this.stepKey()) ?? -1,
  );
  protected readonly step = computed(() => this.shown()?.steps[this.stepIndex()]);
  protected readonly steps = computed(() => {
    const review = this.shown();
    return (review?.steps ?? []).map((step) => ({
      title: step.title,
      done: isDone(review!, step),
    }));
  });
  /** Whether the Step has contents that "Edit Steps" can change, besides its title. */
  protected readonly hasEntries = computed(() => {
    const step = this.step();
    return !!step && !!entriesOf(this.shown()!, step);
  });

  protected readonly invalid = computed(() => {
    const review = this.review();
    return review ? invalidEntries(review).join(', ') : '';
  });

  constructor() {
    warnBeforeLeaving(
      () =>
        this.savingAvailable
          ? !this.saved() || !!this.invalid() || this.busy() === 'export'
          : !!this.review() || this.others().length > 0,
      () => this.consequence(),
    );
    // Also where no CSV can be dropped, as leaving the page would lose entries.
    refuseStrayFiles();
    // The visitor may leave in spite of the warning.
    this.destroyRef.onDestroy(() => this.autosave.stop());
    // The message about a failed save may have come up over the field that is being filled in.
    afterRenderEffect(() => {
      const focused = document.activeElement;
      if (this.autosave.problem() && focused?.closest('.review')) {
        focused.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  ngOnInit() {
    void this.load();
  }

  private consequence() {
    if (!this.savingAvailable) return 'Your Reviews are not saved, and will be lost.';
    if (this.autosave.problem()) return 'Your last changes are not saved, and will be lost.';
    if (this.csvChoices.failed()) {
      return 'Your choices for the names in the CSV are not saved, and will be lost.';
    }
    if (!this.saved()) {
      return 'Your last change is still being saved, and you will not see whether that worked.';
    }
    return this.invalid()
      ? 'What is not valid is not saved, and will be lost.'
      : 'The Review is still being exported, and you will not get the file.';
  }

  /** Opens the most recently edited Review, or the form if there is none. */
  private async load() {
    this.loading.set(true);
    this.loadError.set(undefined);
    try {
      const list = await this.storage.list();
      for (const [index, { id }] of list.entries()) {
        const review = await this.findUnlessDeleted(id);
        if (this.destroyRef.destroyed) return;
        if (review) {
          this.others.set(list.slice(index));
          this.open(id, review);
          return;
        }
      }
      this.others.set([]);
      this.form.set('create');
    } catch (error) {
      this.loadError.set(error as Error);
    } finally {
      this.loading.set(false);
    }
  }

  private async findUnlessDeleted(id: number) {
    try {
      return await this.storage.find(id);
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }

  /** Puts a Review on screen in place of the open one. Undefined is the id of a new one. */
  private open(id: number | undefined, review: Review) {
    this.close();
    this.review.set(withKeys(review));
    this.autosave.follow(id);
    this.others.update((others) => others.filter((other) => other.id !== id));
    this.form.set(undefined);
    this.excelContents.set(undefined);
    this.show(0);
  }

  private close() {
    const review = this.review();
    const id = this.autosave.id();
    if (review && id !== undefined && this.autosave.problem() !== 'gone') {
      const { name, startMonth, endMonth } = review;
      this.others.update((others) => [...others, { id, name, startMonth, endMonth }]);
    }
    this.review.set(undefined);
    this.autosave.follow(undefined);
  }

  private show(index: number) {
    const step = this.review()?.steps[index];
    this.stepKey.set(step?.key);
    if (step?.kind === 'NET_WORTH' && !step.viewed) this.editEntry(step.key, { viewed: true });
  }

  /** Goes to a Step, with the focus on its title, so that its contents come next. */
  protected goTo(index: number) {
    if (index < 0 || index >= this.steps().length) return;
    this.notice.set('');
    this.fileOutcome.set('');
    this.show(index);
    this.focusNow('#step-title');
    const [list, title] = ['ol', '#step-title'].map((one) => this.element.querySelector(one)!);
    // On a small screen the list is above the Step, and leaves little room for it.
    if (title.getBoundingClientRect().top >= list.getBoundingClientRect().bottom) {
      title.scrollIntoView({ block: 'start' });
    }
  }

  protected edit(change: (review: OpenReview) => OpenReview) {
    this.failure.set('');
    this.review.update((review) => change(review!));
    this.autosave.changed();
  }

  protected editEntry(key: number, change: Parameters<typeof changeEntry>[2]) {
    this.edit((review) => changeEntry(review, key, change));
  }

  protected editBalance({ key, entry }: { key: number; entry: AmountEntry }) {
    this.editEntry(key, { amount: entry.amount, invalid: entry.invalid });
  }

  protected editActual({ key, entry }: { key: number; entry: AmountEntry }) {
    this.editEntry(key, { actual: entry.amount, invalid: entry.invalid });
  }

  protected editSteps({ change, focus }: StepsEdit) {
    this.edit(change);
    if (!focus) return;
    this.focusNow(focus);
    // A new Step has a title already, for typing to replace.
    const focused = document.activeElement;
    if (focused instanceof HTMLInputElement) focused.select();
  }

  protected keepNames() {
    this.review.update((review) => review && keepNames(review));
  }

  protected async switchTo(picker: HTMLSelectElement) {
    const showOpen = () => (picker.value = String(this.autosave.id() ?? ''));
    if (this.busy() && this.busy() !== 'switch') {
      showOpen();
      return;
    }
    const number = ++this.latestSwitch;
    const isLatest = () => number === this.latestSwitch && !this.destroyRef.destroyed;
    this.busy.set(undefined);
    this.clearMessages();
    const chosen = this.others().find(({ id }) => id === Number(picker.value));
    if (!chosen) return;

    this.busy.set('switch');
    try {
      const review = await this.findUnlessDeleted(chosen.id);
      if (!isLatest()) return;
      if (!review) {
        this.others.update((others) => others.filter(({ id }) => id !== chosen.id));
        this.fail(`“${chosen.name}” no longer exists. It was deleted somewhere else.`);
      } else if (await this.mayClose(isLatest)) {
        // About the Review from before, which could still be changed meanwhile.
        this.clearMessages();
        this.open(chosen.id, review);
        // A field may have had the focus by now.
        this.recoverFocus();
      }
    } catch {
      if (isLatest()) this.fail(`Could not open “${chosen.name}”. Try again.`);
    } finally {
      if (isLatest()) {
        this.busy.set(undefined);
        showOpen();
      }
    }
  }

  /** Finishes saving the open Review. Asks first if something would still be lost. */
  private async mayClose(isLatest = () => !this.destroyRef.destroyed): Promise<boolean> {
    const saved = await this.autosave.flush();
    if (!isLatest()) return false;
    const name = this.review()?.name;
    if (!saved) {
      return confirm(`Leave “${name}”? Your last changes are not saved, and will be lost.`);
    }
    return (
      !this.invalid() ||
      confirm(`Leave “${name}”? What is not valid is not saved, and will be lost.`)
    );
  }

  protected openForm(form: 'create' | 'details') {
    if (this.busy()) return;
    this.clearMessages();
    this.form.set(form);
    this.changeDetector.detectChanges();
    this.reviewForm()!.focus();
  }

  /** Opens "Edit Steps", at the place of the Step with the key if there is one. */
  protected openEditSteps(button: string, key?: number) {
    if (this.busy()) return;
    this.clearMessages();
    this.editedFrom = { button, index: this.stepIndex() };
    this.form.set('steps');
    const place = key === undefined ? '#edit-steps-title' : `#edit-${key}`;
    this.focusNow(place);
    this.element.querySelector(place)?.scrollIntoView({ block: 'start' });
  }

  /** Goes back to the Step from before, or to the one in its place if it was removed. */
  protected closeEditSteps() {
    const { button, index } = this.editedFrom;
    const last = this.steps().length - 1;
    this.show(this.step() ? this.stepIndex() : Math.min(Math.max(index, 0), last));
    this.form.set(undefined);
    this.focusNow(button);
    // Gone if the Step is another one now, without contents to edit.
    this.recoverFocus();
  }

  /** Shows what a CSV would change. If another Review is still loading, that no longer opens. */
  protected openCsv(contents: CsvContents) {
    const busy = this.busy();
    if (busy === 'create' || busy === 'delete') return;
    if (busy === 'switch') {
      this.latestSwitch++;
      this.busy.set(undefined);
    }
    this.clearMessages();
    this.csv.set(contents);
    this.form.set('csv');
    this.focusNow('#csv-title');
    this.element.querySelector('#csv-title')?.scrollIntoView({ block: 'start' });
  }

  protected acceptCsv({ change, mappings }: AcceptedCsv) {
    const { fileName } = this.csv()!.spending;
    this.edit(change);
    void this.autosave.flush();
    void this.csvChoices.remember(mappings);
    this.clearMessages();
    this.form.set(undefined);
    this.notice.set(`Replaced the Actuals with the totals from “${fileName}”.`);
    this.focusNow('#step-title');
  }

  /** Goes back to the Steps, with the focus on the button that opened the form. */
  protected closeForm() {
    const buttons = { create: '#new-review', details: '#review-details', csv: '#csv-file' };
    const button = buttons[this.form() as keyof typeof buttons];
    this.clearMessages();
    this.form.set(undefined);
    this.focusNow(button);
  }

  protected submit(details: ReviewDetails) {
    if (this.form() === 'create') return this.create(details);
    this.edit((review) => ({ ...review, ...details }));
    void this.autosave.flush();
    return this.closeForm();
  }

  /** Shows what an Excel file has, unless a new Review is about to open. */
  protected openExcel(contents: ExcelContents) {
    if (this.busy()) return;
    this.clearMessages();
    this.excelContents.set(contents);
    this.focusNow('#excel-title');
    this.element.querySelector('#excel-title')?.scrollIntoView({ block: 'start' });
  }

  /** Goes back to the form, with what was typed there. */
  protected closeExcel() {
    if (this.busy()) return;
    this.clearMessages();
    this.excelContents.set(undefined);
    this.focusNow('#excel-file');
  }

  protected async acceptExcel({ fileName, review }: ExcelContents) {
    if (this.busy()) return;
    if (!(await this.openAsNew(async () => review))) return;
    const opened = this.stepKey();
    const saved = await this.autosave.flush();
    // The visitor may be somewhere else by now.
    if (saved && opened === this.stepKey() && !this.form()) {
      this.fileOutcome.set(`Imported “${fileName}” as a new Review.`);
    }
  }

  private async create(details: ReviewDetails) {
    await this.openAsNew(async () => {
      const source = await this.newest();
      return newReview(details, source && savedForm(source));
    });
  }

  /** Opens a Review that does not exist yet, and saves it. Returns whether it did. */
  private async openAsNew(make: () => Promise<Review>): Promise<boolean> {
    this.clearMessages();
    this.busy.set('create');
    try {
      const review = await make();
      if (!(await this.mayClose())) return false;
      this.open(undefined, review);
      void this.autosave.flush();
      this.recoverFocus();
      return true;
    } catch {
      if (!this.destroyRef.destroyed) this.fail('Could not create the Review. Try again.');
      return false;
    } finally {
      this.busy.set(undefined);
    }
  }

  /** The most recently created Review, also if that was in another tab. Undefined if there is none. */
  private async newest(): Promise<Review | undefined> {
    const openId = this.autosave.id();
    if (this.review() && openId === undefined) return this.review();
    const ids = (await this.storage.list()).map(({ id }) => id);
    if (!ids.length) return undefined;
    const id = Math.max(...ids);
    return id === openId ? this.review() : this.storage.find(id);
  }

  protected async delete() {
    const review = this.review();
    if (this.busy() || !review) return;
    if (!confirm(`Delete the Review “${review.name}”? This cannot be undone.`)) return;

    this.clearMessages();
    this.busy.set('delete');
    await this.autosave.pause();
    const id = this.autosave.id();
    try {
      if (id !== undefined) await this.storage.delete(id);
    } catch (error) {
      // Already deleted somewhere else is no failure.
      if (!isNotFound(error)) {
        this.busy.set(undefined);
        this.autosave.resume();
        this.fail(`Could not delete “${review.name}”. Try again.`);
        return;
      }
    }
    if (this.destroyRef.destroyed) return;
    this.close();
    this.others.update((others) => others.filter((other) => other.id !== id));
    this.busy.set(undefined);
    this.notice.set(`Deleted “${review.name}”.`);
    this.focusNow('h1');
    await this.load();
  }

  /** Downloads the Review as it is on screen once saving and the backup are done, whether they worked or not. */
  protected async export({ key, exported }: OpenStep) {
    if (this.busy()) return;
    this.clearMessages();
    this.busy.set('export');
    const problems: string[] = [];
    try {
      problems.push(await this.finishSaving(), await this.backUp());
      const createFile = await this.excel.load();
      const invalid = this.invalid();
      const { file, isCut, importProblem } = await createFile(savedForm(this.review()!));
      if (this.destroyRef.destroyed) return;
      const name = `${today()} Finances.xlsx`;
      download(file, name);
      if (!exported) {
        this.editEntry(key, { exported: true });
        void this.autosave.flush();
      }
      if (invalid) problems.push(`Not valid: ${invalid}. ${INSTEAD_OF_INVALID}`);
      if (isCut) problems.push('A name is too long for Excel, and is cut off in the file.');
      if (importProblem) problems.push(`This file can’t be imported here again: ${importProblem}`);
      const done = `Downloaded “${name}”.`;
      if (problems.some((problem) => problem)) this.failExport(done, problems);
      else this.fileOutcome.set(done);
    } catch (error) {
      console.error(error);
      this.failExport('Could not create the Excel file. Try again.', problems);
    } finally {
      this.busy.set(undefined);
    }
  }

  private failExport(outcome: string, problems: string[]) {
    this.fail([outcome, ...problems.filter((problem) => problem)].join(' '));
  }

  /** Returns what went wrong, if anything. */
  private async finishSaving(): Promise<string> {
    const saving = Promise.all([this.autosave.flush(), this.csvChoices.save()]);
    if (!(await within(SAVE_WITHIN_MS, saving))) return 'Your last changes are still being saved.';
    // Not whether all is saved by now: what was typed while the choices were being saved is saved in a moment.
    const failed = this.autosave.problem() || this.csvChoices.failed();
    return failed ? 'Your last changes could not be saved.' : '';
  }

  /** Returns what went wrong, if anything. */
  private async backUp(): Promise<string> {
    const backup = this.storage.backUp().then(
      () => '',
      (error: unknown) => `The backup failed: ${reasonOf(error)}`,
    );
    return (await within(BACK_UP_WITHIN_MS, backup)) ?? 'The backup was not finished in time.';
  }

  protected async retry() {
    this.clearMessages();
    await Promise.all([
      this.autosave.problem() === 'gone' ? this.autosave.saveAsNew() : this.autosave.flush(),
      this.csvChoices.save(),
    ]);
    // If it worked, the button went away with the message.
    this.recoverFocus();
  }

  private clearMessages() {
    this.failure.set('');
    this.notice.set('');
    this.fileOutcome.set('');
  }

  private fail(message: string) {
    this.failure.set(message);
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      { write: () => this.element.querySelector('#failure')?.scrollIntoView({ block: 'nearest' }) },
      { injector: this.injector },
    );
  }

  /** Puts changes on screen at once, as keys pressed before the focus has moved would be lost. */
  private focusNow(selector: string) {
    this.changeDetector.detectChanges();
    this.element.querySelector<HTMLElement>(selector)?.focus();
  }

  /** Moves the focus to the Step, but only if what had it is gone. */
  private recoverFocus() {
    if (this.destroyRef.destroyed) return;
    this.changeDetector.detectChanges();
    if (document.activeElement !== document.body) return;
    // "Done" is always in view, while the title of that long screen may be far away.
    const form = this.form();
    if (form === 'steps' || form === 'csv') {
      const target = form === 'steps' ? '#done' : '#csv-title';
      this.element.querySelector<HTMLElement>(target)!.focus({ preventScroll: true });
    } else {
      const title = ['#excel-title', '#step-title'].find((one) => this.element.querySelector(one));
      this.focusNow(title ?? 'h1');
    }
  }
}
