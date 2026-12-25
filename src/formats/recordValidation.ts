import type { FormatModule, Issue, ValidationResult } from '../core/types';
import { ADDRESS_SET, CITIES } from './address';
import { card } from './card';
import { email, isReservedDomain } from './email';
import { BANKS, BICS, ibanBy } from './iban';
import { legacy, REGIONS } from './legacy';
import { modern } from './modern';
import { oked } from './oked';
import { okpo12 } from './okpo';
import { ORGANIZATION_SET } from './organization';
import { passport1996, SERIES_1996 } from './passport1996';
import { passportBiometric } from './passportBiometric';
import { idCard, residencePermit } from './idDocuments';
import { PERSONA_SET } from './persona';
import { phoneLandline, phoneMobile } from './phone';
import { postalCode, POSTAL_PREFIXES } from './postal';
import type { DataRecord } from './records';
import { SOATO_REGIONS } from './soato';
import { transliterate } from '../core/translit';
import { nameFormat } from './translitName';
import { UNP_REGIONS } from './unpCommon';
import { unpIndividual } from './unpIndividual';
import { unpOrganization } from './unpOrganization';

export const RECORD_SETS = { persona: PERSONA_SET, organization: ORGANIZATION_SET, address: ADDRESS_SET };
export type RecordKind = keyof typeof RECORD_SETS;

export function checkRecord(kind: RecordKind, row: DataRecord, referenceDate: number): ValidationResult {
  const errors: Issue[] = [], warnings: Issue[] = [];
  const fail = (key: string, message: string) => errors.push({ code: 'FIELD', message: key + ': ' + message });
  const check = (key: string, format: FormatModule, value = row[key]) => {
    const result = format.validate(value, referenceDate);
    for (const issue of result.errors) errors.push({ ...issue, message: key + ': ' + issue.message });
    for (const issue of result.warnings) warnings.push({ ...issue, message: key + ': ' + issue.message });
    return result.normalized;
  };
  for (const { key } of RECORD_SETS[kind].fields) {
    if (typeof row[key] !== 'string' || (key !== 'flat' && row[key] === '')) fail(key, 'Ожидается значение');
  }
  if (!errors.length) {
    const postal = check('postalCode', postalCode);
    if (POSTAL_PREFIXES[postal.slice(0, 3)] !== row.region) fail('region', 'Область не соответствует индексу');
    if (kind === 'address') {
      if (!CITIES[row.region]?.some((city) => city.name === row.city && Number(postal) >= city.code && Number(postal) < city.code + city.spread)) {
        fail('city', 'Город не соответствует области или диапазону индекса');
      }
      if (!row.full.startsWith(postal + ', ') || !row.full.includes(row.city) || !row.full.includes(row.street) || !row.full.includes('д. ' + row.house)) fail('full', 'Адрес расходится с полями');
    } else {
      check('email', email);
      if (!isReservedDomain(row.email.split('@').pop() ?? '')) fail('email', 'Домен должен быть резервным');
      const iban = check('iban', ibanBy);
      if (!row.address.startsWith(postal + ', ') || !row.address.includes(row.region)) fail('address', 'Адрес расходится с индексом или областью');
      if (kind === 'persona') {
        if (row.documentType !== undefined && !['1996', 'biometric', 'id-card', 'residence-permit'].includes(row.documentType)) fail('documentType', 'Неизвестный тип документа');
        if (row.numberFormat !== undefined && row.numberFormat !== (row.personalNumber.startsWith('7') ? 'modern' : 'legacy')) fail('numberFormat', 'Формат расходится с номером');
        if (row.status !== undefined && (!['PB', 'BA', 'BI'].includes(row.status) || (row.status !== 'PB') !== (row.documentType === 'residence-permit'))) fail('status', 'Статус расходится с документом');
        if (row.status !== undefined && !row.personalNumber.startsWith('7') && row.personalNumber.slice(11, 13) !== row.status) fail('status', 'Статус расходится с личным номером');
        const number = check('personalNumber', row.personalNumber.startsWith('7') ? modern : legacy);
        const birth = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(row.birthDate);
        const timestamp = birth ? Date.UTC(+birth[3], +birth[2] - 1, +birth[1]) : NaN;
        const date = new Date(timestamp);
        if (!birth || !Number.isFinite(timestamp) || timestamp > referenceDate || date.getUTCDate() !== +birth[1] || date.getUTCMonth() !== +birth[2] - 1) fail('birthDate', 'Некорректная дата рождения');
        if (!['мужской', 'женский'].includes(row.gender)) fail('gender', 'Некорректный пол');
        if (!number.startsWith('7') && number.length === 14) {
          const parts = legacy.parse(number);
          if (parts?.find((part) => part.label === 'Дата рождения')?.value !== row.birthDate) fail('birthDate', 'Дата расходится с личным номером');
          if (parts?.find((part) => part.label === 'Пол')?.value !== row.gender) fail('gender', 'Пол расходится с личным номером');
          if (REGIONS[number[7]] !== row.region) fail('region', 'Область расходится с личным номером');
        }
        const passportFormat = row.documentType === 'biometric' ? passportBiometric : row.documentType === 'id-card' ? idCard : row.documentType === 'residence-permit' ? residencePermit : passport1996;
        check('passport', passportFormat);
        if (passportFormat === passport1996 && SERIES_1996[row.passport.slice(0, 2)] !== row.region) fail('passport', 'Серия расходится с областью');
        check('phone', phoneMobile);
        check('card', card);
        check('name', nameFormat, [row.lastName, row.firstName, row.middleName].join(' '));
        check('nameBy', nameFormat, [row.lastNameBy, row.firstNameBy, row.middleNameBy].join(' '));
        if (transliterate(row.lastNameBy + ' ' + row.firstNameBy, 'be', 'icao') !== row.latinName) fail('latinName', 'Латиница расходится с белорусским ФИО');
        if (iban.slice(8, 12) !== '3014') fail('iban', 'Ожидается счёт физлица');
      } else {
        const ip = row.form.startsWith('ИП');
        const unp = check('unp', ip ? unpIndividual : unpOrganization);
        const region = UNP_REGIONS.find((item) => (ip ? item.letter : item.digit) === unp[0]);
        if (region?.name !== row.region) fail('unp', 'Область расходится с УНП');
        const okpo = check('okpo', okpo12);
        if (SOATO_REGIONS[okpo[8]] !== row.region) fail('okpo', 'Область расходится с ОКПО');
        check('oked', oked, row.oked.split(' ')[0]);
        const phone = check('phone', phoneLandline);
        const zones: Record<string, string> = { 'г. Минск': '17', 'Минская область': '17', 'Брестская область': '16', 'Витебская область': '21', 'Гомельская область': '23', 'Гродненская область': '15', 'Могилёвская область': '22' };
        if (phone.slice(4, 6) !== zones[row.region]) fail('phone', 'Область расходится с кодом телефона');
        if (BICS[iban.slice(4, 8)] !== row.bic || BANKS[iban.slice(4, 8)] !== row.bank) fail('bic', 'Банк расходится с IBAN');
        if (iban.slice(8, 12) !== (ip ? '3013' : '3012')) fail('iban', 'Балансовый счёт расходится с типом организации');
      }
    }
  }
  return { valid: errors.length === 0, normalized: JSON.stringify(row), errors, warnings };
}
