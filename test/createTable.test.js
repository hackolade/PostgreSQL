const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

const ddlProvider = createDdlProvider(null, null, null);

const table = properties => ({
	name: 't',
	columns: ['id integer', 'label text'],
	columnDefinitions: [
		{ name: 'id', type: 'integer', isActivated: true },
		{ name: 'label', type: 'text', isActivated: true },
	],
	checkConstraints: [],
	foreignKeyConstraints: [],
	keyConstraints: [],
	schemaData: { schemaName: 's' },
	dbData: { dbVersion: 'v17.x' },
	partitioning: { compositePartitionKey: [] },
	storage_parameter: { autovacuum: {}, toast: {} },
	...properties,
});

const createTable = (properties, isActivated = true) => ddlProvider.createTable(table(properties), isActivated);

void test('creates a table with its schema', () => {
	assert.equal(createTable({}), 'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n');
});

void test('writes UNLOGGED and IF NOT EXISTS', () => {
	assert.equal(
		createTable({ unlogged: true, ifNotExist: true }),
		'CREATE UNLOGGED TABLE IF NOT EXISTS s.t (\n\tid integer,\n\tlabel text\n);\n',
	);
});

void test('writes key, check and foreign key constraints after the columns', () => {
	assert.equal(
		createTable({
			keyConstraints: [
				{ keyType: 'PRIMARY KEY', name: 'pk_t', columns: [{ name: 'id', isActivated: true }], include: [] },
			],
			checkConstraints: ['CONSTRAINT chk CHECK (id > 0)'],
			foreignKeyConstraints: [
				{ statement: 'CONSTRAINT fk FOREIGN KEY (id) REFERENCES s.p (id)', isActivated: true },
			],
		}),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text,\n\tCONSTRAINT pk_t PRIMARY KEY (id),\n\tCONSTRAINT chk CHECK (id > 0),\n\tCONSTRAINT fk FOREIGN KEY (id) REFERENCES s.p (id)\n);\n',
	);
});

void test('writes the options of a key constraint', () => {
	assert.equal(
		createTable({
			keyConstraints: [
				{
					keyType: 'UNIQUE NULLS NOT DISTINCT',
					name: 'uk_t',
					columns: [{ name: 'label', isActivated: true }],
					include: [{ name: 'id', isActivated: true }],
					storageParameters: 'fillfactor=75',
					tablespace: 'pg_default',
					deferrable: 'DEFERRABLE',
					deferrableConstraintCheckTime: 'INITIALLY IMMEDIATE',
				},
			],
		}),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text,\n\tCONSTRAINT uk_t UNIQUE NULLS NOT DISTINCT (label) INCLUDE (id) WITH (fillfactor=75) USING INDEX TABLESPACE pg_default DEFERRABLE INITIALLY IMMEDIATE\n);\n',
	);
});

void test('writes INHERITS', () => {
	assert.equal(
		createTable({ inherits: '(parent)' }),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) INHERITS (parent);\n',
	);
});

void test('writes PARTITION BY on keys or on an expression', () => {
	assert.equal(
		createTable({
			partitioning: {
				partitionMethod: 'RANGE',
				partitionBy: 'keys',
				compositePartitionKey: [{ name: 'id', isActivated: true }],
			},
		}),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) PARTITION BY RANGE (id);\n',
	);
	assert.equal(
		createTable({
			partitioning: {
				partitionMethod: 'LIST',
				partitionBy: 'expression',
				partitioning_expression: 'lower(label)',
				compositePartitionKey: [],
			},
		}),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) PARTITION BY LIST (lower(label));\n',
	);
});

void test('writes a partition with its bounds', () => {
	assert.match(
		createTable({ partitionOf: 's.parent', partitionBounds: 'FOR VALUES IN (1)' }),
		/^CREATE TABLE s\.t\n PARTITION OF s\.parent\s+FOR VALUES IN \(1\);\n$/u,
	);
});

void test('writes the access method, storage parameters and tablespace', () => {
	assert.equal(
		createTable({
			usingMethod: 'heap',
			storage_parameter: { fillfactor: 90, autovacuum: {}, toast: {} },
			table_tablespace_name: 'pg_default',
		}),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) USING heap\nWITH (\n\tfillfactor=90\n)\nTABLESPACE pg_default;\n',
	);
});

void test('writes the table comment', () => {
	assert.equal(
		createTable({ description: "Table's comment" }),
		"CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n\nCOMMENT ON TABLE s.t IS E'Table\\'s comment';\n",
	);
});

void test('writes triggers after the table', () => {
	assert.equal(
		createTable({
			triggers: [
				{
					name: 'trg',
					triggerOrReplace: true,
					triggerType: 'AFTER',
					triggerEvents: [{ triggerEvent: 'INSERT' }, { triggerEvent: 'DELETE' }],
					triggerEachRowStatement: 'FOR EACH STATEMENT',
					triggerFunction: 's.log_change()',
				},
			],
		}),
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n\nCREATE OR REPLACE TRIGGER trg AFTER INSERT OR DELETE\n\tON s.t\n\tFOR EACH STATEMENT\n\tEXECUTE FUNCTION s.log_change();\n',
	);
});

