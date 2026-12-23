import { expect, it } from 'vitest';

import { reorganizeConstraints } from '../reverse_engineering/helpers/postgresHelpers/reorganizeConstraints.js';
import {
	excludeConstraintIndexes,
	prepareTableConstraints,
	prepareTableIndexes,
} from '../reverse_engineering/helpers/postgresHelpers/tableHelper.js';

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

it.each([
	['p', [1]],
	['p', [1, 2]],
	['u', [1]],
	['u', [1, 2]],
])('uses the comment of the index when the constraint has none (%s, %j)', (constraint_type, constraint_keys) => {
	const getComment = description => {
		const { uniqueKey, primaryKey } = prepareTableConstraints(
			[constraintRow({ constraint_type, constraint_keys, description })],
			tableColumns,
			[
				indexRow({
					number_of_keys: constraint_keys.length,
					columns: ['id', 'code'],
					index_comment: 'Index comment',
				}),
			],
		);

		return [...primaryKey, ...uniqueKey][0].indexComment;
	};

	expect(getComment(null)).toBe('Index comment');
	expect(getComment('Key comment')).toBe('Key comment');
});

it('imports only the indexes that do not belong to a primary key or unique constraint', () => {
	const indexes = ['pk', 'uk', 'ex', 'ix_same_columns_as_pk', 'ix_parent'].map(indexname =>
		indexRow({
			indexname,
			index_method: 'btree',
			index_unique: true,
			expressions: ['id'],
			collations: [null],
			opclasses: ['pg_catalog.int4_ops'],
			ascendings: [true],
			nulls_first: [false],
		}),
	);
	const constraints = [
		constraintRow({ constraint_name: 'pk', index_name: 'pk' }),
		constraintRow({ constraint_name: 'uk', index_name: 'uk', constraint_type: 'u' }),
		constraintRow({ constraint_name: 'ex', index_name: 'ex', constraint_type: 'x' }),
		constraintRow({ constraint_name: 'fk', index_name: 'ix_parent', constraint_type: 'f' }),
		constraintRow({ constraint_name: 'chk', index_name: null, constraint_type: 'c' }),
	];

	expect(prepareTableIndexes(excludeConstraintIndexes(indexes, constraints)).map(index => index.indxName)).toEqual([
		'ex',
		'ix_same_columns_as_pk',
		'ix_parent',
	]);
});

const uniqueRow = (name, constraint_keys) =>
	constraintRow({ constraint_name: name, index_name: name, constraint_type: 'u', constraint_keys });

const getConstraintNames = ({ attributes, entityLevel }) => ({
	column: attributes.flatMap(({ primaryKeyOptions = [], uniqueKeyOptions = [] }) =>
		[...primaryKeyOptions, ...uniqueKeyOptions].map(({ constraintName }) => constraintName),
	),
	table: [...entityLevel.primaryKey, ...entityLevel.uniqueKey].map(({ constraintName }) => constraintName),
});

it.each([
	{
		title: 'a primary key column that is also in a unique constraint on several columns',
		constraints: [constraintRow({ constraint_name: 'pk' }), uniqueRow('uk', [1, 2])],
		expected: { column: [], table: ['pk', 'uk'] },
	},
	{
		title: 'a unique column that is also in a unique constraint on several columns',
		constraints: [uniqueRow('uk_1', [1]), uniqueRow('uk_2', [1, 2])],
		expected: { column: [], table: ['uk_1', 'uk_2'] },
	},
	{
		title: 'a column with a primary key and two unique constraints',
		constraints: [constraintRow({ constraint_name: 'pk' }), uniqueRow('uk_1', [1]), uniqueRow('uk_2', [1])],
		expected: { column: [], table: ['pk', 'uk_1', 'uk_2'] },
	},
	{
		title: 'keys on separate columns',
		constraints: [constraintRow({ constraint_name: 'pk' }), uniqueRow('uk', [2])],
		expected: { column: ['pk', 'uk'], table: [] },
	},
])('keeps every constraint of $title', ({ constraints, expected }) => {
	expect(getConstraintNames(reverse({ constraints, indexes: [] }))).toEqual(expected);
});
