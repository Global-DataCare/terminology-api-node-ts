/** Closed official-species context supported by WHO ATCvet QI branches. */
export const AtcVetImmunologicalSpecies = Object.freeze([
  { ncbiTaxonomyId: '9031', branch: 'QI01A', scientificName: 'Gallus gallus', commonName: 'chicken' },
  { ncbiTaxonomyId: '9103', branch: 'QI01C', scientificName: 'Meleagris gallopavo', commonName: 'turkey' },
  { ncbiTaxonomyId: '9913', branch: 'QI02A', scientificName: 'Bos taurus', commonName: 'cattle' },
  { ncbiTaxonomyId: '9925', branch: 'QI03A', scientificName: 'Capra hircus', commonName: 'goat' },
  { ncbiTaxonomyId: '9940', branch: 'QI04A', scientificName: 'Ovis aries', commonName: 'sheep' },
  { ncbiTaxonomyId: '9796', branch: 'QI05A', scientificName: 'Equus caballus', commonName: 'horse' },
  { ncbiTaxonomyId: '9685', branch: 'QI06A', scientificName: 'Felis catus', commonName: 'cat' },
  { ncbiTaxonomyId: '9615', branch: 'QI07A', scientificName: 'Canis lupus familiaris', commonName: 'dog' },
  { ncbiTaxonomyId: '9986', branch: 'QI08A', scientificName: 'Oryctolagus cuniculus', commonName: 'rabbit' },
  { ncbiTaxonomyId: '9823', branch: 'QI09A', scientificName: 'Sus scrofa domesticus', commonName: 'pig' },
] as const)

/** Exact NCBI Taxonomy identifiers mapped to their ATCvet QI species branch. */
const AtcVetImmunologicalBranchByNcbiTaxonomyId: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(AtcVetImmunologicalSpecies.map((species) => [species.ncbiTaxonomyId, species.branch])),
)

/**
 * Returns the WHO ATCvet QI branch for one exact animal species.
 * The NCBI identifier is channel context, not a terminology result; broad
 * labels such as `poultry` must be resolved to an exact species beforehand.
 */
export function atcVetImmunologicalCodePrefixes(ncbiTaxonomyId: string): readonly string[] {
  const taxonomyId = String(ncbiTaxonomyId || '').trim()
  if (!/^\d{1,12}$/.test(taxonomyId)) throw new Error('ncbiTaxonomyId must be an exact NCBI taxonomy code')
  const branch = AtcVetImmunologicalBranchByNcbiTaxonomyId[taxonomyId]
  if (!branch) throw new Error('ncbiTaxonomyId has no governed ATCvet immunological branch')
  return Object.freeze([branch])
}
