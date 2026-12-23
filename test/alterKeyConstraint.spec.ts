import { describe, expect, it } from 'vitest';

import { getModifyIndexesScriptDtos } from '../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/indexesHelper.js';
import { getModifyPkConstraintsScriptDtos } from '../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/primaryKeyHelper.js';
import { getModifyUniqueKeyConstraintsScriptDtos } from '../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/uniqueKeyHelper.js';

const getStatements = dtos => dtos.map(({ script }) => script.replaceAll(/\s+/g, ' ').trim());

const getCollection = ({ oldColumns, newColumns, compMod = {} }) => ({
	isActivated: true,
	compMod: { keyspaceName: 's', bucketProperties: { isActivated: true } },
	properties: Object.fromEntries(
		Object.entries(newColumns).map(([name, column]) => [
			name,
			{ ...column, isActivated: true, compMod: { oldField: { name }, newField: { name } } },
		]),
	),
	role: {
		id: 'table',
		name: 't',
		isActivated: true,
		properties: oldColumns,
		compMod: { keyspaceName: 's', bucketProperties: { isActivated: true }, ...compMod },
	},
});

describe('ALTER script of the keys of columns with a technical name', () => {
	const getKeys = (ids, options = {}) => [
		{ constraintName: 'k', compositePrimaryKey: ids.map(keyId => ({ keyId })), ...options },
	];
	const oldColumns = { customer_id: { GUID: '1' }, region_code: { GUID: '2' } };
	const newProperties = [
		{ id: '11', name: 'Customer Id', code: 'customer_id' },
		{ id: '12', name: 'Region Code', code: 'region_code' },
	];
	const getPkStatements = newOptions =>
		getStatements(
			getModifyPkConstraintsScriptDtos(
				getCollection({
					oldColumns,
					newColumns: {},
					compMod: {
						newProperties,
						newIdToNameHashTable: { 11: 'customer_id', 12: 'region_code' },
						primaryKey: { old: getKeys(['1', '2']), new: getKeys(['11', '12'], newOptions) },
					},
				}),
			),
		);

	it('uses the technical names', () => {
		expect(getPkStatements({ indexStorageParameters: 'fillfactor=70' })[1]).toContain(
			'PRIMARY KEY ( customer_id, region_code )',
		);
	});

	it('changes the comment without recreating the key', () => {
		expect(getPkStatements({ indexComment: 'New' })).toEqual(["COMMENT ON CONSTRAINT k ON s.t IS 'New';"]);
	});
});

