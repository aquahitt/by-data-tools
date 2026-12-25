import { parseDelimited, tableCsv } from './tables/table';
import { analyzeTable } from './tables/quality';
import { pseudonymizeTable } from './tables/pseudonymize';
import { generateValue, listGenerators, parseValue, validateValue } from './generatorApi';
import { generateDataset } from './formats/dataset';
import { generateQaCases } from './formats/qaApi';

declare const __EMBEDDED_VERSION__: string;
declare const __EMBEDDED_COMMIT__: string;
declare const __EMBEDDED_LICENSE__: string;

export default {
  version: __EMBEDDED_VERSION__,
  list: () => ({ version: __EMBEDDED_VERSION__, license: __EMBEDDED_LICENSE__, commit: __EMBEDDED_COMMIT__, generators: listGenerators() }),
  generate: generateValue,
  validate: validateValue,
  parse: parseValue,
  cases: generateQaCases,
  dataset: generateDataset,
  parseDelimited,
  tableCsv,
  analyzeTable,
  pseudonymizeTable,
};
