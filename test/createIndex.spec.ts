import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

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

const normalize = script => script.replaceAll(/\s+/gu, ' ').replaceAll('( ', '(').replaceAll(' )', ')').trim();

it('creates an index with its method', () => {
	expect(createIndex({})).toBe('CREATE INDEX ix\n\tON s.t USING BTREE (\n\t\ta\n\t);\n');
});

it('writes all btree options and the index comment', () => {
	expect(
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
	).toBe(
		"CREATE INDEX CONCURRENTLY IF NOT EXISTS ix\n\tON s.t USING BTREE (\n\t\ta DESC NULLS LAST,\n\t\tb ASC NULLS FIRST\n\t)\n\tINCLUDE (\n\t\tc\n\t)\n\tWITH (\n\t\tfillfactor=80,\n\t\tdeduplicate_items=ON\n\t)\n\tTABLESPACE pg_default\n\tWHERE c <> 'retired';\n\nCOMMENT ON INDEX s.ix IS 'Index comment';\n",
	);
});

it('writes the storage parameters of each index method', () => {
	expect(
		createIndex({
			index_method: 'gist',
			index_storage_parameter: { index_fillfactor: 90, index_buffering: 'AUTO' },
		}),
	).toBe(
		'CREATE INDEX ix\n\tON s.t USING GIST (\n\t\ta\n\t)\n\tWITH (\n\t\tfillfactor=90,\n\t\tbuffering=AUTO\n\t);\n',
	);
	expect(
		createIndex({
			index_method: 'gin',
			index_storage_parameter: { fastupdate: true, gin_pending_list_limit: 4096 },
		}),
	).toBe(
		'CREATE INDEX ix\n\tON s.t USING GIN (\n\t\ta\n\t)\n\tWITH (\n\t\tfastupdate=ON,\n\t\tgin_pending_list_limit=4096\n\t);\n',
	);
	expect(
		createIndex({ index_method: 'brin', index_storage_parameter: { pages_per_range: 64, autosummarize: true } }),
	).toBe(
		'CREATE INDEX ix\n\tON s.t USING BRIN (\n\t\ta\n\t)\n\tWITH (\n\t\tpages_per_range=64,\n\t\tautosummarize=ON\n\t);\n',
	);
});

it('writes ON ONLY', () => {
	expect(createIndex({ only: true })).toBe('CREATE INDEX ix\n\tON ONLY s.t USING BTREE (\n\t\ta\n\t);\n');
});

it('quotes names with special characters', () => {
	expect(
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
	).toBe('CREATE INDEX "Ix Mixed"\n\tON "Mixed Schema"."Mixed Table" USING BTREE (\n\t\t"user"\n\t);\n');
});

it('comments out a deactivated index', () => {
	expect(createIndex({ isActivated: false })).toBe('/*\nCREATE INDEX ix\n\tON s.t USING BTREE (\n\t\ta\n\t);\n */\n');
});

it('keeps an index with deactivated columns active when it has an expression', () => {
	const script = createIndex({
		columns: [{ name: 'a', isActivated: false }],
		indxExpression: [{ value: 'lower(email)' }],
	});

	expect(script).toMatch(/^CREATE INDEX ix/u);
	expect(script).toContain('lower(email)');
});

it('writes the columns before the expressions and wraps each expression', () => {
	expect(normalize(createIndex({ indxExpression: [{ value: 'a + b' }, { value: 'email::text' }] }))).toMatch(
		/USING BTREE \(a, \(a \+ b\), \(email::text\)\)/u,
	);
	expect(
		normalize(
			createIndex({
				unique: true,
				columns: [{ name: 'tenant_id', isActivated: true }],
				indxExpression: [{ value: 'lower(email)' }],
			}),
		),
	).toMatch(/USING BTREE \(tenant_id, lower\(email\)\)/u);
});

it('keeps the order of the expressions when there are no columns', () => {
	expect(
		normalize(createIndex({ columns: [], indxExpression: [{ value: 'id' }, { value: 'lower(email)' }] })),
	).toMatch(/USING BTREE \(id, lower\(email\)\)/u);
});

