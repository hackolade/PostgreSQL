import { expect, it } from 'vitest';

import { prepareTableIndexes } from '../reverse_engineering/helpers/postgresHelpers/tableHelper.js';

const indexRow = properties => ({
	indexname: 'ix',
	index_unique: false,
	number_of_keys: 1,
	columns: ['embedding'],
	expressions: ['embedding'],
	collations: [null],
	ascendings: [false],
	nulls_first: [false],
	...properties,
});

it('HCK-19200: reads the distance and options of a pgvector index', () => {
	const [hnsw, ivfflat] = prepareTableIndexes([
		indexRow({
			index_method: 'hnsw',
			opclasses: ['public.vector_cosine_ops'],
			storage_parameters: ['m=16', 'ef_construction=64'],
		}),
		indexRow({ index_method: 'ivfflat', opclasses: ['public.vector_l2_ops'], storage_parameters: ['lists=100'] }),
	]);

	expect(hnsw).toMatchObject({
		vectorDistance: 'vector_cosine_ops',
		vectorIndexOptions: { m: 16, ef_construction: 64 },
	});
	expect(ivfflat).toMatchObject({ vectorDistance: 'vector_l2_ops', vectorIndexOptions: { lists: 100 } });
});

it('HCK-19200: adds no pgvector property to other index methods', () => {
	const [btree] = prepareTableIndexes([
		indexRow({ index_method: 'btree', opclasses: ['pg_catalog.int4_ops'], storage_parameters: ['fillfactor=90'] }),
	]);

	expect(btree).not.toHaveProperty('vectorDistance');
	expect(btree).not.toHaveProperty('vectorIndexOptions');
});

it('HCK-19200: leaves the distance empty when the operator class is not in the list', () => {
	const [hnsw] = prepareTableIndexes([
		indexRow({ index_method: 'hnsw', opclasses: ['public.halfvec_cosine_ops'], storage_parameters: ['m=16'] }),
	]);

	expect(hnsw).not.toHaveProperty('vectorDistance');
	expect(hnsw).toMatchObject({ vectorIndexOptions: { m: 16 } });
});
