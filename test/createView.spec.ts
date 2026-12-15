import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

const ddlProvider = createDdlProvider(null, null, null);

const createView = (properties, isActivated = true) =>
	ddlProvider.createView(
		{
			name: 'v',
			keys: [],
			viewOptions: {},
			selectStatement: 'SELECT 1 AS n',
			checkTestingScope: '',
			schemaName: 's',
			storage_parameter: { autovacuum: {}, toast: {} },
			triggers: [],
			...properties,
		},
		{ dbVersion: 'v17.x' },
		isActivated,
	);

it('creates a view from its select statement', () => {
	expect(createView({})).toBe('CREATE VIEW s.v\nAS SELECT 1 AS n;\n');
});

it('builds the select statement from the view columns', () => {
	expect(
		createView({
			selectStatement: '',
			keys: [
				{ name: 'a', tableName: 't', isActivated: true, dbName: 's' },
				{ name: 'b', tableName: 't', alias: 'bb', isActivated: true, dbName: 's' },
			],
		}),
	).toBe('CREATE VIEW s.v\nAS SELECT s.t.a,\n\t\ts.t.b as bb\n\tFROM s.t;\n');
});

it('writes OR REPLACE, view options and the comment', () => {
	expect(createView({ orReplace: true, viewOptions: { security_barrier: true }, comment: 'View comment' })).toBe(
		"CREATE OR REPLACE VIEW s.v\n\tWITH (security_barrier)\nAS SELECT 1 AS n;\n\nCOMMENT ON VIEW s.v IS 'View comment';\n",
	);
});

it('writes WITH CHECK OPTION', () => {
	expect(createView({ withCheckOption: true, checkTestingScope: 'LOCAL' })).toBe(
		'CREATE VIEW s.v\nAS SELECT 1 AS n\n\tWITH LOCAL CHECK OPTION;\n',
	);
});

it('creates a materialized view with its options', () => {
	expect(
		createView({
			materialized: true,
			ifNotExist: true,
			usingMethod: 'heap',
			storage_parameter: { fillfactor: 100, autovacuum: {}, toast: {} },
			view_tablespace_name: 'pg_default',
			withDataOption: true,
		}),
	).toBe(
		'CREATE MATERIALIZED VIEW IF NOT EXISTS s.v USING heap\nWITH (\n\tfillfactor=100\n)\nTABLESPACE pg_default\nAS SELECT 1 AS n\nWITH DATA;\n',
	);
});

it('writes the triggers of a view', () => {
	expect(
		createView({
			triggers: [
				{
					name: 'trg',
					triggerType: 'INSTEAD OF',
					triggerEvents: [{ triggerEvent: 'INSERT' }],
					triggerEachRowStatement: 'FOR EACH ROW',
					triggerFunction: 's.f()',
				},
			],
		}),
	).toBe(
		'CREATE VIEW s.v\nAS SELECT 1 AS n;\n\nCREATE TRIGGER trg INSTEAD OF INSERT\n\tON s.v\n\tFOR EACH ROW\n\tEXECUTE FUNCTION s.f();\n',
	);
});

it('comments out a deactivated view', () => {
	expect(createView({}, false)).toBe('/*\nCREATE VIEW s.v\nAS SELECT 1 AS n;\n */\n');
});

it.fails('HCK-19210: writes no schema for a temporary view', () => {
	expect(createView({ temporary: true })).toBe('CREATE TEMPORARY VIEW v\nAS SELECT 1 AS n;\n');
});

it.fails('HCK-19222: creates a recursive view with its column list', () => {
	expect(
		createView({
			name: 'v_rec',
			recursive: true,
			keys: [{ name: 'n', tableName: 't', isActivated: true, dbName: 's' }],
			selectStatement: 'VALUES (1) UNION ALL SELECT n + 1 FROM v_rec WHERE n < 5',
		}),
	).toMatch(/^CREATE RECURSIVE VIEW s\.v_rec \(n\)\s+AS VALUES \(1\)/u);
});

it.fails('HCK-19223: writes the check option only once', () => {
	const script = createView({
		viewOptions: { check_option: 'local' },
		withCheckOption: true,
		checkTestingScope: 'CASCADED',
	});

	expect(script.match(/check_option|CHECK OPTION/giu)).toHaveLength(1);
});

it.fails('HCK-19339: leaves out a view without columns or select statement', () => {
	expect(createView({ selectStatement: '' })).toBe('');
});
