import { expect, it } from 'vitest';

import createDdlProvider from '../forward_engineering/ddlProvider/ddlProvider.js';

const ddlProvider = createDdlProvider(null, null, null);

const relationship = properties => ({
	name: 'fk_child_parent',
	isActivated: true,
	foreignTable: 'child',
	foreignSchemaName: 's',
	foreignTableActivated: true,
	foreignKey: [{ name: 'parent_id', isActivated: true }],
	primaryTable: 'parent',
	primarySchemaName: 's',
	primaryTableActivated: true,
	primaryKey: [{ name: 'id', isActivated: true }],
	customProperties: {},
	...properties,
});

const dbData = { dbVersion: 'v17.x' };
const schemaData = { schemaName: 's' };

it('writes an inline foreign key with all its options', () => {
	expect(
		ddlProvider.createForeignKeyConstraint(
			relationship({
				customProperties: {
					relationshipOnDelete: 'CASCADE',
					relationshipOnUpdate: 'NO ACTION',
					relationshipMatch: 'SIMPLE',
					deferrable: 'DEFERRABLE',
					deferrableConstraintCheckTime: 'INITIALLY DEFERRED',
				},
			}),
			dbData,
			schemaData,
		),
	).toEqual({
		statement:
			'CONSTRAINT fk_child_parent FOREIGN KEY (parent_id)\n\t\tREFERENCES s.parent (id)\n\t\tMATCH SIMPLE\n\t\tON DELETE CASCADE\n\t\tON UPDATE NO ACTION\n\t\tDEFERRABLE INITIALLY DEFERRED',
		isActivated: true,
	});
});

it('writes an inline foreign key without a name', () => {
	expect(ddlProvider.createForeignKeyConstraint(relationship({ name: '' }), dbData, schemaData)).toEqual({
		statement: 'FOREIGN KEY (parent_id)\n\t\tREFERENCES s.parent (id)',
		isActivated: true,
	});
});

it('marks a deactivated foreign key', () => {
	expect(
		ddlProvider.createForeignKeyConstraint(relationship({ isActivated: false }), dbData, schemaData).isActivated,
	).toBe(false);
});

it('keeps the columns of an inline composite foreign key on one line', () => {
	const keys = [
		{ name: 'a', isActivated: true },
		{ name: 'order', isActivated: true },
	];

	expect(
		ddlProvider.createForeignKeyConstraint(relationship({ foreignKey: keys, primaryKey: keys }), dbData, schemaData)
			.statement,
	).toBe('CONSTRAINT fk_child_parent FOREIGN KEY (a, "order")\n\t\tREFERENCES s.parent (a, "order")');
});

it('writes a separate foreign key', () => {
	expect(ddlProvider.createForeignKey(relationship(), dbData, schemaData)).toEqual({
		statement:
			'ALTER TABLE IF EXISTS s.child\n\tADD CONSTRAINT fk_child_parent\n\tFOREIGN KEY (\n\t\tparent_id\n\t)\n\tREFERENCES s.parent (\n\t\tid\n\t);',
		isActivated: true,
	});
});

it.fails('HCK-19176: writes a separate foreign key without a name', () => {
	expect(ddlProvider.createForeignKey(relationship({ name: '' }), dbData, schemaData).statement).toBe(
		'ALTER TABLE IF EXISTS s.child\n\tADD FOREIGN KEY (\n\t\tparent_id\n\t)\n\tREFERENCES s.parent (\n\t\tid\n\t);',
	);
});

it('writes each clause of a separate composite foreign key on its own line', () => {
	const keys = [
		{ name: 'a', isActivated: true },
		{ name: 'order', isActivated: true },
		{ name: 'c', isActivated: false },
	];

	expect(
		ddlProvider.createForeignKey(
			relationship({
				foreignKey: keys,
				primaryKey: keys,
				customProperties: {
					relationshipOnDelete: 'CASCADE',
					relationshipOnUpdate: 'NO ACTION',
					relationshipMatch: 'FULL',
					deferrable: 'DEFERRABLE',
					deferrableConstraintCheckTime: 'INITIALLY DEFERRED',
				},
			}),
			dbData,
			schemaData,
		),
	).toEqual({
		statement: [
			'ALTER TABLE IF EXISTS s.child',
			'\tADD CONSTRAINT fk_child_parent',
			'\tFOREIGN KEY (',
			'\t\ta,',
			'\t\t"order"',
			'\t\t/* c */',
			'\t)',
			'\tREFERENCES s.parent (',
			'\t\ta,',
			'\t\t"order"',
			'\t\t/* c */',
			'\t)',
			'\tMATCH FULL',
			'\tON DELETE CASCADE',
			'\tON UPDATE NO ACTION',
			'\tDEFERRABLE INITIALLY DEFERRED;',
		].join('\n'),
		isActivated: true,
	});
});

it('comments out only a deactivated separate foreign key', () => {
	const active = ddlProvider.createForeignKey(relationship(), dbData, schemaData);
	const deactivated = ddlProvider.createForeignKey(relationship({ isActivated: false }), dbData, schemaData);

	expect(ddlProvider.commentIfDeactivated(active.statement, active)).toBe(active.statement);
	expect(ddlProvider.commentIfDeactivated(deactivated.statement, deactivated)).toBe(
		`/*\n${deactivated.statement} */\n`,
	);
});

it('does not comment out a deactivated table a second time', () => {
	const table = '/*\nCREATE TABLE s.t (\n\tid integer\n);\n */\n';

	expect(ddlProvider.commentIfDeactivated(table, { isActivated: false })).toBe(table);
});

it('comments out all the lines of a deactivated inline foreign key', () => {
	const customProperties = { relationshipOnDelete: 'CASCADE' };
	const foreignKeyConstraints = [
		relationship({ name: 'fk_active', customProperties }),
		relationship({ name: 'fk_deactivated', customProperties, isActivated: false }),
	].map(foreignKey => ddlProvider.createForeignKeyConstraint(foreignKey, dbData, schemaData));

	expect(
		ddlProvider.createTable(
			{
				name: 'child',
				columns: ['parent_id integer'],
				columnDefinitions: [{ name: 'parent_id', type: 'integer', isActivated: true }],
				checkConstraints: [],
				foreignKeyConstraints,
				keyConstraints: [],
				schemaData,
				dbData,
				partitioning: { compositePartitionKey: [] },
				storage_parameter: { autovacuum: {}, toast: {} },
			},
			true,
		),
	).toBe(
		[
			'CREATE TABLE s.child (',
			'\tparent_id integer,',
			'\tCONSTRAINT fk_active FOREIGN KEY (parent_id)',
			'\t\tREFERENCES s.parent (id)',
			'\t\tON DELETE CASCADE',
			'\t/* CONSTRAINT fk_deactivated FOREIGN KEY (parent_id)',
			'\t\tREFERENCES s.parent (id)',
			'\t\tON DELETE CASCADE */',
			');\n',
		].join('\n'),
	);
});
