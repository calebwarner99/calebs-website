import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';
import { UnusableFile } from '../unusable-file';

/** Reads a file that is chosen here, or given to `open` when it is dropped elsewhere. */
@Component({
  selector: 'app-file-import',
  styleUrl: './file-import.scss',
  templateUrl: './file-import.html',
})
export class FileImport<T> {
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly title = input.required<string>();
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  /** As the attribute of a file input. */
  readonly accept = input.required<string>();
  /** Throws UnusableFile for a file it can't read. */
  readonly reader = input.required<(file: File) => Promise<T>>();
  /** Never after the visitor went elsewhere. */
  readonly read = output<T>();

  protected readonly reading = signal(false);
  protected readonly problem = signal('');
  /** The latest file. One from before it is no longer of interest. */
  private latest = 0;

  protected pick(input: HTMLInputElement) {
    void this.open([...input.files!]);
    // Or picking the same file again, after correcting it, would do nothing.
    input.value = '';
  }

  async open(files: File[]) {
    if (!files.length) return;
    const number = ++this.latest;
    const isLatest = () => number === this.latest && !this.destroyRef.destroyed;
    this.problem.set('');
    this.reading.set(true);
    try {
      if (files.length > 1) throw new UnusableFile('Choose one file at a time.');
      const contents = await this.reader()(files[0]);
      if (isLatest()) this.read.emit(contents);
    } catch (error) {
      if (!(error instanceof UnusableFile)) throw error;
      if (isLatest()) this.fail(`Could not import “${files[0].name}”. ${error.message}`);
    } finally {
      if (isLatest()) this.reading.set(false);
    }
  }

  private fail(message: string) {
    this.problem.set(message);
    const show = () =>
      this.element.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' });
    afterNextRender({ write: show }, { injector: this.injector });
  }
}
