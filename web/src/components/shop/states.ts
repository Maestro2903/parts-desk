/** GST state codes, the same list the server checks against. */
export const STATES: [code: string, name: string][] = [
  ["35", "Andaman and Nicobar Islands"],
  ["37", "Andhra Pradesh"],
  ["12", "Arunachal Pradesh"],
  ["18", "Assam"],
  ["10", "Bihar"],
  ["04", "Chandigarh"],
  ["22", "Chhattisgarh"],
  ["26", "Dadra and Nagar Haveli and Daman and Diu"],
  ["07", "Delhi"],
  ["30", "Goa"],
  ["24", "Gujarat"],
  ["06", "Haryana"],
  ["02", "Himachal Pradesh"],
  ["01", "Jammu and Kashmir"],
  ["20", "Jharkhand"],
  ["29", "Karnataka"],
  ["32", "Kerala"],
  ["38", "Ladakh"],
  ["31", "Lakshadweep"],
  ["23", "Madhya Pradesh"],
  ["27", "Maharashtra"],
  ["14", "Manipur"],
  ["17", "Meghalaya"],
  ["15", "Mizoram"],
  ["13", "Nagaland"],
  ["21", "Odisha"],
  ["34", "Puducherry"],
  ["03", "Punjab"],
  ["08", "Rajasthan"],
  ["11", "Sikkim"],
  ["33", "Tamil Nadu"],
  ["36", "Telangana"],
  ["16", "Tripura"],
  ["09", "Uttar Pradesh"],
  ["05", "Uttarakhand"],
  ["19", "West Bengal"],
];

/** The state for a PIN code, from its first digits. Only where there is one answer. */
const PIN: [string, string][] = [
  ["30-34", "08"],
  ["41-44", "27"],
  ["45-48", "23"],
  ["56-59", "29"],
  ["61-64", "33"],
  ["70-72", "19"],
  ["75-77", "21"],
  ["12-13", "06"],
  ["14-15", "03"],
  ["37-38", "24"],
  ["51-52", "37"],
];
const ONE: Record<string, string> = {
  "11": "07",
  "17": "02",
  "18": "01",
  "49": "22",
  "50": "36",
  "60": "33",
  "67": "32",
  "68": "32",
  "69": "32",
  "78": "18",
  "80": "10",
  "83": "20",
};
export const stateOfPin = (pin: string) => {
  const start = pin.slice(0, 2);
  const range = PIN.find(([span]) => {
    const [from, to] = span.split("-");
    return start >= from && start <= to;
  });
  return pin.length === 6 ? (ONE[start] ?? range?.[1] ?? null) : null;
};
