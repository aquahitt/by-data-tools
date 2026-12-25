import { parseReferenceDate } from '../core/date';
import { mulberry32 } from '../core/random';
import { TOOLS } from '../tools';
import { casesFor, type QaCase } from './qaCases';

export function generateQaCases(section: string, options: { format?: string; seed?: number; date?: string; fields?: Record<string, string> } = {}): QaCase[] {
  const [sectionId, formatId] = section.split('.');
  const tool = TOOLS.find((item) => item.id === (sectionId === 'passport' ? 'passport-number' : sectionId));
  const selected = options.format ?? (sectionId === 'card' && formatId === 'generic' ? 'card' :
    sectionId === 'email' && formatId === 'address' ? 'email' : sectionId === 'name' && formatId ? 'name' : formatId);
  const format = selected === undefined ? tool?.formats[0] : tool?.formats.find((item) => item.id === selected);
  if (!format) throw new Error('Unknown section or format: ' + section);
  const date = parseReferenceDate(options.date);
  if (!Number.isFinite(date)) throw new Error('Invalid reference date');
  const result = format.generate(options.fields ?? {}, options.seed === undefined ? Math.random : mulberry32(options.seed), date);
  if (!result.ok) throw new Error(Object.values(result.fieldErrors).join('; '));
  return casesFor(format, result.value, date);
}
