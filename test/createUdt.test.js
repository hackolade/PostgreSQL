const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

const ddlProvider = createDdlProvider(null, null, null);

const createUdt = properties =>
	ddlProvider.createUdt({ isActivated: true, schemaName: 's', dbVersion: 17, ...properties });

const attribute = properties => ({
	name: 'a',
	type: 'text',
	isActivated: true,
	nullable: true,
	primaryKey: false,
	unique: false,
	dbVersion: 17,
	...properties,
});

void test('creates an enum type with its comment', () => {
	assert.equal(
		createUdt({ name: 'kind', type: 'enum', enum: ['draft', 'active'], comment: 'Kind' }),
		"CREATE TYPE s.kind AS ENUM ('draft', 'active');\n\nCOMMENT ON TYPE s.kind IS 'Kind';\n",
	);
});

void test('creates a composite type', () => {
	assert.equal(
		createUdt({
			name: 'address',
			type: 'composite',
			properties: [
				attribute({ name: 'street', type: 'varchar', length: 100 }),
				attribute({ name: 'city', collationRule: 'C' }),
			],
		}),
		'CREATE TYPE s.address AS (\n\tstreet varchar(100),\n\tcity text COLLATE "C"\n);\n\n',
	);
});

void test('creates a range type', () => {
	assert.equal(
		createUdt({
			name: 'band',
			type: 'range_udt',
			rangeSubtype: 'numeric',
			operatorClass: 'numeric_ops',
			multiRangeType: 'band_multi',
		}),
		'CREATE TYPE s.band AS RANGE (\n\tSUBTYPE=numeric,\n\tSUBTYPE_OPCLASS=numeric_ops,\n\tMULTIRANGE_TYPE_NAME=band_multi\n);\n\n',
	);
});

void test('creates a domain with NOT NULL, default and named check', () => {
	assert.equal(
		createUdt({
			name: 'amount',
			type: 'domain',
			underlyingType: 'numeric(12,2)',
			nullable: false,
			default: '0',
			checkConstraints: [{ expression: 'VALUE >= 0', name: 'amount_check' }],
		}),
		'CREATE DOMAIN s.amount AS numeric(12,2) NOT NULL\n\tDEFAULT 0\n\tCONSTRAINT amount_check CHECK (VALUE >= 0);\n\n',
	);
});

void test('comments out a deactivated type', () => {
	assert.equal(
		createUdt({ name: 'kind', type: 'enum', enum: ['a'], isActivated: false }),
		"/*\nCREATE TYPE s.kind AS ENUM ('a');\n\n */\n",
	);
});

void test('HCK-19169: writes no comma before a deactivated last attribute', { todo: 'HCK-19169' }, () => {
	assert.equal(
		createUdt({
			name: 'address',
			type: 'composite',
			properties: [attribute({ name: 'street' }), attribute({ name: 'geo', type: 'point', isActivated: false })],
		}),
		'CREATE TYPE s.address AS (\n\tstreet text\n\t-- geo point\n);\n\n',
	);
});

void test('HCK-19215: escapes single quotes in enum values', { todo: 'HCK-19215' }, () => {
	assert.match(createUdt({ name: 'answer', type: 'enum', enum: ['yes', "don't know"] }), /\('yes', 'don''t know'\)/u);
});

void test('HCK-19220: writes only name, type and collation for composite attributes', { todo: 'HCK-19220' }, () => {
	assert.equal(
		createUdt({ name: 'address', type: 'composite', properties: [attribute({ name: 'street', nullable: false })] }),
		'CREATE TYPE s.address AS (\n\tstreet text\n);\n\n',
	);
});

void test('HCK-19221: quotes a string domain default', { todo: 'HCK-19221' }, () => {
	assert.match(createUdt({ name: 'code', type: 'domain', underlyingType: 'text', default: 'abc' }), /DEFAULT 'abc'/u);
});

void test('HCK-19221: keeps a false domain default', { todo: 'HCK-19221' }, () => {
	assert.match(
		createUdt({ name: 'flag', type: 'domain', underlyingType: 'boolean', default: false }),
		/DEFAULT false/u,
	);
});

void test('HCK-19221: quotes the domain constraint name', { todo: 'HCK-19221' }, () => {
	assert.match(
		createUdt({
			name: 'code',
			type: 'domain',
			underlyingType: 'text',
			checkConstraints: [{ expression: 'length(VALUE) < 5', name: 'code length' }],
		}),
		/CONSTRAINT "code length" CHECK/u,
	);
});

void test('HCK-19342: quotes the collation of a range type and a domain', { todo: 'HCK-19342' }, () => {
	assert.match(
		createUdt({ name: 'labels', type: 'range_udt', rangeSubtype: 'text', collation: 'C' }),
		/COLLATION="C"/u,
	);
	assert.match(
		createUdt({ name: 'code', type: 'domain', underlyingType: 'varchar(10)', collation: 'C' }),
		/COLLATE "C"/u,
	);
});
