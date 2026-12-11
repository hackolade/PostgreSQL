const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

const ddlProvider = createDdlProvider(null, null, null);

const column = properties => ({
	name: 'col',
	type: 'text',
	primaryKey: false,
	primaryKeyOptions: { keyType: 'PRIMARY KEY', include: [] },
	unique: false,
	uniqueKeyOptions: { keyType: 'UNIQUE', include: [] },
	nullable: true,
	isActivated: true,
	dbVersion: 17,
	...properties,
});

const convert = properties => ddlProvider.convertColumnDefinition(column(properties));

void test('writes the length of character types', () => {
	assert.equal(convert({ name: 'code', type: 'varchar', length: 50 }), 'code varchar(50)');
	assert.equal(convert({ name: 'zip', type: 'char', length: 5 }), 'zip char(5)');
	assert.equal(convert({ name: 'flags', type: 'varbit', length: 16 }), 'flags varbit(16)');
});

void test('writes the precision and scale of numeric', () => {
	assert.equal(convert({ name: 'price', type: 'numeric', precision: 10, scale: 2 }), 'price numeric(10,2)');
	assert.equal(convert({ name: 'qty', type: 'numeric', precision: 8 }), 'qty numeric(8)');
});

void test('writes the precision and time zone of time types', () => {
	assert.equal(
		convert({ name: 'at', type: 'time', timePrecision: 3, timezone: 'WITH TIME ZONE' }),
		'at time(3) WITH TIME ZONE',
	);
	assert.equal(
		convert({ name: 'at', type: 'timestamp', timePrecision: 6, timezone: 'WITHOUT TIME ZONE' }),
		'at timestamp(6) WITHOUT TIME ZONE',
	);
});

void test('writes array dimensions with and without a size', () => {
	assert.equal(convert({ name: 'tags', array_type: [{ array_size_limit: 3 }] }), 'tags text[3]');
	assert.equal(
		convert({ name: 'matrix', type: 'integer', array_type: [{ array_size_limit: '' }, { array_size_limit: '' }] }),
		'matrix integer[][]',
	);
});

void test('quotes the collation', () => {
	assert.equal(convert({ name: 'label', collationRule: 'C' }), 'label text COLLATE "C"');
});

void test('writes NOT NULL after the default', () => {
	assert.equal(
		convert({ name: 'qty', type: 'integer', nullable: false, default: 0 }),
		'qty integer DEFAULT 0 NOT NULL',
	);
});

void test('quotes a string default', () => {
	assert.equal(
		convert({ name: 'status', type: 'varchar', length: 10, default: 'new' }),
		"status varchar(10) DEFAULT 'new'",
	);
});

void test('keeps a string default that is already quoted', () => {
	assert.equal(convert({ default: "'quoted'" }), "col text DEFAULT 'quoted'");
	assert.equal(convert({ default: "'it''s'::text" }), "col text DEFAULT 'it''s'::text");
});

void test('writes a numeric or boolean default as is', () => {
	assert.equal(convert({ type: 'integer', default: -1 }), 'col integer DEFAULT -1');
	assert.equal(
		convert({ type: 'numeric', precision: 10, scale: 2, default: 9.99 }),
		'col numeric(10,2) DEFAULT 9.99',
	);
	assert.equal(convert({ type: 'boolean', default: true }), 'col boolean DEFAULT true');
});

void test('writes a function or SQL keyword default as is', () => {
	assert.equal(convert({ type: 'uuid', default: 'gen_random_uuid()' }), 'col uuid DEFAULT gen_random_uuid()');
	assert.equal(convert({ type: 'date', default: 'CURRENT_DATE' }), 'col date DEFAULT CURRENT_DATE');
	assert.equal(
		convert({ type: 'timestamp', timezone: 'WITH TIME ZONE', default: 'CURRENT_TIMESTAMP' }),
		'col timestamp WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP',
	);
});

void test('writes a generated column', () => {
	assert.equal(
		convert({
			type: 'numeric',
			precision: 12,
			scale: 2,
			generatedColumn: true,
			columnGenerationExpression: 'price * 2',
		}),
		'col numeric(12,2) GENERATED ALWAYS AS (price * 2) STORED',
	);
});

