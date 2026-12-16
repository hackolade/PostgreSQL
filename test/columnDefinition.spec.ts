import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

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

it('writes the length of character types', () => {
	expect(convert({ name: 'code', type: 'varchar', length: 50 })).toBe('code varchar(50)');
	expect(convert({ name: 'zip', type: 'char', length: 5 })).toBe('zip char(5)');
	expect(convert({ name: 'flags', type: 'varbit', length: 16 })).toBe('flags varbit(16)');
});

it('writes the precision and scale of numeric', () => {
	expect(convert({ name: 'price', type: 'numeric', precision: 10, scale: 2 })).toBe('price numeric(10,2)');
	expect(convert({ name: 'qty', type: 'numeric', precision: 8 })).toBe('qty numeric(8)');
});

it('writes the precision and time zone of time types', () => {
	expect(convert({ name: 'at', type: 'time', timePrecision: 3, timezone: 'WITH TIME ZONE' })).toBe(
		'at time(3) WITH TIME ZONE',
	);
	expect(convert({ name: 'at', type: 'timestamp', timePrecision: 6, timezone: 'WITHOUT TIME ZONE' })).toBe(
		'at timestamp(6) WITHOUT TIME ZONE',
	);
});

it('writes array dimensions with and without a size', () => {
	expect(convert({ name: 'tags', array_type: [{ array_size_limit: 3 }] })).toBe('tags text[3]');
	expect(
		convert({ name: 'matrix', type: 'integer', array_type: [{ array_size_limit: '' }, { array_size_limit: '' }] }),
	).toBe('matrix integer[][]');
});

it('quotes the collation', () => {
	expect(convert({ name: 'label', collationRule: 'C' })).toBe('label text COLLATE "C"');
});

it('writes NOT NULL after the default', () => {
	expect(convert({ name: 'qty', type: 'integer', nullable: false, default: 0 })).toBe(
		'qty integer DEFAULT 0 NOT NULL',
	);
});

it('quotes a string default', () => {
	expect(convert({ name: 'status', type: 'varchar', length: 10, default: 'new' })).toBe(
		"status varchar(10) DEFAULT 'new'",
	);
});

it('keeps a string default that is already quoted', () => {
	expect(convert({ default: "'quoted'" })).toBe("col text DEFAULT 'quoted'");
	expect(convert({ default: "'it''s'::text" })).toBe("col text DEFAULT 'it''s'::text");
});

it('writes a numeric or boolean default as is', () => {
	expect(convert({ type: 'integer', default: -1 })).toBe('col integer DEFAULT -1');
	expect(convert({ type: 'numeric', precision: 10, scale: 2, default: 9.99 })).toBe('col numeric(10,2) DEFAULT 9.99');
	expect(convert({ type: 'boolean', default: true })).toBe('col boolean DEFAULT true');
});

it('writes a function or SQL keyword default as is', () => {
	expect(convert({ type: 'uuid', default: 'gen_random_uuid()' })).toBe('col uuid DEFAULT gen_random_uuid()');
	expect(convert({ type: 'date', default: 'CURRENT_DATE' })).toBe('col date DEFAULT CURRENT_DATE');
	expect(convert({ type: 'timestamp', timezone: 'WITH TIME ZONE', default: 'CURRENT_TIMESTAMP' })).toBe(
		'col timestamp WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP',
	);
});

it('writes a generated column', () => {
	expect(
		convert({
			type: 'numeric',
			precision: 12,
			scale: 2,
			generatedColumn: true,
			columnGenerationExpression: 'price * 2',
		}),
	).toBe('col numeric(12,2) GENERATED ALWAYS AS (price * 2) STORED');
});

it('writes the first column check with its name and NO INHERIT', () => {
	expect(
		convert({
			type: 'integer',
			checkConstraint: [
				{ expression: 'col > 0', name: 'col_positive', noInherit: true },
				{ expression: 'col < 1000', name: '' },
			],
		}),
	).toBe('col integer CONSTRAINT col_positive CHECK (col > 0) NO INHERIT');
});

it('writes an inline primary key and unique key', () => {
	expect(convert({ name: 'id', type: 'integer', primaryKey: true })).toBe('id integer PRIMARY KEY');
	expect(convert({ name: 'sku', type: 'varchar', length: 40, unique: true, nullable: false })).toBe(
		'sku varchar(40) UNIQUE NOT NULL',
	);
});

it('quotes a reserved word used as a name', () => {
	expect(convert({ name: 'Order', type: 'varchar', length: 10 })).toBe('"Order" varchar(10)');
});

