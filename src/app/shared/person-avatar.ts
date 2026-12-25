import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';

/**
 * The avatar of a person, or a sign of one where there is nothing to show: no avatar, or an address
 * whose file is gone. The place gives the size (`size-9`). It stands beside the name, so it says
 * nothing to a screen reader.
 */
@Component({
  selector: 'app-person-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block shrink-0' },
  template: `
    @if (liveUrl(); as src) {
      <img
        class="size-full rounded-full object-cover"
        alt=""
        [src]="src"
        (error)="liveUrl.set('')"
      />
    } @else {
      <span
        class="flex size-full items-center justify-center rounded-full bg-raised text-muted"
        aria-hidden="true"
        data-testid="avatar-placeholder"
        ><i class="pi pi-user"></i
      ></span>
    }
  `,
})
export class PersonAvatar {
  readonly url = input.required<string>();

  /** Emptied once the address fails to load, until another one comes. */
  protected readonly liveUrl = linkedSignal(() => this.url());
}