void test('writes the first column check with its name and NO INHERIT', () => {
	assert.equal(
		convert({
			type: 'integer',
			checkConstraint: [
				{ expression: 'col > 0', name: 'col_positive', noInherit: true },
				{ expression: 'col < 1000', name: '' },
			],
		}),
		'col integer CONSTRAINT col_positive CHECK (col > 0) NO INHERIT',
	);
});

void test('writes an inline primary key and unique key', () => {
	assert.equal(convert({ name: 'id', type: 'integer', primaryKey: true }), 'id integer PRIMARY KEY');
	assert.equal(
		convert({ name: 'sku', type: 'varchar', length: 40, unique: true, nullable: false }),
		'sku varchar(40) UNIQUE NOT NULL',
	);
});

void test('quotes a reserved word used as a name', () => {
	assert.equal(convert({ name: 'Order', type: 'varchar', length: 10 }), '"Order" varchar(10)');
});

void test('comments out a deactivated column', () => {
	assert.equal(convert({ name: 'legacy', type: 'boolean', isActivated: false }), '-- legacy boolean');
});

void test('keeps a reverse-engineered default with a cast', () => {
	assert.equal(
		convert({ type: 'varchar', length: 10, default: "'active'::character varying" }),
		"col varchar(10) DEFAULT 'active'::character varying",
	);
	assert.equal(convert({ type: 'date', default: "'2020-01-01'::date" }), "col date DEFAULT '2020-01-01'::date");
});

void test('HCK-19184: keeps a bit string literal default', { todo: 'HCK-19184' }, () => {
	assert.equal(convert({ type: 'bit', length: 8, default: "B'10101010'" }), "col bit(8) DEFAULT B'10101010'");
});

void test('HCK-19185: quotes the default of an enum, range, xml or array column', { todo: 'HCK-19185' }, () => {
	assert.equal(convert({ type: 'status_kind', default: 'draft' }), "col status_kind DEFAULT 'draft'");
	assert.equal(convert({ type: 'int4range', default: '[1,5)' }), "col int4range DEFAULT '[1,5)'");
	assert.equal(convert({ type: 'xml', default: '<a/>' }), "col xml DEFAULT '<a/>'");
	assert.equal(convert({ array_type: [{ array_size_limit: '' }], default: '{a,b}' }), "col text[] DEFAULT '{a,b}'");
});

void test('HCK-19186: writes no DEFAULT for an empty default', { todo: 'HCK-19186' }, () => {
	assert.equal(convert({ type: 'integer', default: '' }), 'col integer');
});

void test('HCK-19198: writes the fields and precision of an interval', { todo: 'HCK-19198' }, () => {
	assert.equal(
		convert({ type: 'interval', intervalOptions: 'DAY TO SECOND', timePrecision: 3 }),
		'col interval DAY TO SECOND(3)',
	);
});

void test('HCK-19203: keeps the SRID of a PostGIS column without type modifier', { todo: 'HCK-19203' }, () => {
	assert.equal(convert({ type: 'geometry', srid: 4326 }), 'col geometry(Geometry, 4326)');
});

void test('HCK-19213: quotes names that start with a digit or contain a double quote', { todo: 'HCK-19213' }, () => {
	assert.equal(convert({ name: '1st_place' }), '"1st_place" text');
	assert.equal(convert({ name: 'say "hi"' }), '"say ""hi""" text');
	assert.equal(convert({ name: 'fetch' }), '"fetch" text');
});

void test('HCK-19214: leaves out the default of a generated column', { todo: 'HCK-19214' }, () => {
	assert.equal(
		convert({ type: 'integer', default: 0, generatedColumn: true, columnGenerationExpression: 'a * 2' }),
		'col integer GENERATED ALWAYS AS (a * 2) STORED',
	);
});

void test('HCK-19218: writes no INCLUDE in an inline primary key', { todo: 'HCK-19218' }, () => {
	const columnDefinition = convert({
		name: 'id',
		type: 'integer',
		primaryKey: true,
		primaryKeyOptions: { keyType: 'PRIMARY KEY', include: [{ name: 'label' }] },
	});

	assert.doesNotMatch(columnDefinition, /INCLUDE/u);
});