it('comments out a deactivated column', () => {
	expect(convert({ name: 'legacy', type: 'boolean', isActivated: false })).toBe('-- legacy boolean');
});

it('keeps a reverse-engineered default with a cast', () => {
	expect(convert({ type: 'varchar', length: 10, default: "'active'::character varying" })).toBe(
		"col varchar(10) DEFAULT 'active'::character varying",
	);
	expect(convert({ type: 'date', default: "'2020-01-01'::date" })).toBe("col date DEFAULT '2020-01-01'::date");
});

it.fails('HCK-19184: keeps a bit string literal default', () => {
	expect(convert({ type: 'bit', length: 8, default: "B'10101010'" })).toBe("col bit(8) DEFAULT B'10101010'");
});

it.fails('HCK-19185: quotes the default of an enum, range, xml or array column', () => {
	expect(convert({ type: 'status_kind', default: 'draft' })).toBe("col status_kind DEFAULT 'draft'");
	expect(convert({ type: 'int4range', default: '[1,5)' })).toBe("col int4range DEFAULT '[1,5)'");
	expect(convert({ type: 'xml', default: '<a/>' })).toBe("col xml DEFAULT '<a/>'");
	expect(convert({ array_type: [{ array_size_limit: '' }], default: '{a,b}' })).toBe("col text[] DEFAULT '{a,b}'");
});

it.fails('HCK-19186: writes no DEFAULT for an empty default', () => {
	expect(convert({ type: 'integer', default: '' })).toBe('col integer');
});

it('HCK-19198: writes the fields and precision of an interval', () => {
	expect(convert({ type: 'interval', timePrecision: 3 })).toBe('col interval(3)');
	expect(convert({ type: 'interval', intervalOptions: 'SECOND', timePrecision: 3 })).toBe('col interval SECOND(3)');
	expect(convert({ type: 'interval', intervalOptions: 'HOUR TO SECOND', timePrecision: 3 })).toBe(
		'col interval HOUR TO SECOND(3)',
	);
	expect(convert({ type: 'interval', intervalOptions: 'DAY TO SECOND', timePrecision: 3 })).toBe(
		'col interval DAY TO SECOND(3)',
	);
	expect(convert({ type: 'interval', intervalOptions: 'DAY TO HOUR' })).toBe('col interval DAY TO HOUR');
	expect(convert({ type: 'interval', timePrecision: 0 })).toBe('col interval(0)');
	expect(convert({ type: 'interval' })).toBe('col interval');
});

it('HCK-19198: leaves out the precision of an interval whose last field is not SECOND', () => {
	expect(convert({ type: 'interval', intervalOptions: 'DAY TO HOUR', timePrecision: 3 })).toBe(
		'col interval DAY TO HOUR',
	);
	expect(convert({ type: 'interval', intervalOptions: 'YEAR', timePrecision: 3 })).toBe('col interval YEAR');
});

it('HCK-19198: passes the precision of an interval from the model to the column', () => {
	const hydrated = ddlProvider.hydrateColumn({
		columnDefinition: { name: 'col', type: 'interval', nullable: true, isActivated: true },
		jsonSchema: { mode: 'interval', intervalOptions: 'HOUR TO SECOND', timePrecision: 3 },
		schemaData: { dbVersion: 'v17.x' },
	});

	expect(ddlProvider.convertColumnDefinition(hydrated)).toBe('col interval HOUR TO SECOND(3)');
});

it.fails('HCK-19203: keeps the SRID of a PostGIS column without type modifier', () => {
	expect(convert({ type: 'geometry', srid: 4326 })).toBe('col geometry(Geometry, 4326)');
});

it.fails('HCK-19213: quotes names that start with a digit or contain a double quote', () => {
	expect(convert({ name: '1st_place' })).toBe('"1st_place" text');
	expect(convert({ name: 'say "hi"' })).toBe('"say ""hi""" text');
	expect(convert({ name: 'fetch' })).toBe('"fetch" text');
});

it.fails('HCK-19214: leaves out the default of a generated column', () => {
	expect(convert({ type: 'integer', default: 0, generatedColumn: true, columnGenerationExpression: 'a * 2' })).toBe(
		'col integer GENERATED ALWAYS AS (a * 2) STORED',
	);
});

it.fails('HCK-19218: writes no INCLUDE in an inline primary key', () => {
	const columnDefinition = convert({
		name: 'id',
		type: 'integer',
		primaryKey: true,
		primaryKeyOptions: { keyType: 'PRIMARY KEY', include: [{ name: 'label' }] },
	});

	expect(columnDefinition).not.toMatch(/INCLUDE/u);
});
