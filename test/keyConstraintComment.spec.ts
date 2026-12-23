import { describe, expect, it } from 'vitest';

import { getModifyPkConstraintsScriptDtos } from '../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/primaryKeyHelper.js';
import { getModifyUniqueKeyConstraintsScriptDtos } from '../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/uniqueKeyHelper.js';
import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

const ddlProvider = createDdlProvider();

const createTable = (jsonSchema, isActivated = true) => {
	const table = ddlProvider.hydrateTable({
		tableData: {
			name: 't',
			columns: Object.keys(jsonSchema.properties).map(name => `${name} integer`),
			checkConstraints: [],
			foreignKeyConstraints: [],
			schemaData: { schemaName: 's', dbVersion: 'v17.x' },
			columnDefinitions: [],
			dbData: { dbVersion: 'v17.x' },
		},
		entityData: [{ storage_parameter: { autovacuum: {}, toast: {} } }],
		jsonSchema,
	});

	return ddlProvider.createTable(table, isActivated);
};

const column = (GUID, properties = {}) => ({ GUID, isActivated: true, ...properties });
const keys = [{ keyId: '1' }, { keyId: '2' }];

const KEY_TYPES = [
	{
		type: 'primary key',
		flag: 'primaryKey',
		optionsKeyword: 'primaryKeyOptions',
		compositeKeyword: 'compositePrimaryKey',
		getDtos: collection => getModifyPkConstraintsScriptDtos(collection),
	},
	{
		type: 'unique constraint',
		flag: 'unique',
		entityKeyword: 'uniqueKey',
		optionsKeyword: 'uniqueKeyOptions',
		compositeKeyword: 'compositeUniqueKey',
		getDtos: collection => getModifyUniqueKeyConstraintsScriptDtos({ collection, dbVersion: 'v17.x' }),
	},
].map(keyType => ({ entityKeyword: keyType.flag, ...keyType }));

const getScripts = dtos => dtos.map(({ script }) => script);

const COMMENT = "COMMENT ON CONSTRAINT k ON s.t IS 'New';";
const NO_COMMENT = 'COMMENT ON CONSTRAINT k ON s.t IS NULL;';

const COMMENT_CHANGES = [
	{ change: 'added', before: undefined, after: 'New', expected: COMMENT },
	{ change: 'changed', before: 'Old', after: 'New', expected: COMMENT },
	{ change: 'removed', before: 'Old', after: '', expected: NO_COMMENT },
];

describe.each(KEY_TYPES)('comment of a $type', ({ flag, entityKeyword, optionsKeyword, compositeKeyword, getDtos }) => {
	const getCollection = ({ oldColumn = {}, newColumn = {}, oldKeys = undefined, newKeys = undefined }) => ({
		compMod: { keyspaceName: 's', bucketProperties: { isActivated: true } },
		properties: { a: column('1', { ...newColumn, compMod: { oldField: { name: 'a' }, newField: { name: 'a' } } }) },
		role: {
			id: 'table',
			name: 't',
			isActivated: true,
			properties: { a: column('1', oldColumn), b: column('2') },
			compMod: {
				keyspaceName: 's',
				bucketProperties: { isActivated: true },
				[entityKeyword]: { old: oldKeys, new: newKeys },
			},
		},
	});
	const onColumn = options => ({ [flag]: true, [optionsKeyword]: [{ id: 'o', constraintName: 'k', ...options }] });
	const onTable = options => [{ id: 'o', constraintName: 'k', [compositeKeyword]: keys, ...options }];

	it('is written after the table for one column', () => {
		const script = createTable({ properties: { a: column('1', onColumn({ indexComment: "It's" })) } });

		expect(script).toMatch(/\);\s+COMMENT ON CONSTRAINT k ON s\.t IS E'It\\'s';\n$/);
	});

	it('is written after the table for several columns', () => {
		const script = createTable({
			properties: { a: column('1'), b: column('2') },
			[entityKeyword]: onTable({ indexComment: 'New' }),
		});

		expect(script).toMatch(/\);\s+COMMENT ON CONSTRAINT k ON s\.t IS 'New';\n$/);
	});

	it('is not written for a constraint without a name', () => {
		const script = createTable({
			properties: { a: column('1'), b: column('2') },
			[entityKeyword]: onTable({ constraintName: '', indexComment: 'New' }),
		});

		expect(script).not.toContain('COMMENT');
	});

	it('is commented out with its deactivated constraint', () => {
		const script = createTable({
			properties: {
				a: column('1', { ...onColumn({ indexComment: 'New' }), isActivated: false }),
				b: column('2'),
			},
		});

		expect(script).toContain(`/*\n${COMMENT}\n */`);
	});

	it('is written with a constraint added on one column', () => {
		const [script] = getScripts(getDtos(getCollection({ newColumn: onColumn({ indexComment: 'New' }) })));

		expect(script).toMatch(/^ALTER TABLE IF EXISTS s\.t\n\tADD CONSTRAINT k/);
		expect(script.endsWith(`;\n${COMMENT}`)).toBe(true);
	});

	it('is written with a constraint added on several columns', () => {
		const [script] = getScripts(getDtos(getCollection({ newKeys: onTable({ indexComment: 'New' }) })));

		expect(script).toMatch(/^ALTER TABLE IF EXISTS s\.t\n\tADD CONSTRAINT k/);
		expect(script.endsWith(`;\n${COMMENT}`)).toBe(true);
	});

	it.each(COMMENT_CHANGES)('is $change on one column without recreating it', ({ before, after, expected }) => {
		const collection = getCollection({
			oldColumn: onColumn({ indexComment: before }),
			newColumn: onColumn({ indexComment: after }),
		});

		expect(getScripts(getDtos(collection))).toEqual([expected]);
	});

	it.each(COMMENT_CHANGES)('is $change on several columns without recreating it', ({ before, after, expected }) => {
		const collection = getCollection({
			oldKeys: onTable({ indexComment: before }),
			newKeys: onTable({ indexComment: after }),
		});

		expect(getScripts(getDtos(collection))).toEqual([expected]);
	});

	it('is written once when the constraint is also recreated', () => {
		const collection = getCollection({
			oldKeys: onTable({ indexComment: 'Old' }),
			newKeys: onTable({ indexComment: 'New', indexStorageParameters: 'fillfactor=70' }),
		});
		const [drop, add, ...others] = getScripts(getDtos(collection));

		expect(drop).toContain('DROP CONSTRAINT');
		expect(add.endsWith(`;\n${COMMENT}`)).toBe(true);
		expect(others).toEqual([]);
	});

	it('is changed when the constraint moves from the column to the table', () => {
		const collection = getCollection({
			oldColumn: onColumn({ indexComment: 'Old' }),
			newColumn: { [flag]: true, [compositeKeyword]: true },
			newKeys: onTable({ [compositeKeyword]: [keys[0]], indexComment: 'New' }),
		});

		expect(getScripts(getDtos(collection))).toEqual([COMMENT]);
	});

	it('gives no statement when nothing changed', () => {
		const collection = getCollection({
			oldColumn: onColumn({ indexComment: 'Old' }),
			newColumn: onColumn({ indexComment: 'Old' }),
		});

		expect(getDtos(collection)).toEqual([]);
	});
});