it('keeps an expression that is already a valid index element', () => {
	expect(
		normalize(
			createIndex({
				indxExpression: [
					{ value: 'lower(email)' },
					{ value: '(a + b) DESC NULLS LAST' },
					{ value: 'lower(name) text_pattern_ops' },
				],
			}),
		),
	).toMatch(/USING BTREE \(a, lower\(email\), \(a \+ b\) DESC NULLS LAST, lower\(name\) text_pattern_ops\)/u);
});

it('keeps a reverse-engineered key with a quoted collation and a schema-qualified operator class', () => {
	const key = 'lower(email) COLLATE pg_catalog."default" pg_catalog.text_ops ASC NULLS LAST';

	expect(normalize(createIndex({ columns: [], indxExpression: [{ value: key }] }))).toContain(`USING BTREE (${key})`);
});

it('reads parentheses inside strings and operator class parameters as part of the element', () => {
	const replaced = "replace(phone, '('::text, ''::text) pg_catalog.text_ops ASC NULLS LAST";

	expect(normalize(createIndex({ columns: [], indxExpression: [{ value: replaced }] }))).toContain(
		`USING BTREE (${replaced})`,
	);
	expect(
		normalize(
			createIndex({
				index_method: 'gist',
				columns: [],
				indxExpression: [{ value: 'name gist_trgm_ops(siglen=32)' }],
			}),
		),
	).toContain('USING GIST (name gist_trgm_ops(siglen=32))');
});

it('wraps boolean expressions that look like an index element', () => {
	expect(
		normalize(
			createIndex({
				columns: [],
				indxExpression: [{ value: 'NOT deleted' }, { value: 'NOT(deleted)' }, { value: 'deleted ISNULL' }],
			}),
		),
	).toContain('USING BTREE ((NOT deleted), (NOT(deleted)), (deleted ISNULL))');
});

it('applies the pgvector distance to expressions without an operator class', () => {
	expect(
		normalize(
			createIndex({
				index_method: 'hnsw',
				vectorDistance: 'bit_hamming_ops',
				columns: [],
				indxExpression: [
					{ value: '(binary_quantize(embedding)::bit(3))' },
					{ value: 'embedding vector_l2_ops' },
				],
			}),
		),
	).toContain('USING HNSW ((binary_quantize(embedding)::bit(3)) bit_hamming_ops, embedding vector_l2_ops)');
});

it('writes the operator class and options of a pgvector index', () => {
	const script = normalize(
		createIndex({
			index_method: 'hnsw',
			columns: [{ name: 'embedding', isActivated: true }],
			vectorDistance: 'vector_cosine_ops',
			vectorIndexOptions: { m: 16, ef_construction: 64 },
		}),
	);

	expect(script).toMatch(/\(embedding vector_cosine_ops\)/u);
	expect(script).toMatch(/WITH \( ?m ?= ?16, ef_construction ?= ?64\)/u);
	expect(
		normalize(
			createIndex({
				index_method: 'ivfflat',
				columns: [{ name: 'embedding', isActivated: true }],
				vectorDistance: 'vector_l2_ops',
				vectorIndexOptions: { lists: 100 },
			}),
		),
	).toMatch(/USING IVFFLAT \(embedding vector_l2_ops\) WITH \( ?lists=100\)/u);
});

it('writes INCLUDE before NULLS NOT DISTINCT', () => {
	expect(
		normalize(
			createIndex({
				unique: true,
				nullsDistinct: 'NULLS NOT DISTINCT',
				include: [{ name: 'b', isActivated: true }],
			}),
		),
	).toMatch(/\(a\) INCLUDE \(b\) NULLS NOT DISTINCT/u);
});

it('comments out deactivated keys and included columns on their own line', () => {
	expect(
		createIndex({
			columns: [
				{ name: 'a', isActivated: true },
				{ name: 'b', isActivated: false },
				{ name: 'c', isActivated: true },
				{ name: 'd', isActivated: false },
			],
			include: [
				{ name: 'e', isActivated: true },
				{ name: 'f', isActivated: false },
			],
		}),
	).toBe(
		'CREATE INDEX ix\n\tON s.t USING BTREE (\n\t\ta,\n\t\tc\n\t\t/* b, d */\n\t)\n\tINCLUDE (\n\t\te\n\t\t/* f */\n\t);\n',
	);
});
