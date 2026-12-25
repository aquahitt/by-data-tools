import { localTodayUtc } from '../core/date';
import { pad, pick, randInt } from '../core/random';
import { transliterate } from '../core/translit';
import type { Rng } from '../core/types';
import { randomAddress } from './address';
import { generateSandboxCard } from './card';
import { randomMailbox } from './email';
import { ibanBy } from './iban';
import { legacy, STATUSES } from './legacy';
import { type Gender, randomNameForms } from './names';
import { passportBiometric } from './passportBiometric';
import { idCard, residencePermit } from './idDocuments';
import { modern } from './modern';
import { passport1996 } from './passport1996';
import { phoneMobile } from './phone';
import type { RecordSet } from './records';

// A consistent test person: name in Russian and Belarusian spelling; sex and birth date match the identification
// number, the region letter of that number matches the passport series, the address and the postal code.
// Emails are on a reserved domain; cards are published sandbox numbers.

// Region letter of the pre-2012 identification number → 1996-model passport series and region name.
const REGION_LINKS: Record<string, { series: string; region: string }> = {
  A: { series: 'MP', region: 'г. Минск' },
  B: { series: 'MC', region: 'Минская область' },
  C: { series: 'AB', region: 'Брестская область' },
  E: { series: 'BM', region: 'Витебская область' },
  H: { series: 'HB', region: 'Гомельская область' },
  K: { series: 'KH', region: 'Гродненская область' },
  M: { series: 'KB', region: 'Могилёвская область' },
};

export const PERSONA_FIELDS = [
  { key: 'lastName', label: 'Фамилия (RU)' },
  { key: 'firstName', label: 'Имя (RU)' },
  { key: 'middleName', label: 'Отчество (RU)' },
  { key: 'lastNameBy', label: 'Фамилия (BY)' },
  { key: 'firstNameBy', label: 'Имя (BY)' },
  { key: 'middleNameBy', label: 'Отчество (BY)' },
  { key: 'latinName', label: 'Латиницей (ICAO)' },
  { key: 'gender', label: 'Пол' },
  { key: 'birthDate', label: 'Дата рождения' },
  { key: 'personalNumber', label: 'Идентификационный номер' },
  { key: 'passport', label: 'Паспорт' },
  { key: 'phone', label: 'Телефон' },
  { key: 'email', label: 'Email' },
  { key: 'region', label: 'Область' },
  { key: 'postalCode', label: 'Почтовый индекс' },
  { key: 'address', label: 'Адрес' },
  { key: 'iban', label: 'IBAN' },
  { key: 'card', label: 'Банковская карта' },
];

export type Persona = Record<string, string>;

const DAY_MS = 86_400_000;

/** Birth date of someone aged 18–75 today, as ДД.ММ.ГГГГ. */
function randomAdultBirthDate(rng: Rng, referenceDate: number): string {
  const now = new Date(referenceDate);
  const oldest = Date.UTC(now.getUTCFullYear() - 75, now.getUTCMonth(), now.getUTCDate());
  const youngest = Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate());
  const t = new Date(oldest + randInt(rng, 0, Math.floor((youngest - oldest) / DAY_MS)) * DAY_MS);
  return `${pad(t.getUTCDate(), 2)}.${pad(t.getUTCMonth() + 1, 2)}.${t.getUTCFullYear()}`;
}

function value(r: ReturnType<typeof legacy.generate>): string {
  if (!r.ok) throw new Error(`generator failed: ${JSON.stringify(r.fieldErrors)}`);
  return r.value;
}

export interface PersonaOptions {
  gender?: Gender;
  referenceDate?: number;
  generateCard?: (rng: Rng) => string;
  birthDate?: string;
  region?: string;
  documentType?: string;
  numberFormat?: string;
  status?: string;
  age?: string;
}

