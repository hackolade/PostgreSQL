import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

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

it('creates an enum type with its comment', () => {
	expect(createUdt({ name: 'kind', type: 'enum', enum: ['draft', 'active'], comment: 'Kind' })).toBe(
		"CREATE TYPE s.kind AS ENUM ('draft', 'active');\n\nCOMMENT ON TYPE s.kind IS 'Kind';\n",
	);
});

it('creates a composite type', () => {
	expect(
		createUdt({
			name: 'address',
			type: 'composite',
			properties: [
				attribute({ name: 'street', type: 'varchar', length: 100 }),
				attribute({ name: 'city', collationRule: 'C' }),
			],
		}),
	).toBe('CREATE TYPE s.address AS (\n\tstreet varchar(100),\n\tcity text COLLATE "C"\n);\n\n');
});

it('creates a range type', () => {
	expect(
		createUdt({
			name: 'band',
			type: 'range_udt',
			rangeSubtype: 'numeric',
			operatorClass: 'numeric_ops',
			multiRangeType: 'band_multi',
		}),
	).toBe(
		'CREATE TYPE s.band AS RANGE (\n\tSUBTYPE=numeric,\n\tSUBTYPE_OPCLASS=numeric_ops,\n\tMULTIRANGE_TYPE_NAME=band_multi\n);\n\n',
	);
});

it('creates a domain with NOT NULL, default and named check', () => {
	expect(
		createUdt({
			name: 'amount',
			type: 'domain',
			underlyingType: 'numeric(12,2)',
			nullable: false,
			default: '0',
			checkConstraints: [{ expression: 'VALUE >= 0', name: 'amount_check' }],
		}),
	).toBe(
		'CREATE DOMAIN s.amount AS numeric(12,2) NOT NULL\n\tDEFAULT 0\n\tCONSTRAINT amount_check CHECK (VALUE >= 0);\n\n',
	);
});

it('comments out a deactivated type', () => {
	expect(createUdt({ name: 'kind', type: 'enum', enum: ['a'], isActivated: false })).toBe(
		"/*\nCREATE TYPE s.kind AS ENUM ('a');\n\n */\n",
	);
});

it.fails('HCK-19169: writes no comma before a deactivated last attribute', () => {
	expect(
		createUdt({
			name: 'address',
			type: 'composite',
			properties: [attribute({ name: 'street' }), attribute({ name: 'geo', type: 'point', isActivated: false })],
		}),
	).toBe('CREATE TYPE s.address AS (\n\tstreet text\n\t-- geo point\n);\n\n');
});

it.fails('HCK-19215: escapes single quotes in enum values', () => {
	expect(createUdt({ name: 'answer', type: 'enum', enum: ['yes', "don't know"] })).toMatch(
		/\('yes', 'don''t know'\)/u,
	);
});

it.fails('HCK-19220: writes only name, type and collation for composite attributes', () => {
	expect(
		createUdt({ name: 'address', type: 'composite', properties: [attribute({ name: 'street', nullable: false })] }),
	).toBe('CREATE TYPE s.address AS (\n\tstreet text\n);\n\n');
});

it.fails('HCK-19221: quotes a string domain default', () => {
	expect(createUdt({ name: 'code', type: 'domain', underlyingType: 'text', default: 'abc' })).toMatch(
		/DEFAULT 'abc'/u,
	);
});

it.fails('HCK-19221: keeps a false domain default', () => {
	expect(createUdt({ name: 'flag', type: 'domain', underlyingType: 'boolean', default: false })).toMatch(
		/DEFAULT false/u,
	);
});

it.fails('HCK-19221: quotes the domain constraint name', () => {
	expect(
		createUdt({
			name: 'code',
			type: 'domain',
			underlyingType: 'text',
			checkConstraints: [{ expression: 'length(VALUE) < 5', name: 'code length' }],
		}),
	).toMatch(/CONSTRAINT "code length" CHECK/u);
});

it.fails('HCK-19342: quotes the collation of a range type and a domain', () => {
	expect(createUdt({ name: 'labels', type: 'range_udt', rangeSubtype: 'text', collation: 'C' })).toMatch(
		/COLLATION="C"/u,
	);
	expect(createUdt({ name: 'code', type: 'domain', underlyingType: 'varchar(10)', collation: 'C' })).toMatch(
		/COLLATE "C"/u,
	);
});
