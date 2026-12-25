import { type CanActivateFn, createUrlTreeFromSnapshot } from '@angular/router';
import { PLATFORM_TIME_ZONE } from '../../shared/platform-clock';
import { venueToday } from '../../shared/venue-date';

/**
 * Names today in the bare address of «Записи», the one its link in the menu leads to, before the
 * page is reached. The router then compares the whole address with the one on the screen, so a press
 * that changes nothing leaves no step in the history. An address with parameters, wrong ones too, is
 * the page's to correct.
 */
export const appointmentsGuard: CanActivateFn = (route) =>
  route.queryParamMap.keys.length === 0
    ? createUrlTreeFromSnapshot(route, [], { date: venueToday(PLATFORM_TIME_ZONE) })
    : true;
