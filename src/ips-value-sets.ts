import { TerminologySystems } from './veterinary-use-case-policy.js';

export type CanonicalValueSet = Readonly<{
  id: string;
  url: string;
  version: string;
  system: string;
}>;

/** Canonical IPS bindings used to govern UI creation; terminology release versions come from each expansion. */
export const IpsValueSets = Object.freeze({
  AllergyReaction: Object.freeze({
    id: 'allergy-reaction-uv-ips',
    url: 'http://hl7.org/fhir/uv/ips/ValueSet/allergy-reaction-uv-ips',
    version: '2.0.1',
    system: TerminologySystems.SnomedCt,
  }),
} satisfies Readonly<Record<string, CanonicalValueSet>>);
