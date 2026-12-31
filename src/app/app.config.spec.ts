import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Select } from 'primeng/select';
import { appConfig } from './app.config';

@Component({ imports: [Select], template: '<p-select />' })
class OneSelect {}

describe('the PrimeNG set-up of the panel', () => {
  const className = Select.name;
  afterEach(() => Object.defineProperty(Select, 'name', { value: className, configurable: true }));

  // The e2e build keeps class names, so only this spec sees what prod does.
  it('hides the arrow of a select from a screen reader in a build that shortens class names', async () => {
    Object.defineProperty(Select, 'name', { value: 'r', configurable: true });
    TestBed.configureTestingModule({ providers: appConfig.providers });

    const fixture = TestBed.createComponent(OneSelect);
    await fixture.whenStable();

    const arrow = (fixture.nativeElement as HTMLElement).querySelector('.p-select-dropdown');
    expect(arrow?.getAttribute('aria-hidden')).toBe('true');
  });
});