describe('ALTER script of a unique constraint that moves between the column and the table', () => {
	const ids = { a: '1', b: '2' };
	const getKey = (constraintName, columns, options = {}) => ({
		constraintName,
		compositeUniqueKey: columns.map(name => ({ keyId: ids[name] })),
		...options,
	});
	const onColumn = { GUID: '1', unique: true, uniqueKeyOptions: [{ id: 'o', constraintName: 'uq_a' }] };
	const onTable = { GUID: '1', compositeUniqueKey: true };
	const b = { GUID: '2' };
	const getUniqueStatements = ({ oldColumn, newColumn, oldKeys = undefined, newKeys = undefined }) =>
		getStatements(
			getModifyUniqueKeyConstraintsScriptDtos({
				collection: getCollection({
					oldColumns: { a: oldColumn, b },
					newColumns: { a: newColumn },
					compMod: { uniqueKey: { old: oldKeys, new: newKeys } },
				}),
				dbVersion: 'v17.x',
			}),
		);
	const ADD = 'ALTER TABLE IF EXISTS s.t ADD CONSTRAINT';
	const DROP = 'ALTER TABLE IF EXISTS s.t DROP CONSTRAINT IF EXISTS';

	it('only adds the second key', () => {
		expect(
			getUniqueStatements({
				oldColumn: onColumn,
				newColumn: onTable,
				newKeys: [getKey('uq_a', ['a']), getKey('uq_ab', ['a', 'b'])],
			}),
		).toEqual([`${ADD} uq_ab UNIQUE ( a, b );`]);
	});

	it('only drops the second key', () => {
		expect(
			getUniqueStatements({
				oldColumn: onTable,
				newColumn: onColumn,
				oldKeys: [getKey('uq_a', ['a']), getKey('uq_ab', ['a', 'b'])],
			}),
		).toEqual([`${DROP} uq_ab;`]);
	});

	it('only adds a second key on the same column', () => {
		expect(
			getUniqueStatements({
				oldColumn: onColumn,
				newColumn: onTable,
				newKeys: [getKey('uq_a', ['a']), getKey('uq_a2', ['a'])],
			}),
		).toEqual([`${ADD} uq_a2 UNIQUE ( a );`]);
	});

	it('changes the comment of the key that stays', () => {
		expect(
			getUniqueStatements({
				oldColumn: onTable,
				newColumn: { ...onColumn, uniqueKeyOptions: [{ constraintName: 'uq_a', indexComment: 'New' }] },
				oldKeys: [getKey('uq_a', ['a']), getKey('uq_ab', ['a', 'b'])],
			}),
		).toEqual([`${DROP} uq_ab;`, "COMMENT ON CONSTRAINT uq_a ON s.t IS 'New';"]);
	});

	const hiddenOnColumn = { ...onColumn, compositeUniqueKey: true };
	const tableKeys = [getKey('uq_a', ['a']), getKey('uq_ab', ['a', 'b'])];

	it('keeps a key that an older model has on a column of another key', () => {
		expect(
			getUniqueStatements({
				oldColumn: hiddenOnColumn,
				newColumn: onTable,
				oldKeys: tableKeys.slice(1),
				newKeys: tableKeys,
			}),
		).toEqual([]);
		expect(
			getUniqueStatements({
				oldColumn: onTable,
				newColumn: hiddenOnColumn,
				oldKeys: tableKeys,
				newKeys: tableKeys.slice(1),
			}),
		).toEqual([]);
	});

	it('only drops the other key of an older model', () => {
		expect(
			getUniqueStatements({ oldColumn: hiddenOnColumn, newColumn: onColumn, oldKeys: tableKeys.slice(1) }),
		).toEqual([`${DROP} uq_ab;`]);
	});

	it('keeps the key when an empty option is missing in one model', () => {
		const emptyOptions = { indexStorageParameters: '', indexTablespace: null, indexInclude: [] };

		expect(
			getUniqueStatements({
				oldColumn: onColumn,
				newColumn: { ...onColumn, uniqueKeyOptions: [{ constraintName: 'uq_a', ...emptyOptions }] },
			}),
		).toEqual([]);
	});

	it.each([
		{ difference: 'the alternate key flag', options: { alternateKey: true } },
		{ difference: 'an empty column type', options: { compositeUniqueKey: [{ keyId: '1', type: '' }] } },
	])('keeps the key when only $difference differs', ({ options }) => {
		const newKeys = [getKey('uq_a', ['a'], options)];

		expect(getUniqueStatements({ oldColumn: onColumn, newColumn: onTable, newKeys })).toEqual([]);
		expect(
			getUniqueStatements({
				oldColumn: onTable,
				newColumn: onTable,
				oldKeys: [getKey('uq_a', ['a'])],
				newKeys,
			}),
		).toEqual([]);
	});

	it('uses the key of the table when an older model also has it on the column', () => {
		expect(
			getUniqueStatements({
				oldColumn: onColumn,
				newColumn: hiddenOnColumn,
				newKeys: [getKey('uq_a', ['a', 'b'])],
			}),
		).toEqual([`${DROP} uq_a;`, `${ADD} uq_a UNIQUE ( a, b );`]);
	});

	it('recreates the key when its options changed', () => {
		expect(
			getUniqueStatements({
				oldColumn: onColumn,
				newColumn: onTable,
				newKeys: [getKey('uq_a', ['a'], { indexStorageParameters: 'fillfactor=70' })],
			}),
		).toEqual([`${DROP} uq_a;`, `${ADD} uq_a UNIQUE ( a ) WITH (fillfactor=70);`]);
	});
});

