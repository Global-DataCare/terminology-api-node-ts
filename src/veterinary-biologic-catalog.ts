import {
  filterVeterinaryBiologicProducts,
  parseVeterinaryBiologicProduct,
  type VeterinaryBiologicAuthorizationRegion,
  type VeterinaryBiologicProduct,
} from 'vet-data-utils-ts/veterinary-biologic-product';
import { readFile } from 'node:fs/promises';

export type VeterinaryBiologicCatalogSearch = Readonly<{
  region: VeterinaryBiologicAuthorizationRegion;
  speciesTaxonomyCode: string;
  targetDisease?: Readonly<{ system: string; code: string }>;
  text?: string;
  limit: number;
}>;

export type VeterinaryBiologicProductDocument = Readonly<{
  jsonapi: Readonly<{ version: '1.1' }>;
  data: readonly Readonly<{
    type: 'veterinary-biologic-product';
    id: string;
    attributes: VeterinaryBiologicProduct;
  }>[];
  meta: Readonly<{ count: number }>;
}>;

/** In-memory view over normalized authority records loaded by deployment-owned import jobs. */
export class VeterinaryBiologicCatalog {
  readonly #products: readonly VeterinaryBiologicProduct[];

  public constructor(products: readonly unknown[]) {
    this.#products = Object.freeze(products.map(parseVeterinaryBiologicProduct));
  }

  public search(input: VeterinaryBiologicCatalogSearch): VeterinaryBiologicProductDocument {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) {
      throw new Error('limit must be an integer from 1 to 100');
    }
    const matches = [...filterVeterinaryBiologicProducts(this.#products, input)]
      .sort((left, right) => left.productName.localeCompare(right.productName, 'en')
        || productId(left).localeCompare(productId(right), 'en'));
    return Object.freeze({
      jsonapi: Object.freeze({ version: '1.1' as const }),
      data: Object.freeze(matches.slice(0, input.limit).map((attributes) => Object.freeze({
        type: 'veterinary-biologic-product' as const,
        id: productId(attributes),
        attributes,
      }))),
      meta: Object.freeze({ count: matches.length }),
    });
  }
}

function productId(product: VeterinaryBiologicProduct): string {
  const primary = product.authorization.identifiers[0]!;
  return `${product.authorization.region}:${primary.kind}:${primary.value}`;
}

/** Loads only the normalized, reviewed JSON projection produced by authority-specific import jobs. */
export async function loadVeterinaryBiologicCatalogFile(file: string): Promise<VeterinaryBiologicCatalog> {
  const parsed = JSON.parse(await readFile(file, 'utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { data?: unknown }).data)) {
    throw new Error('veterinary_biologic_catalog_document_invalid');
  }
  return new VeterinaryBiologicCatalog((parsed as { data: readonly unknown[] }).data);
}
