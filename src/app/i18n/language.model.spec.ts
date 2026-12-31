import { appLanguageLabel } from './language.model';

describe('appLanguageLabel', () => {
  it('names each language of the apps in its own words', () => {
    expect(appLanguageLabel('uk')).toBe('Українська');
    expect(appLanguageLabel('ru')).toBe('Русский');
    expect(appLanguageLabel('ro')).toBe('Română');
    expect(appLanguageLabel('en')).toBe('English');
  });

  it('keeps a code the panel does not know as it is stored', () => {
    expect(appLanguageLabel('fr')).toBe('fr');
  });

  it('shows no choice as a dash', () => {
    expect(appLanguageLabel('')).toBe('—');
  });
});