describe('ALTER script of the unique constraints of a column', () => {
	const getColumn = (...uniqueKeyOptions) => ({ GUID: '1', unique: true, uniqueKeyOptions });
	const getColumnStatements = (oldColumn, newColumn) =>
		getStatements(
			getModifyUniqueKeyConstraintsScriptDtos({
				collection: getCollection({ oldColumns: { a: oldColumn }, newColumns: { a: newColumn } }),
				dbVersion: 'v17.x',
			}),
		);
	const ADD = 'ALTER TABLE IF EXISTS s.t ADD CONSTRAINT';
	const DROP = 'ALTER TABLE IF EXISTS s.t DROP CONSTRAINT IF EXISTS';
	const first = { constraintName: 'uq_1' };
	const second = { constraintName: 'uq_2' };

	it('only changes the second one', () => {
		expect(
			getColumnStatements(
				getColumn(first, second),
				getColumn(first, { ...second, indexStorageParameters: 'fillfactor=70' }),
			),
		).toEqual([`${DROP} uq_2;`, `${ADD} uq_2 UNIQUE ( a ) WITH (fillfactor=70);`]);
	});

	it('drops all of them', () => {
		expect(getColumnStatements(getColumn(first, second), { GUID: '1', unique: false })).toEqual([
			`${DROP} uq_1;`,
			`${DROP} uq_2;`,
		]);
	});

	it('recreates the one that becomes deferrable', () => {
		expect(getColumnStatements(getColumn(first), getColumn({ ...first, deferrable: 'DEFERRABLE' }))).toEqual([
			`${DROP} uq_1;`,
			`${ADD} uq_1 UNIQUE ( a ) DEFERRABLE;`,
		]);
	});

	it.each([
		{ deferrable: 'NOT DEFERRABLE' },
		{ deferrable: '', deferrableConstraintCheckTime: 'INITIALLY DEFERRED' },
	])('keeps the one that is not deferrable: %o', options => {
		expect(getColumnStatements(getColumn({ ...first, ...options }), getColumn(first))).toEqual([]);
	});

	it.each([{ deferrableConstraintCheckTime: 'INITIALLY IMMEDIATE' }, { nullsDistinct: 'NULLS DISTINCT' }])(
		'keeps the one that has a default value: %o',
		options => {
			const deferrable = { ...first, deferrable: 'DEFERRABLE' };

			expect(getColumnStatements(getColumn(deferrable), getColumn({ ...deferrable, ...options }))).toEqual([]);
		},
	);

	it('keeps the one without a name when its options are missing', () => {
		expect(getColumnStatements({ GUID: '1', unique: true }, getColumn({}))).toEqual([]);
	});
});

