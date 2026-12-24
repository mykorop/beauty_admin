import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from './i18n.service';
import { PageTitleStrategy } from './page-title.strategy';

@Component({ template: '' })
class Blank {}

describe('the title of the browser tab', () => {
  const panelTitle = document.title;
  const title = () => {
    TestBed.tick();
    return TestBed.inject(Title).getTitle();
  };

  beforeEach(() => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: 'clients', title: 'nav.clients', children: [{ path: 'c1', component: Blank }] },
          { path: 'salons', title: 'nav.salons', component: Blank },
          { path: 'untitled', component: Blank },
          { path: 'person', title: 'Maria Rusu', component: Blank },
        ]),
        { provide: TitleStrategy, useClass: PageTitleStrategy },
      ],
    });
  });
  afterEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    document.title = panelTitle;
  });

  it('names the nearest titled page above the address, in the language of the panel', async () => {
    const harness = await RouterTestingHarness.create('/salons');
    expect(title()).toBe('Saloane · BookMe Admin');

    await harness.navigateByUrl('/clients/c1');
    expect(title()).toBe('Clienți · BookMe Admin');
  });

  it('follows a switch of the language', async () => {
    await RouterTestingHarness.create('/salons');

    TestBed.inject(I18nService).setLanguage('ru');

    expect(title()).toBe('Салоны · BookMe Admin');
  });

  it('is the name of the panel alone where a page has no title, not the title of the last one', async () => {
    const harness = await RouterTestingHarness.create('/salons');

    await harness.navigateByUrl('/untitled');

    expect(title()).toBe('BookMe Admin');
  });

  it('shows no text the dictionaries do not hold, such as the name of a Клієнт', async () => {
    await RouterTestingHarness.create('/person');

    expect(title()).toBe('BookMe Admin');
  });
});