export function generatePersona(rng: Rng, options: PersonaOptions = {}): Persona {
  const referenceDate = options.referenceDate ?? localTodayUtc();
  const gender = options.gender ?? pick(rng, ['M', 'F'] as const);
  const { ru, be } = randomNameForms(rng, gender);
  // Documents take the Latin spelling from the Belarusian form (ICAO, as in issued passports).
  const latinLast = transliterate(be[0], 'be', 'icao');
  const latinFirst = transliterate(be[1], 'be', 'icao');
  const birthDate = options.birthDate || (options.age ? birthDateForAge(rng, Number(options.age), referenceDate) : randomAdultBirthDate(rng, referenceDate));
  const regionLetter = options.region
    ? Object.keys(REGION_LINKS).find((key) => REGION_LINKS[key].region === options.region)
    : pick(rng, Object.keys(REGION_LINKS));
  if (!regionLetter) throw new Error('Неизвестная область');
  if (legacy.fields.find((field) => field.key === 'birthDate')!.check(birthDate, referenceDate)) throw new Error('Некорректная дата рождения');
  const status = options.status || 'PB';
  const documentType = options.documentType || (status === 'PB' ? '1996' : 'residence-permit');
  const numberFormat = options.numberFormat || 'legacy';
  if (options.age !== undefined && options.age !== '' && (!/^\d{1,3}$/.test(options.age) || Number(options.age) > 120)) throw new Error('Возраст от 0 до 120');
  if (status !== 'PB' && (documentType !== 'residence-permit' || numberFormat !== 'legacy')) throw new Error('Для иностранца или лица без гражданства выберите ВНЖ и старый формат номера');
  if (status === 'PB' && documentType === 'residence-permit') throw new Error('Для гражданина Беларуси выберите паспорт или ID-карту');
  if (options.age && options.birthDate && ageAt(birthDate, referenceDate) !== Number(options.age)) throw new Error('Возраст расходится с датой рождения');
  const documentFormat = { '1996': passport1996, biometric: passportBiometric, 'id-card': idCard, 'residence-permit': residencePermit }[documentType];
  if (!documentFormat || !['legacy', 'modern'].includes(numberFormat) || !(status in STATUSES)) throw new Error('Неизвестный профиль');
  const link = REGION_LINKS[regionLetter];
  const address = randomAddress(rng, link.region, { flat: true });
  return {
    lastName: ru[0],
    firstName: ru[1],
    middleName: ru[2],
    lastNameBy: be[0],
    firstNameBy: be[1],
    middleNameBy: be[2],
    latinName: `${latinLast} ${latinFirst}`,
    gender: gender === 'M' ? 'мужской' : 'женский',
    birthDate,
    personalNumber: value(numberFormat === 'modern' ? modern.generate({}, rng) : legacy.generate({ gender, birthDate, region: regionLetter, status }, rng, referenceDate)),
    passport: value(documentFormat.generate(documentType === '1996' ? { series: link.series } : {}, rng)),
    phone: value(phoneMobile.generate({}, rng)),
    email: `${randomMailbox(rng, latinFirst, latinLast)}@example.com`,
    region: link.region,
    postalCode: address.postalCode,
    address: address.full,
    iban: value(ibanBy.generate({ balance: '3014' }, rng)),
    card: options.generateCard?.(rng) ?? generateSandboxCard(rng),
    ...(options.birthDate || options.region || options.documentType || options.numberFormat || options.status || options.age
      ? { documentType, numberFormat, status, age: String(ageAt(birthDate, referenceDate)) } : {}),
  };
}

function ageAt(birthDate: string, referenceDate: number): number {
  const [day, month, year] = birthDate.split('.').map(Number);
  const now = new Date(referenceDate);
  return now.getUTCFullYear() - year -
    (now.getUTCMonth() + 1 < month || (now.getUTCMonth() + 1 === month && now.getUTCDate() < day) ? 1 : 0);
}

function birthDateForAge(rng: Rng, age: number, referenceDate: number): string {
  if (!Number.isInteger(age) || age < 0 || age > 120) throw new Error('Возраст от 0 до 120');
  const now = new Date(referenceDate);
  const year = now.getUTCFullYear() - age;
  const month = now.getUTCMonth(), day = now.getUTCDate();
  const cutoff = (y: number) => Date.UTC(y, month, Math.min(day, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()));
  const date = new Date(cutoff(year - 1) + DAY_MS + randInt(rng, 0, Math.round((cutoff(year) - cutoff(year - 1)) / DAY_MS) - 1) * DAY_MS);
  return `${pad(date.getUTCDate(), 2)}.${pad(date.getUTCMonth() + 1, 2)}.${date.getUTCFullYear()}`;
}

export const PERSONA_SET: RecordSet = {
  notice:
    'Значения согласованы между собой: ФИО по-русски и по-белорусски, латиница — из белорусской формы, как в документах; пол и дата рождения — с идентификационным номером; область — с серией паспорта, адресом и индексом. Email — на резервном домене example.com, карты из опубликованных тестовых наборов. Только для тестов.',
  filters: [
    {
      key: 'gender',
      label: 'Пол',
      options: [
        ['M', 'Мужской'],
        ['F', 'Женский'],
      ],
    },
    { key: 'region', label: 'Область', options: Object.values(REGION_LINKS).map(({ region }) => [region, region]) },
    { key: 'documentType', label: 'Документ', options: [['1996', 'Паспорт 1996'], ['biometric', 'Биометрический паспорт'], ['id-card', 'ID-карта'], ['residence-permit', 'ВНЖ']] },
    { key: 'numberFormat', label: 'Личный номер', options: [['legacy', 'До 2012'], ['modern', '2012+']] },
    { key: 'status', label: 'Гражданство', options: Object.entries(STATUSES) },
    { key: 'age', label: 'Возраст (0–120)', options: [] },
    { key: 'birthDate', label: 'Дата рождения (ДД.ММ.ГГГГ)', options: [] },
  ],
  fields: PERSONA_FIELDS,
  generate: (rng, filters, referenceDate) => generatePersona(rng, { ...filters, gender: (filters.gender || undefined) as Gender | undefined, referenceDate }),
};
