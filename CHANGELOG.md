# Changelog

## 0.4.0

### Added

- Local CSV, TSV, and multi-sheet XLSX import.
- Column validation, required and unique checks, normalized duplicates, row diagnostics, and quality summary.
- Export of quality reports and normalized tables as CSV, XLSX, and JSON.
- Keyed HMAC pseudonymization, deterministic generator replacements, masking, explicit retention and column removal.
- Table parsing, quality analysis, and pseudonymization APIs for npm and goja.

### Fixed

- Updated vulnerable development dependencies (Vite, Vitest and source-map-js).


## 0.3.0

### Added

- Positive and negative QA cases with actual validation results and diagnostic codes.
- Dataset builder with field aliases, fixed values, unique columns, shared record projections, and JSON/CSV/XLSX export.
- Persona filters for age, birth date, region, document type, citizenship status, and identification-number format.
- Seed and reference-date controls in the web interface and verified checksum correction suggestions.
- Dataset and QA cases APIs in npm and goja.


## 0.2.1

### Fixed

- Shared sandbox-only card and reserved-domain email generation.
- Reference dates for reproducible npm generation and cross-field record validation.
- Bounded unique generation and spreadsheet-safe CSV export.
- Validation level and known directory date metadata.


## 0.2.0

### Added

- Embedded ES2017 API `ByDataTools` with a JSON manifest, TypeScript declarations, SHA-256 file, and 41 generators.
- Seeded generation, explicit reference dates, bulk output, and consistent person, organization, and address records.
- CI checks for Node.js VM and goja compatibility, stable seeded output, artifact size, and reproducible builds.
- Immutable GitHub Release assets and a versioned GitHub Pages mirror with `latest.json`.

### Changed

- The embedded API issues only published sandbox card numbers and generates email addresses on reserved domains.

### Removed

- None.

### Fixed

- None.
