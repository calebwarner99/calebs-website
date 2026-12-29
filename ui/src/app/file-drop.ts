import { DestroyRef, Directive, ElementRef, inject, output, signal } from '@angular/core';

const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');

/** While the calling component is there, a file dropped where nothing takes it does not replace the page. */
export function refuseStrayFiles() {
  const refuse = (event: DragEvent) => {
    if (event.defaultPrevented || !hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'none';
  };
  window.addEventListener('dragover', refuse);
  window.addEventListener('drop', refuse);
  inject(DestroyRef).onDestroy(() => {
    window.removeEventListener('dragover', refuse);
    window.removeEventListener('drop', refuse);
  });
}

/** Takes files that are dropped on the element, which has the class "dragging" while they are above it. */
@Directive({
  host: {
    '(dragover)': 'dragOver($event)',
    '(dragleave)': 'dragLeave($event)',
    '(drop)': 'drop($event)',
    '[class.dragging]': 'dragging()',
  },
  selector: '[appFileDrop]',
})
export class FileDrop {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly filesDropped = output<File[]>();
  protected readonly dragging = signal(false);

  constructor() {
    refuseStrayFiles();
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
    this.filesDropped.emit([...event.dataTransfer!.files]);
  }
}