describe('ALTER script when a renamed column takes the name of a deleted column', () => {
	const getCollectionWithRename = compMod => {
		const collection = getCollection({
			oldColumns: { a: { GUID: '1' }, b: { GUID: '2' }, c: { GUID: '3' } },
			newColumns: { a: { GUID: '2' } },
			compMod: {
				newProperties: [
					{ id: '2', name: 'a' },
					{ id: '3', name: 'c' },
				],
				...compMod,
			},
		});
		collection.properties.a.compMod.oldField.name = 'b';

		return collection;
	};
	const oldColumns = [{ keyId: '1' }, { keyId: '3' }];
	const newColumns = [{ keyId: '2' }, { keyId: '3' }];

	it('recreates the unique constraint', () => {
		const collection = getCollectionWithRename({
			uniqueKey: {
				old: [{ constraintName: 'k', compositeUniqueKey: oldColumns }],
				new: [{ constraintName: 'k', compositeUniqueKey: newColumns }],
			},
		});

		expect(getStatements(getModifyUniqueKeyConstraintsScriptDtos({ collection, dbVersion: 'v17.x' }))).toEqual([
			'ALTER TABLE IF EXISTS s.t DROP CONSTRAINT IF EXISTS k;',
			'ALTER TABLE IF EXISTS s.t ADD CONSTRAINT k UNIQUE ( a, c );',
		]);
	});

	it('recreates the primary key', () => {
		const collection = getCollectionWithRename({
			primaryKey: {
				old: [{ constraintName: 'k', compositePrimaryKey: oldColumns }],
				new: [{ constraintName: 'k', compositePrimaryKey: newColumns }],
			},
		});

		expect(getStatements(getModifyPkConstraintsScriptDtos(collection))).toEqual([
			'ALTER TABLE IF EXISTS s.t DROP CONSTRAINT IF EXISTS k;',
			'ALTER TABLE IF EXISTS s.t ADD CONSTRAINT k PRIMARY KEY ( a, c );',
		]);
	});

	it('recreates the index', () => {
		const index = { id: 'ix', indxName: 'ix', isActivated: true, index_method: 'btree' };
		const collection = getCollectionWithRename({
			Indxs: { old: [{ ...index, columns: oldColumns }], new: [{ ...index, columns: newColumns }] },
		});

		expect(getStatements(getModifyIndexesScriptDtos({ collection, dbVersion: 'v17.x' }))).toEqual([
			'DROP INDEX IF EXISTS s.ix;',
			expect.stringMatching(/^CREATE INDEX ix ON s\.t USING BTREE \( a.*, c/),
		]);
	});
});

describe('ALTER script of a key on a column that has another id', () => {
	const getKeyStatements = compMod =>
		getStatements(
			getModifyUniqueKeyConstraintsScriptDtos({
				collection: getCollection({
					oldColumns: { a: { GUID: '1' }, b: { GUID: '2' } },
					newColumns: {},
					compMod: {
						newProperties: [
							{ id: '11', name: 'a' },
							{ id: '2', name: 'b' },
						],
						uniqueKey: {
							old: [{ constraintName: 'k', compositeUniqueKey: [{ keyId: '1' }] }],
							new: [{ constraintName: 'k', compositeUniqueKey: [{ keyId: '11' }], indexComment: 'New' }],
						},
						...compMod,
					},
				}),
				dbVersion: 'v17.x',
			}),
		);

	it('only changes the comment when the models are compared by name', () => {
		expect(getKeyStatements({ newIdToNameHashTable: { 11: 'a', 2: 'b' } })).toEqual([
			"COMMENT ON CONSTRAINT k ON s.t IS 'New';",
		]);
	});

	it('uses the right column when an old column had the id of a new one', () => {
		const uniqueKey = {
			old: [{ constraintName: 'k', compositeUniqueKey: [{ keyId: '1' }] }],
			new: [
				{
					constraintName: 'k',
					compositeUniqueKey: [{ keyId: '2' }],
					indexStorageParameters: 'fillfactor=70',
				},
			],
		};
		const statements = getKeyStatements({
			newProperties: [
				{ id: '2', name: 'a' },
				{ id: '3', name: 'b' },
			],
			newIdToNameHashTable: { 2: 'a', 3: 'b' },
			uniqueKey,
		});

		expect(statements[1]).toContain('UNIQUE ( a )');
	});

	it('recreates the key when the models are compared by id', () => {
		const statements = getKeyStatements({ newProperties: [{ id: '11', name: 'a' }] });

		expect(statements[0]).toBe('ALTER TABLE IF EXISTS s.t DROP CONSTRAINT IF EXISTS k;');
		expect(statements[1]).toContain('ADD CONSTRAINT k UNIQUE ( a )');
	});
});

describe('ALTER script of a model that still has the index of a key', () => {
	const oldIndexes = ['pk', 'uq', 'ix'].map(indxName => ({ id: indxName, indxName, isActivated: true }));

	it('only drops the separate index', () => {
		const collection = getCollection({
			oldColumns: { a: { GUID: '1', primaryKey: true, primaryKeyOptions: [{ constraintName: 'pk' }] } },
			newColumns: {},
			compMod: {
				Indxs: { old: oldIndexes, new: [] },
				uniqueKey: { old: [{ constraintName: 'uq', compositeUniqueKey: [{ keyId: '1' }] }] },
			},
		});

		expect(getStatements(getModifyIndexesScriptDtos({ collection, dbVersion: 'v17.x' }))).toEqual([
			'DROP INDEX IF EXISTS s.ix;',
		]);
	});

	const getIndex = (keyId, options = {}) => ({
		id: 'ix',
		indxName: 'ix',
		isActivated: true,
		index_method: 'btree',
		columns: [{ keyId }],
		...options,
	});
	const getIndexStatements = newIndex =>
		getStatements(
			getModifyIndexesScriptDtos({
				collection: getCollection({
					oldColumns: { a: { GUID: '1' } },
					newColumns: {},
					compMod: {
						newProperties: [{ id: '11', name: 'Business A', code: 'a' }],
						newIdToNameHashTable: { 11: 'a' },
						Indxs: { old: [...oldIndexes.slice(0, 1), getIndex('1')], new: [newIndex] },
						primaryKey: { old: [{ constraintName: 'pk' }] },
					},
				}),
				dbVersion: 'v17.x',
			}),
		);

	it('keeps a separate index when only the column ids differ', () => {
		expect(getIndexStatements(getIndex('11'))).toEqual([]);
	});

	it('creates again a separate index that changed', () => {
		const [drop, create] = getIndexStatements(getIndex('11', { index_method: 'hash' }));

		expect(drop).toBe('DROP INDEX IF EXISTS s.ix;');
		expect(create).toMatch(/^CREATE INDEX ix ON s\.t USING HASH \( a/);
	});

	it('drops a separate index named in the leftover options of a column', () => {
		const collection = getCollection({
			oldColumns: { a: { GUID: '1', unique: false, uniqueKeyOptions: [{ constraintName: 'ix' }] } },
			newColumns: {},
			compMod: { Indxs: { old: [getIndex('1')], new: [] } },
		});

		expect(getStatements(getModifyIndexesScriptDtos({ collection, dbVersion: 'v17.x' }))).toEqual([
			'DROP INDEX IF EXISTS s.ix;',
		]);
	});
});