void test('comments out a deactivated table', () => {
	assert.equal(createTable({}, false), '/*\nCREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n */\n');
});

void test('writes a check constraint', () => {
	assert.equal(
		ddlProvider.createCheckConstraint({ name: 'chk', expression: 'price > 0', noInherit: true }),
		'CONSTRAINT chk CHECK (price > 0) NO INHERIT',
	);
});

void test(
	'HCK-19169: keeps the comma before the constraints when the last column is deactivated',
	{ todo: 'HCK-19169' },
	() => {
		assert.equal(
			createTable({
				columns: ['id integer', '-- label text'],
				columnDefinitions: [
					{ name: 'id', type: 'integer', isActivated: true },
					{ name: 'label', type: 'text', isActivated: false },
				],
				checkConstraints: ['CONSTRAINT chk CHECK (id > 0)'],
			}),
			'CREATE TABLE s.t (\n\tid integer,\n\t-- label text,\n\tCONSTRAINT chk CHECK (id > 0)\n);\n',
		);
	},
);

void test('HCK-19199: writes storage parameters set to false', { todo: 'HCK-19199' }, () => {
	assert.match(
		createTable({ storage_parameter: { autovacuum_enabled: false, autovacuum: {}, toast: {} } }),
		/WITH \(\n\tautovacuum_enabled=false\n\)/u,
	);
});

void test(
	'HCK-19201: wraps the trigger condition, quotes the name and writes the comment',
	{ todo: 'HCK-19201' },
	() => {
		const script = createTable({
			triggers: [
				{
					name: 'Touch row',
					triggerType: 'BEFORE',
					triggerEvents: [{ triggerEvent: 'UPDATE' }],
					triggerEachRowStatement: 'FOR EACH ROW',
					triggerCondition: 'NEW.id <> OLD.id',
					triggerFunction: 's.f()',
					triggerComments: 'Trigger comment',
				},
			],
		});

		assert.match(script, /CREATE TRIGGER "Touch row" BEFORE UPDATE/u);
		assert.match(script, /\tWHEN \(NEW\.id <> OLD\.id\)\n/u);
		assert.match(script, /COMMENT ON TRIGGER "Touch row" ON s\.t IS 'Trigger comment';/u);
	},
);

void test('HCK-19202: writes ON COMMIT of a temporary table', { todo: 'HCK-19202' }, () => {
	assert.match(createTable({ temporary: true, on_commit: 'DROP' }), /\) ON COMMIT DROP;\n$/u);
});

void test('HCK-19206: writes the comment of a key constraint', { todo: 'HCK-19206' }, () => {
	assert.match(
		createTable({
			keyConstraints: [
				{
					keyType: 'PRIMARY KEY',
					name: 'pk_t',
					columns: [{ name: 'id', isActivated: true }],
					include: [],
					comment: 'Key comment',
				},
			],
		}),
		/COMMENT ON CONSTRAINT pk_t ON s\.t IS 'Key comment';/u,
	);
});

void test('HCK-19210: writes no schema for a temporary table', { todo: 'HCK-19210' }, () => {
	assert.equal(createTable({ temporary: true }), 'CREATE TEMPORARY TABLE t (\n\tid integer,\n\tlabel text\n);\n');
});

void test('HCK-19211: quotes and schema-qualifies the INHERITS parents', { todo: 'HCK-19211' }, () => {
	const { inherits } = ddlProvider.hydrateTable({
		tableData: {
			dbData: { dbVersion: 'v17.x' },
			relatedSchemas: {
				base: { code: 'Base Table', collectionName: 'base', bucketName: 'core' },
				user: { collectionName: 'user', bucketName: 'core' },
			},
		},
		entityData: [{ inherits: [{ parentTable: 'base' }, { parentTable: 'user' }] }],
		jsonSchema: { properties: {} },
	});

	assert.equal(inherits, '(core."Base Table", core."user")');
});

void test('HCK-19207: writes PARTITION OF with the technical name of the parent', { todo: 'HCK-19207' }, () => {
	const { partitionOf } = ddlProvider.hydrateTable({
		tableData: {
			dbData: { dbVersion: 'v17.x' },
			relatedSchemas: { parent: { code: 'event_log', collectionName: 'Event log', bucketName: 'sales' } },
		},
		entityData: [{ partitionOf: 'parent' }],
		jsonSchema: { properties: {} },
	});

	assert.equal(partitionOf, 'sales.event_log');
});

void test('HCK-19216: writes only column names in CREATE TABLE AS', { todo: 'HCK-19216' }, () => {
	assert.equal(
		createTable({ selectStatement: "SELECT 1 AS id, 'a' AS label" }),
		"CREATE TABLE s.t (id, label) AS SELECT 1 AS id, 'a' AS label;\n",
	);
});

void test('HCK-19219: keeps the parentheses of a check made of several conditions', { todo: 'HCK-19219' }, () => {
	assert.equal(
		ddlProvider.createCheckConstraint({ name: 'chk', expression: '(price > 0) OR (price IS NULL)' }),
		'CONSTRAINT chk CHECK ((price > 0) OR (price IS NULL))',
	);
});
