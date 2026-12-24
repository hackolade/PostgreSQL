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
			'CONSTRAINT fk_child_parent FOREIGN KEY (parent_id) REFERENCES s.parent (id) MATCH SIMPLE ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED',
		isActivated: true,
	});
});

it('writes an inline foreign key without a name', () => {
	expect(ddlProvider.createForeignKeyConstraint(relationship({ name: '' }), dbData, schemaData)).toEqual({
		statement: 'FOREIGN KEY (parent_id) REFERENCES s.parent (id)',
		isActivated: true,
	});
});

it('marks a deactivated foreign key', () => {
	expect(
		ddlProvider.createForeignKeyConstraint(relationship({ isActivated: false }), dbData, schemaData).isActivated,
	).toBe(false);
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
