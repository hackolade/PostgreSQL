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

it('HCK-19222: creates a recursive view with its column list', () => {
	expect(
		createView({
			name: 'v_rec',
			recursive: true,
			keys: [{ name: 'n', tableName: 't', isActivated: true, dbName: 's' }],
			selectStatement: 'VALUES (1) UNION ALL SELECT n + 1 FROM v_rec WHERE n < 5',
		}),
	).toMatch(/^CREATE RECURSIVE VIEW s\.v_rec \(n\)\s+AS VALUES \(1\)/u);
});

it('HCK-19475: writes the check option clause only, when the view options also hold one', () => {
	const script = createView({
		viewOptions: { check_option: 'local', security_barrier: true },
		withCheckOption: true,
		checkTestingScope: 'CASCADED',
	});

	expect(script).toBe(
		'CREATE VIEW s.v\n\tWITH (security_barrier)\nAS SELECT 1 AS n\n\tWITH CASCADED CHECK OPTION;\n',
	);
});

it('takes the check option scope from the view options when the clause has none', () => {
	expect(createView({ viewOptions: { check_option: 'local' }, withCheckOption: true })).toBe(
		'CREATE VIEW s.v\nAS SELECT 1 AS n\n\tWITH LOCAL CHECK OPTION;\n',
	);
});

it('lists the deactivated columns of a recursive view whose select statement is written by hand', () => {
	expect(
		createView({
			name: 'v_rec',
			recursive: true,
			keys: [
				{ name: 'n', isActivated: true },
				{ name: 'm', isActivated: false },
			],
			selectStatement: 'VALUES (1, 10) UNION ALL SELECT n + 1, m FROM v_rec WHERE n < 5',
		}),
	).toMatch(/^CREATE RECURSIVE VIEW s\.v_rec \(n, m\)\n/u);
});

it('leaves the deactivated columns out of a recursive view built from its columns', () => {
	expect(
		createView({
			name: 'v_rec',
			recursive: true,
			selectStatement: '',
			keys: [
				{ name: 'a', tableName: 't', isActivated: true, dbName: 's' },
				{ name: 'b', tableName: 't', isActivated: false, dbName: 's' },
			],
		}),
	).toMatch(/^CREATE RECURSIVE VIEW s\.v_rec \(a\)\n/u);
});

it('HCK-19339: leaves out a view whose columns have no source table and that has no select statement', () => {
	expect(createView({ selectStatement: '', keys: [{ name: 'a', isActivated: true }] })).toBe('');
});

it('writes the check_option view option when the check option clause is not set', () => {
	expect(createView({ viewOptions: { check_option: 'local' } })).toBe(
		'CREATE VIEW s.v\n\tWITH (check_option=local)\nAS SELECT 1 AS n;\n',
	);
});

it('HCK-19171: comments a materialized view with COMMENT ON MATERIALIZED VIEW', () => {
	expect(createView({ materialized: true, withDataOption: true, comment: 'MV comment' })).toBe(
		"CREATE MATERIALIZED VIEW s.v\nAS SELECT 1 AS n\nWITH DATA;\n\nCOMMENT ON MATERIALIZED VIEW s.v IS 'MV comment';\n",
	);
});

it('HCK-10484: writes no leading dot for a table outside a schema', () => {
	expect(
		createView({
			schemaName: '',
			selectStatement: '',
			keys: [
				{ name: 'a', tableName: 't', isActivated: true, dbName: '' },
				{ name: 'b', tableName: 't', isActivated: true },
			],
		}),
	).toBe('CREATE VIEW v\nAS SELECT t.a,\n\t\tt.b\n\tFROM t;\n');
});

it('writes a recursive view as a plain view when it has no column to list', () => {
	expect(
		createView({
			recursive: true,
			selectStatement:
				'WITH RECURSIVE r(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM r WHERE n < 5) SELECT n FROM r',
		}),
	).toBe(
		'CREATE VIEW s.v\nAS WITH RECURSIVE r(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM r WHERE n < 5) SELECT n FROM r;\n',
	);
});

it.each(['', '-- numbers\n', '/* first\n second */ -- numbers\n'])(
	'writes a plain view when the select statement already holds its own WITH RECURSIVE after %j',
	leadingComment => {
		const selectStatement = `${leadingComment}with recursive r(n, m) AS (VALUES (1, 2)) SELECT n, m FROM r`;

		expect(createView({ recursive: true, keys: [{ name: 'n', isActivated: true }], selectStatement })).toMatch(
			/^CREATE VIEW s\.v\nAS /u,
		);
	},
);

it.each([{ withCheckOption: true, checkTestingScope: 'LOCAL' }, { viewOptions: { check_option: 'local' } }])(
	'leaves the check option out of a recursive view: %j',
	properties => {
		expect(
			createView({
				recursive: true,
				keys: [{ name: 'n', isActivated: true }],
				selectStatement: 'VALUES (1)',
				...properties,
			}),
		).toBe('CREATE RECURSIVE VIEW s.v (n)\nAS VALUES (1);\n');
	},
);

it('HCK-19339: leaves out a view without columns or select statement', () => {
	expect(createView({ selectStatement: '' })).toBe('');
});
