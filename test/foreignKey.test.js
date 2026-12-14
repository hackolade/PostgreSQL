const assert = require('node:assert/strict');
const { test } = require('node:test');
const createDdlProvider = require('../forward_engineering/ddlProvider/ddlProvider');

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

void test('writes an inline foreign key with all its options', () => {
	assert.deepEqual(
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
		{
			statement:
				'CONSTRAINT fk_child_parent FOREIGN KEY (parent_id) REFERENCES s.parent (id) MATCH SIMPLE ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED',
			isActivated: true,
		},
	);
});

void test('writes an inline foreign key without a name', () => {
	assert.deepEqual(ddlProvider.createForeignKeyConstraint(relationship({ name: '' }), dbData, schemaData), {
		statement: 'FOREIGN KEY (parent_id) REFERENCES s.parent (id)',
		isActivated: true,
	});
});

void test('marks a deactivated foreign key', () => {
	assert.equal(
		ddlProvider.createForeignKeyConstraint(relationship({ isActivated: false }), dbData, schemaData).isActivated,
		false,
	);
});

void test('writes a separate foreign key', () => {
	assert.deepEqual(ddlProvider.createForeignKey(relationship(), dbData, schemaData), {
		statement:
			'ALTER TABLE IF EXISTS s.child ADD CONSTRAINT fk_child_parent FOREIGN KEY (parent_id) REFERENCES s.parent(id);',
		isActivated: true,
	});
});

void test('HCK-19176: writes a separate foreign key without a name', { todo: 'HCK-19176' }, () => {
	assert.equal(
		ddlProvider.createForeignKey(relationship({ name: '' }), dbData, schemaData).statement,
		'ALTER TABLE IF EXISTS s.child ADD FOREIGN KEY (parent_id) REFERENCES s.parent(id);',
	);
});
