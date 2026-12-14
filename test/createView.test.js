const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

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

void test('creates a view from its select statement', () => {
	assert.equal(createView({}), 'CREATE VIEW s.v\nAS SELECT 1 AS n;\n');
});

void test('builds the select statement from the view columns', () => {
	assert.equal(
		createView({
			selectStatement: '',
			keys: [
				{ name: 'a', tableName: 't', isActivated: true, dbName: 's' },
				{ name: 'b', tableName: 't', alias: 'bb', isActivated: true, dbName: 's' },
			],
		}),
		'CREATE VIEW s.v\nAS SELECT s.t.a,\n\t\ts.t.b as bb\n\tFROM s.t;\n',
	);
});

void test('writes OR REPLACE, view options and the comment', () => {
	assert.equal(
		createView({ orReplace: true, viewOptions: { security_barrier: true }, comment: 'View comment' }),
		"CREATE OR REPLACE VIEW s.v\n\tWITH (security_barrier)\nAS SELECT 1 AS n;\n\nCOMMENT ON VIEW s.v IS 'View comment';\n",
	);
});

void test('writes WITH CHECK OPTION', () => {
	assert.equal(
		createView({ withCheckOption: true, checkTestingScope: 'LOCAL' }),
		'CREATE VIEW s.v\nAS SELECT 1 AS n\n\tWITH LOCAL CHECK OPTION;\n',
	);
});

void test('creates a materialized view with its options', () => {
	assert.equal(
		createView({
			materialized: true,
			ifNotExist: true,
			usingMethod: 'heap',
			storage_parameter: { fillfactor: 100, autovacuum: {}, toast: {} },
			view_tablespace_name: 'pg_default',
			withDataOption: true,
		}),
		'CREATE MATERIALIZED VIEW IF NOT EXISTS s.v USING heap\nWITH (\n\tfillfactor=100\n)\nTABLESPACE pg_default\nAS SELECT 1 AS n\nWITH DATA;\n',
	);
});

void test('writes the triggers of a view', () => {
	assert.equal(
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
		'CREATE VIEW s.v\nAS SELECT 1 AS n;\n\nCREATE TRIGGER trg INSTEAD OF INSERT\n\tON s.v\n\tFOR EACH ROW\n\tEXECUTE FUNCTION s.f();\n',
	);
});

void test('comments out a deactivated view', () => {
	assert.equal(createView({}, false), '/*\nCREATE VIEW s.v\nAS SELECT 1 AS n;\n */\n');
});

void test('HCK-19210: writes no schema for a temporary view', { todo: 'HCK-19210' }, () => {
	assert.equal(createView({ temporary: true }), 'CREATE TEMPORARY VIEW v\nAS SELECT 1 AS n;\n');
});

void test('HCK-19222: creates a recursive view with its column list', { todo: 'HCK-19222' }, () => {
	assert.match(
		createView({
			name: 'v_rec',
			recursive: true,
			keys: [{ name: 'n', tableName: 't', isActivated: true, dbName: 's' }],
			selectStatement: 'VALUES (1) UNION ALL SELECT n + 1 FROM v_rec WHERE n < 5',
		}),
		/^CREATE RECURSIVE VIEW s\.v_rec \(n\)\s+AS VALUES \(1\)/u,
	);
});

void test('HCK-19223: writes the check option only once', { todo: 'HCK-19223' }, () => {
	const script = createView({
		viewOptions: { check_option: 'local' },
		withCheckOption: true,
		checkTestingScope: 'CASCADED',
	});

	assert.equal(script.match(/check_option|CHECK OPTION/giu).length, 1);
});

void test('HCK-19339: leaves out a view without columns or select statement', { todo: 'HCK-19339' }, () => {
	assert.equal(createView({ selectStatement: '' }), '');
});
