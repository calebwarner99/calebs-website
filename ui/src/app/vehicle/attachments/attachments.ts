import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { formatSize, rejection } from '../attachment-file';

const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');

/** Lists the Attachments, and adds files that are picked or dropped on it. */
@Component({
  host: {
    '(dragover)': 'dragOver($event)',
    '(dragleave)': 'dragLeave($event)',
    '(drop)': 'drop($event)',
    '(window:dragover)': 'refuse($event)',
    '(window:drop)': 'refuse($event)',
    '[class.dragging]': 'dragging()',
  },
  selector: 'app-attachments',
  styleUrl: './attachments.scss',
  templateUrl: './attachments.html',
})
export class Attachments {
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly picker = viewChild.required<ElementRef<HTMLInputElement>>('picker');

  readonly attachments = model.required<readonly File[]>();
  /** Why files were not added the last time. */
  readonly rejections = model.required<readonly string[]>();

  protected readonly dragging = signal(false);
  protected readonly formatSize = formatSize;

  /** The files are read one lot at a time, to keep their order. */
  private adding = Promise.resolve();

  protected pick(input: HTMLInputElement) {
    this.add([...input.files!]);
    // Or picking the same file again, after removing it, would do nothing.
    input.value = '';
  }

  protected dragOver(event: DragEvent) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  protected dragLeave(event: DragEvent) {
    // Moving onto something within it is not leaving.
    if (!this.element.contains(event.relatedTarget as Node | null)) this.dragging.set(false);
  }

  protected drop(event: DragEvent) {
    this.dragging.set(false);
    if (!hasFiles(event)) return;
    event.preventDefault();
    this.add([...event.dataTransfer!.files]);
  }

  /** A file dropped beside the drop area would replace the page. */
  protected refuse(event: DragEvent) {
    if (event.defaultPrevented || !hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'none';
  }

  private add(files: File[]) {
    this.rejections.set([]);
    this.adding = this.adding.then(async () => {
      for (const file of files) {
        const reason = await rejection(file, this.attachments());
        if (reason) {
          const message = `“${file.name}” was not added: ${reason}.`;
          this.rejections.update((rejections) => [...rejections, message]);
        } else {
          this.attachments.update((attachments) => [...attachments, file]);
        }
      }
    });
  }

  protected remove(index: number) {
    // There can be room for a rejected file now.
    this.rejections.set([]);
    this.attachments.update((attachments) => attachments.filter((_, i) => i !== index));
    // The focused button is gone: the next one takes over, or the file picker after the last one.
    const write = () => {
      const next = this.element.querySelectorAll<HTMLElement>('li button')[index];
      (next ?? this.picker().nativeElement).focus();
    };
    afterNextRender({ write }, { injector: this.injector });
  }
}
