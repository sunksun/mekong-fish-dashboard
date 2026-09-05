# Mekong fish field-guide reference

This directory contains a comparison-only snapshot derived from *A Field Guide
to Fishes of The Thailand Mekong* (2023, ISBN 978-974-523-420-8).

- `mekong-fish-field-guide-2023.json` contains 310 photographed species.
- `mekong-fish-field-guide-2023.metadata.json` records provenance, checksums,
  scope, matching keys, and data-quality limitations.
- The source book reports 383 species from the survey, while the illustrated
  species accounts cover 310 species in 61 families and 20 orders.

Use `scientific_name` as the primary comparison key against the Firebase
`fish_species` collection. Use Thai and local names only as secondary matching
signals. Normalize whitespace and typographic punctuation for matching, but
retain original values in reports.

This dataset must not be used to overwrite Firebase automatically. Missing or
dash IUCN values are unknown/not captured, not `LC`. Review the corresponding
PDF page visually before accepting any discrepancy or proposed update.
