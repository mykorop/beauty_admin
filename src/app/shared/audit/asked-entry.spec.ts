import { parseEntryId } from './asked-entry';

describe('parseEntryId', () => {
  const read = (address: string) => parseEntryId(new URLSearchParams(address));

  it('reads the entry an address asks for', () => {
    expect(read('entry=0b6f0f4e-6a57-4a53-9d2b-5f2f5b0f8a11')).toBe(
      '0b6f0f4e-6a57-4a53-9d2b-5f2f5b0f8a11',
    );
  });

  it('reads none, or anything that is no id of an entry, as not set', () => {
    for (const address of [
      '',
      'entry=',
      'entry=a1',
      'entry=0b6f0f4e-6a57-4a53-9d2b-5f2f5b0f8a1',
      'entry=0b6f0f4e-6a57-4a53-9d2b-5f2f5b0f8a11,',
      'entry=0b6f0f4e6a574a539d2b5f2f5b0f8a11',
    ]) {
      expect(read(address)).withContext(address).toBeNull();
    }
  });
});
