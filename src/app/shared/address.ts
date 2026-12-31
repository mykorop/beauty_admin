/** What the card of a Салон and that of a Незалежний майстер answer alike. */
type Address = {
  addressStreet: string;
  addressHouseNumber: string;
  addressZipCode: string;
  addressCity: string;
  /** The region. */
  addressState: string;
  addressCountry: string;
};

/** Chișinău, Bălți and the centre of a district have a region of the same name: said once. */
const regionBeside = (city: string, region: string): string => (region === city ? '' : region);

const joined = (parts: string[], separator: string): string =>
  parts.filter(Boolean).join(separator);

/** A city with its region, by which it is told from most of its namesakes. */
export const cityWithRegion = (city: string, region: string): string =>
  joined([city, regionBeside(city, region)], ', ');

/** The address of a profile, line by line, without what an old row lacks. */
export function addressLines(address: Address): string[] {
  const { addressCity, addressState } = address;
  return [
    joined([address.addressStreet, address.addressHouseNumber], ' '),
    joined([address.addressZipCode, addressCity], ' '),
    joined([regionBeside(addressCity, addressState), address.addressCountry], ', '),
  ].filter(Boolean);
}
