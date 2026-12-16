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

it('reads the distance and options of a pgvector index', () => {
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

it('adds no pgvector property to other index methods', () => {
	const [btree] = prepareTableIndexes([
		indexRow({ index_method: 'btree', opclasses: ['pg_catalog.int4_ops'], storage_parameters: ['fillfactor=90'] }),
	]);

	expect(btree).not.toHaveProperty('vectorDistance');
	expect(btree).not.toHaveProperty('vectorIndexOptions');
});

it('leaves the distance empty when the operator class is not in the list', () => {
	const [hnsw] = prepareTableIndexes([
		indexRow({ index_method: 'hnsw', opclasses: ['public.halfvec_cosine_ops'], storage_parameters: ['m=16'] }),
	]);

	expect(hnsw).not.toHaveProperty('vectorDistance');
	expect(hnsw).toMatchObject({ vectorIndexOptions: { m: 16 } });
});

it('leaves the order out of expressions for methods other than btree', () => {
	const [hnsw, gin, btree] = prepareTableIndexes([
		indexRow({
			index_method: 'hnsw',
			columns: [null],
			expressions: ['((embedding)::halfvec(3))'],
			opclasses: ['public.halfvec_cosine_ops'],
			nulls_first: [null],
		}),
		indexRow({
			index_method: 'gin',
			columns: [null],
			expressions: ["to_tsvector('english'::regconfig, body)"],
			opclasses: ['pg_catalog.tsvector_ops'],
			nulls_first: [null],
		}),
		indexRow({
			index_method: 'btree',
			columns: [null],
			expressions: ['lower(email)'],
			opclasses: ['pg_catalog.text_ops'],
			ascendings: [true],
		}),
	]);

	expect(hnsw.indxExpression).toEqual([{ value: '((embedding)::halfvec(3)) public.halfvec_cosine_ops' }]);
	expect(gin.indxExpression).toEqual([{ value: "to_tsvector('english'::regconfig, body) pg_catalog.tsvector_ops" }]);
	expect(btree.indxExpression).toEqual([{ value: 'lower(email) pg_catalog.text_ops ASC NULLS LAST' }]);
});

it('keeps the included columns of an expression index out of its keys', () => {
	const [index] = prepareTableIndexes([
		indexRow({
			index_method: 'btree',
			index_unique: true,
			number_of_keys: 1,
			columns: [null, 'id'],
			expressions: ['lower(email)', 'id'],
			opclasses: ['pg_catalog.text_ops', null],
			collations: [null, null],
			ascendings: [true, true],
			nulls_first: [false, false],
		}),
	]);

	expect(index.indxExpression).toEqual([{ value: 'lower(email) pg_catalog.text_ops ASC NULLS LAST' }]);
	expect(index.include).toEqual([{ name: 'id' }]);
});
