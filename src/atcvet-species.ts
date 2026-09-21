/** Exact NCBI Taxonomy identifiers mapped to their ATCvet QI species branch. */
const AtcVetImmunologicalBranchByNcbiTaxonomyId: Readonly<Record<string, string>> = Object.freeze({
  '9031': 'QI01A', // chicken / domestic fowl
  '9103': 'QI01C', // turkey
  '9913': 'QI02A', // cattle
  '9925': 'QI03A', // goat
  '9940': 'QI04A', // sheep
  '9796': 'QI05A', // horse
  '9685': 'QI06A', // cat
  '9615': 'QI07A', // dog
  '9986': 'QI08A', // rabbit
  '9823': 'QI09A', // pig
})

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
