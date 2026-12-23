import { expect, it } from 'vitest';

import { reorganizeConstraints } from '../reverse_engineering/helpers/postgresHelpers/reorganizeConstraints.js';
import { prepareTableConstraints } from '../reverse_engineering/helpers/postgresHelpers/tableHelper.js';

const tableColumns = ['id', 'code', 'label'].map((column_name, index) => ({
	column_name,
	ordinal_position: index + 1,
}));
const attributes = tableColumns.map(({ column_name }) => ({ name: column_name }));

const constraintRow = properties => ({
	constraint_name: 'k',
	index_name: 'k',
	constraint_type: 'p',
	constraint_keys: [1],
	description: null,
	storage_parameters: null,
	tablespace: null,
	...properties,
});

const indexRow = properties => ({
	indexname: 'k',
	number_of_keys: 1,
	columns: ['id'],
	index_indnullsnotdistinct: false,
	index_comment: null,
	...properties,
});

const reverse = ({ constraints, indexes }) =>
	reorganizeConstraints(attributes, prepareTableConstraints(constraints, tableColumns, indexes));

const getAttribute = ({ attributes }, name) => attributes.find(attribute => attribute.name === name);

const allOptions = { storage_parameters: ['fillfactor=70'], tablespace: 'fast', description: 'Key comment' };

const expectedOptions = {
	constraintName: 'k',
	indexInclude: [{ name: 'label' }],
	indexStorageParameters: 'fillfactor=70',
	indexTablespace: 'fast',
	indexComment: 'Key comment',
};

it('reads all the options of a primary key on one column', () => {
	const result = reverse({
		constraints: [constraintRow(allOptions)],
		indexes: [indexRow({ columns: ['id', 'label'] })],
	});

	expect(getAttribute(result, 'id').primaryKeyOptions).toEqual([expectedOptions]);
	expect(result.entityLevel.primaryKey).toEqual([]);
});

it('reads all the options of a primary key on several columns', () => {
	const { entityLevel } = reverse({
		constraints: [constraintRow({ ...allOptions, constraint_keys: [1, 2] })],
		indexes: [indexRow({ number_of_keys: 2, columns: ['id', 'code', 'label'] })],
	});

	expect(entityLevel.primaryKey).toEqual([{ ...expectedOptions, compositePrimaryKey: ['id', 'code'] }]);
});

it('reads all the options of a unique constraint on one column', () => {
	const result = reverse({
		constraints: [constraintRow({ ...allOptions, constraint_type: 'u' })],
		indexes: [indexRow({ columns: ['id', 'label'], index_indnullsnotdistinct: true })],
	});

	expect(getAttribute(result, 'id').uniqueKeyOptions).toEqual([
		{ ...expectedOptions, nullsDistinct: 'NULLS NOT DISTINCT' },
	]);
	expect(result.entityLevel.uniqueKey).toEqual([]);
});

it('reads all the options of a unique constraint on several columns', () => {
	const { entityLevel } = reverse({
		constraints: [constraintRow({ ...allOptions, constraint_type: 'u', constraint_keys: [1, 2] })],
		indexes: [indexRow({ number_of_keys: 2, columns: ['id', 'code', 'label'], index_indnullsnotdistinct: true })],
	});

	expect(entityLevel.uniqueKey).toEqual([
		{ ...expectedOptions, compositeUniqueKey: ['id', 'code'], nullsDistinct: 'NULLS NOT DISTINCT' },
	]);
});

it.each([
	['p', 'primaryKey'],
	['u', 'uniqueKey'],
])('adds no included columns to a constraint without them (%s)', (constraint_type, keyword) => {
	const { entityLevel } = reverse({
		constraints: [constraintRow({ constraint_type, constraint_keys: [1, 2] })],
		indexes: [indexRow({ number_of_keys: 2, columns: ['id', 'code'] })],
	});

	expect(entityLevel[keyword][0]).not.toHaveProperty('indexInclude');
	expect(entityLevel[keyword][0]).not.toHaveProperty('nullsDistinct');
});
