import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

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

it('creates a table with its schema', () => {
	expect(createTable({})).toBe('CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n');
});

it('writes UNLOGGED and IF NOT EXISTS', () => {
	expect(createTable({ unlogged: true, ifNotExist: true })).toBe(
		'CREATE UNLOGGED TABLE IF NOT EXISTS s.t (\n\tid integer,\n\tlabel text\n);\n',
	);
});

it('writes key, check and foreign key constraints after the columns', () => {
	expect(
		createTable({
			keyConstraints: [
				{ keyType: 'PRIMARY KEY', name: 'pk_t', columns: [{ name: 'id', isActivated: true }], include: [] },
			],
			checkConstraints: ['CONSTRAINT chk CHECK (id > 0)'],
			foreignKeyConstraints: [
				{ statement: 'CONSTRAINT fk FOREIGN KEY (id) REFERENCES s.p (id)', isActivated: true },
			],
		}),
	).toBe(
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text,\n\tCONSTRAINT pk_t PRIMARY KEY (id),\n\tCONSTRAINT chk CHECK (id > 0),\n\tCONSTRAINT fk FOREIGN KEY (id) REFERENCES s.p (id)\n);\n',
	);
});

it('writes the options of a key constraint', () => {
	expect(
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
	).toBe(
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text,\n\tCONSTRAINT uk_t UNIQUE NULLS NOT DISTINCT (label) INCLUDE (id) WITH (fillfactor=75) USING INDEX TABLESPACE pg_default DEFERRABLE INITIALLY IMMEDIATE\n);\n',
	);
});

it('writes INHERITS', () => {
	expect(createTable({ inherits: '(parent)' })).toBe(
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) INHERITS (parent);\n',
	);
});

it('writes PARTITION BY on keys or on an expression', () => {
	expect(
		createTable({
			partitioning: {
				partitionMethod: 'RANGE',
				partitionBy: 'keys',
				compositePartitionKey: [{ name: 'id', isActivated: true }],
			},
		}),
	).toBe('CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) PARTITION BY RANGE (id);\n');
	expect(
		createTable({
			partitioning: {
				partitionMethod: 'LIST',
				partitionBy: 'expression',
				partitioning_expression: 'lower(label)',
				compositePartitionKey: [],
			},
		}),
	).toBe('CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) PARTITION BY LIST (lower(label));\n');
});

it('writes a partition with its bounds', () => {
	expect(createTable({ partitionOf: 's.parent', partitionBounds: 'FOR VALUES IN (1)' })).toMatch(
		/^CREATE TABLE s\.t\n PARTITION OF s\.parent\s+FOR VALUES IN \(1\);\n$/u,
	);
});

it('writes the access method, storage parameters and tablespace', () => {
	expect(
		createTable({
			usingMethod: 'heap',
			storage_parameter: { fillfactor: 90, autovacuum: {}, toast: {} },
			table_tablespace_name: 'pg_default',
		}),
	).toBe(
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n) USING heap\nWITH (\n\tfillfactor=90\n)\nTABLESPACE pg_default;\n',
	);
});

it('writes the table comment', () => {
	expect(createTable({ description: "Table's comment" })).toBe(
		"CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n\nCOMMENT ON TABLE s.t IS E'Table\\'s comment';\n",
	);
});

it('writes triggers after the table', () => {
	expect(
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
	).toBe(
		'CREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n\nCREATE OR REPLACE TRIGGER trg AFTER INSERT OR DELETE\n\tON s.t\n\tFOR EACH STATEMENT\n\tEXECUTE FUNCTION s.log_change();\n',
	);
});

it('comments out a deactivated table', () => {
	expect(createTable({}, false)).toBe('/*\nCREATE TABLE s.t (\n\tid integer,\n\tlabel text\n);\n */\n');
});

it('writes a check constraint', () => {
	expect(ddlProvider.createCheckConstraint({ name: 'chk', expression: 'price > 0', noInherit: true })).toBe(
		'CONSTRAINT chk CHECK (price > 0) NO INHERIT',
	);
});

it.fails('HCK-19169: keeps the comma before the constraints when the last column is deactivated', () => {
	expect(
		createTable({
			columns: ['id integer', '-- label text'],
			columnDefinitions: [
				{ name: 'id', type: 'integer', isActivated: true },
				{ name: 'label', type: 'text', isActivated: false },
			],
			checkConstraints: ['CONSTRAINT chk CHECK (id > 0)'],
		}),
	).toBe('CREATE TABLE s.t (\n\tid integer,\n\t-- label text,\n\tCONSTRAINT chk CHECK (id > 0)\n);\n');
});

it.fails('HCK-19199: writes storage parameters set to false', () => {
	expect(createTable({ storage_parameter: { autovacuum_enabled: false, autovacuum: {}, toast: {} } })).toMatch(
		/WITH \(\n\tautovacuum_enabled=false\n\)/u,
	);
});

it.fails('HCK-19201: wraps the trigger condition, quotes the name and writes the comment', () => {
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

	expect(script).toMatch(/CREATE TRIGGER "Touch row" BEFORE UPDATE/u);
	expect(script).toMatch(/\tWHEN \(NEW\.id <> OLD\.id\)\n/u);
	expect(script).toMatch(/COMMENT ON TRIGGER "Touch row" ON s\.t IS 'Trigger comment';/u);
});

it.fails('HCK-19202: writes ON COMMIT of a temporary table', () => {
	expect(createTable({ temporary: true, on_commit: 'DROP' })).toMatch(/\) ON COMMIT DROP;\n$/u);
});

it.fails('HCK-19206: writes the comment of a key constraint', () => {
	expect(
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
	).toMatch(/COMMENT ON CONSTRAINT pk_t ON s\.t IS 'Key comment';/u);
});

it.fails('HCK-19210: writes no schema for a temporary table', () => {
	expect(createTable({ temporary: true })).toBe('CREATE TEMPORARY TABLE t (\n\tid integer,\n\tlabel text\n);\n');
});

it.fails('HCK-19211: quotes and schema-qualifies the INHERITS parents', () => {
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

	expect(inherits).toBe('(core."Base Table", core."user")');
});

it.fails('HCK-19207: writes PARTITION OF with the technical name of the parent', () => {
	const { partitionOf } = ddlProvider.hydrateTable({
		tableData: {
			dbData: { dbVersion: 'v17.x' },
			relatedSchemas: { parent: { code: 'event_log', collectionName: 'Event log', bucketName: 'sales' } },
		},
		entityData: [{ partitionOf: 'parent' }],
		jsonSchema: { properties: {} },
	});

	expect(partitionOf).toBe('sales.event_log');
});

it.fails('HCK-19216: writes only column names in CREATE TABLE AS', () => {
	expect(createTable({ selectStatement: "SELECT 1 AS id, 'a' AS label" })).toBe(
		"CREATE TABLE s.t (id, label) AS SELECT 1 AS id, 'a' AS label;\n",
	);
});

it.fails('HCK-19219: keeps the parentheses of a check made of several conditions', () => {
	expect(ddlProvider.createCheckConstraint({ name: 'chk', expression: '(price > 0) OR (price IS NULL)' })).toBe(
		'CONSTRAINT chk CHECK ((price > 0) OR (price IS NULL))',
	);
});
