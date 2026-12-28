export interface Service {
  description: string;
  notes: string;
}

/** The numbers are kept as typed: see `isAmount`. */
export interface Part {
  name: string;
  notes: string;
  quantity: string;
  unitCost: string;
}

/** One rate, in percent, covers all Parts. It is kept as typed, and is blank unless added. */
export interface Taxes {
  added: boolean;
  rate: string;
}

/** What the Owner fills in for a Report. Dates are `YYYY-MM-DD`, and anything can be blank. */
export interface ReportEntries {
  maintenance: { date: string; odometer: string };
  owner: { name: string; address1: string; address2: string; phone: string; email: string };
  vehicle: { make: string; model: string; year: string; licensePlate: string; vin: string };
  services: Service[];
  parts: Part[];
  taxes: Taxes;
  signature: { text: string; date: string };
}

/** Today in the device's time zone, as `YYYY-MM-DD`. */
export function today(): string {
  const now = new Date();
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
}

export const emptyService = (): Service => ({ description: '', notes: '' });

export const emptyPart = (): Part => ({ name: '', notes: '', quantity: '', unitCost: '' });

export const noTaxes = (): Taxes => ({ added: false, rate: '' });

export const emptyEntries = (): ReportEntries => ({
  maintenance: { date: today(), odometer: '' },
  owner: { name: '', address1: '', address2: '', phone: '', email: '' },
  vehicle: { make: '', model: '', year: '', licensePlate: '', vin: '' },
  services: [emptyService()],
  parts: [emptyPart()],
  taxes: noTaxes(),
  signature: { text: '', date: today() },
});

export function withoutEmptyRows(entries: ReportEntries): ReportEntries {
  const filled = (row: Service | Part) => Object.values(row).some((value) => value.trim());
  return {
    ...entries,
    services: entries.services.filter(filled),
    parts: entries.parts.filter(filled),
  };
}
