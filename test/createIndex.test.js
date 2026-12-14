const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

const ddlProvider = createDdlProvider(null, null, null);

const createIndex = (properties, isParentActivated = true) =>
	ddlProvider.createIndex(
		't',
		{
			isActivated: true,
			indxName: 'ix',
			index_method: 'btree',
			columns: [{ name: 'a', isActivated: true }],
			indxExpression: [],
			include: [],
			index_storage_parameter: {},
			vectorIndexOptions: {},
			schemaName: 's',
			...properties,
		},
		{ dbVersion: 'v17.x' },
		isParentActivated,
	);

const normalize = script => script.replaceAll(/\s+/gu, ' ').trim();

void test('creates an index with its method', () => {
	assert.equal(createIndex({}), 'CREATE INDEX ix\n ON s.t USING BTREE (a) ;\n');
});

void test('writes all btree options and the index comment', () => {
	assert.equal(
		createIndex({
			concurrently: true,
			ifNotExist: true,
			columns: [
				{ name: 'a', sortOrder: 'DESC', nullsOrder: 'NULLS LAST', isActivated: true },
				{ name: 'b', sortOrder: 'ASC', nullsOrder: 'NULLS FIRST', isActivated: true },
			],
			include: [{ name: 'c', isActivated: true }],
			index_storage_parameter: { index_fillfactor: 80, deduplicate_items: true },
			index_tablespace_name: 'pg_default',
			where: "c <> 'retired'",
			indexComment: 'Index comment',
		}),
		"CREATE INDEX CONCURRENTLY IF NOT EXISTS ix\n ON s.t USING BTREE (a DESC NULLS LAST, b ASC NULLS FIRST) \n INCLUDE (c)\n WITH (\n\tfillfactor=80,\n\tdeduplicate_items=ON)\n TABLESPACE pg_default\n WHERE c <> 'retired';\n\nCOMMENT ON INDEX s.ix IS 'Index comment';\n",
	);
});

void test('writes the storage parameters of each index method', () => {
	assert.equal(
		createIndex({
			index_method: 'gist',
			index_storage_parameter: { index_fillfactor: 90, index_buffering: 'AUTO' },
		}),
		'CREATE INDEX ix\n ON s.t USING GIST (a) \n WITH (\n\tfillfactor=90,\n\tbuffering=AUTO);\n',
	);
	assert.equal(
		createIndex({
			index_method: 'gin',
			index_storage_parameter: { fastupdate: true, gin_pending_list_limit: 4096 },
		}),
		'CREATE INDEX ix\n ON s.t USING GIN (a) \n WITH (\n\tfastupdate=ON,\n\tgin_pending_list_limit=4096);\n',
	);
	assert.equal(
		createIndex({ index_method: 'brin', index_storage_parameter: { pages_per_range: 64, autosummarize: true } }),
		'CREATE INDEX ix\n ON s.t USING BRIN (a) \n WITH (\n\tpages_per_range=64,\n\tautosummarize=ON);\n',
	);
});

void test('writes ON ONLY', () => {
	assert.equal(createIndex({ only: true }), 'CREATE INDEX ix\n ON ONLY s.t USING BTREE (a) ;\n');
});

void test('quotes names with special characters', () => {
	assert.equal(
		ddlProvider.createIndex(
			'Mixed Table',
			{
				isActivated: true,
				indxName: 'Ix Mixed',
				index_method: 'btree',
				columns: [{ name: 'user', isActivated: true }],
				indxExpression: [],
				include: [],
				index_storage_parameter: {},
				schemaName: 'Mixed Schema',
			},
			{ dbVersion: 'v17.x' },
			true,
		),
		'CREATE INDEX "Ix Mixed"\n ON "Mixed Schema"."Mixed Table" USING BTREE ("user") ;\n',
	);
});

void test('comments out a deactivated index', () => {
	assert.equal(createIndex({ isActivated: false }), '/*\nCREATE INDEX ix\n ON s.t USING BTREE (a) ;\n */\n');
});

void test('HCK-19196: keeps the columns next to an expression and wraps each expression', { todo: 'HCK-19196' }, () => {
	assert.match(
		createIndex({ indxExpression: [{ value: 'lower(email)' }] }),
		/USING BTREE \(a, \(lower\(email\)\)\)/u,
	);
	assert.match(createIndex({ columns: [], indxExpression: [{ value: 'a + b' }] }), /USING BTREE \(\(a \+ b\)\)/u);
});

void test('HCK-19200: writes the operator class and options of a pgvector index', { todo: 'HCK-19200' }, () => {
	const script = normalize(
		createIndex({
			index_method: 'hnsw',
			columns: [{ name: 'embedding', isActivated: true }],
			vectorDistance: 'vector_cosine_ops',
			vectorIndexOptions: { m: 16, ef_construction: 64 },
		}),
	);

	assert.match(script, /\(embedding vector_cosine_ops\)/u);
	assert.match(script, /WITH \(m ?= ?16, ef_construction ?= ?64\)/u);
});

void test('HCK-19217: writes INCLUDE before NULLS NOT DISTINCT', { todo: 'HCK-19217' }, () => {
	assert.match(
		normalize(
			createIndex({
				unique: true,
				nullsDistinct: 'NULLS NOT DISTINCT',
				include: [{ name: 'b', isActivated: true }],
			}),
		),
		/\(a\) INCLUDE \(b\) NULLS NOT DISTINCT/u,
	);
});
