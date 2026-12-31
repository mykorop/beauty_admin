import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ListAddress } from './list-address';

@Component({ template: '' })
class Blank {}

describe('the address a list of profiles was left at', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: '**', component: Blank }]),
      ],
    });
    router = TestBed.inject(Router);
  });

  /** The list makes it, once the address is the list's own. */
  const listOpenedAt = async (url: string): Promise<ListAddress> => {
    await router.navigateByUrl(url);
    return TestBed.inject(ListAddress);
  };

  it('gives the way back of a card the parameters of the list it was opened from', async () => {
    const list = await listOpenedAt('/clients?q=%2B373%2060&status=blocked&page=2');

    await router.navigateByUrl('/clients/c1/profile');

    expect(list.queryParamsOf('/clients')).toEqual({ q: '+373 60', status: 'blocked', page: '2' });
  });

  it('is the last address of the list, not the one it was opened at', async () => {
    const list = await listOpenedAt('/clients?q=maria');

    await router.navigateByUrl('/clients?q=maria&sort=name');
    await router.navigateByUrl('/clients/c1/profile');
    expect(list.queryParamsOf('/clients')).toEqual({ q: 'maria', sort: 'name' });

    await router.navigateByUrl('/clients');
    await router.navigateByUrl('/clients/c1/profile');
    expect(list.queryParamsOf('/clients')).toEqual({});
  });

  it('stays through the tabs of a card and the cards inside it', async () => {
    const list = await listOpenedAt('/salons?city=0300000');

    await router.navigateByUrl('/salons/s1/profile');
    await router.navigateByUrl('/salons/s1/reviews?rating=1');
    await router.navigateByUrl('/salons/s1/roster');
    await router.navigateByUrl('/salons/s1/masters/m1/profile');
    // The way back of a Майстер салону is the Список майстрів, which has nothing to restore.
    expect(list.queryParamsOf('/salons/s1/roster')).toBeNull();

    await router.navigateByUrl('/salons/s1/roster');
    expect(list.queryParamsOf('/salons')).toEqual({ city: '0300000' });
  });

  it('is forgotten in another section, whichever way the next card is reached', async () => {
    const list = await listOpenedAt('/clients?q=maria');

    await router.navigateByUrl('/appointments?date=2026-09-21');
    await router.navigateByUrl('/clients/c1/profile');
    expect(list.queryParamsOf('/clients')).toBeNull();

    await router.navigateByUrl('/clients?q=maria');
    await router.navigateByUrl('/salons/s1/profile');
    expect(list.queryParamsOf('/salons')).toBeNull();
    await router.navigateByUrl('/clients/c1/profile');
    expect(list.queryParamsOf('/clients')).toBeNull();
  });

  it('does not outlive a sign-out', async () => {
    const list = await listOpenedAt('/clients?q=maria');

    await router.navigateByUrl('/login');
    await router.navigateByUrl('/clients/c1/profile');

    expect(list.queryParamsOf('/clients')).toBeNull();
  });

  it('is nothing for a card opened directly', async () => {
    const list = await listOpenedAt('/clients/c1/profile');

    expect(list.queryParamsOf('/clients')).toBeNull();
  });
});
