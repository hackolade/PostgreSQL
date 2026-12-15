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
			'ALTER TABLE IF EXISTS s.child ADD CONSTRAINT fk_child_parent FOREIGN KEY (parent_id) REFERENCES s.parent(id);',
		isActivated: true,
	});
});

it.fails('HCK-19176: writes a separate foreign key without a name', () => {
	expect(ddlProvider.createForeignKey(relationship({ name: '' }), dbData, schemaData).statement).toBe(
		'ALTER TABLE IF EXISTS s.child ADD FOREIGN KEY (parent_id) REFERENCES s.parent(id);',
	);
});
