const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
	getModifyUniqueKeyConstraintsScriptDtos,
} = require('../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/uniqueKeyHelper');
const {
	getModifyPkConstraintsScriptDtos,
} = require('../forward_engineering/alterScript/alterScriptHelpers/entityHelpers/primaryKeyHelper');

const properties = {
	a: { GUID: 'guid-a', isActivated: true },
	b: { GUID: 'guid-b', isActivated: true },
	c: { GUID: 'guid-c', isActivated: true },
	d: { GUID: 'guid-d', isActivated: true },
};

const keysInReverseTableOrder = [{ keyId: 'guid-c' }, { keyId: 'guid-a' }];
const includeInReverseTableOrder = [{ keyId: 'guid-d' }, { keyId: 'guid-b' }];

const getCollection = keyCompMod => ({
	compMod: { keyspaceName: 'public', isActivated: { new: true }, bucketProperties: { isActivated: true } },
	role: {
		code: 't',
		isActivated: true,
		properties,
		compMod: keyCompMod,
	},
});

const getScripts = dtos => dtos.map(({ script }) => script).join('\n');

describe('Composite keys in ALTER scripts', () => {
	it('lists unique key and INCLUDE columns in key order, not table order', () => {
		const collection = getCollection({
			uniqueKey: {
				old: [],
				new: [
					{
						constraintName: 'uk_t',
						compositeUniqueKey: keysInReverseTableOrder,
						indexInclude: includeInReverseTableOrder,
					},
				],
			},
		});

		const script = getScripts(getModifyUniqueKeyConstraintsScriptDtos({ collection, dbVersion: 'v15.x' }));

		assert.match(script, /UNIQUE \(c, a\)/);
		assert.match(script, /INCLUDE \(d, b\)/);
	});

	it('lists primary key and INCLUDE columns in key order, not table order', () => {
		const collection = getCollection({
			primaryKey: {
				old: [],
				new: [
					{
						constraintName: 'pk_t',
						compositePrimaryKey: keysInReverseTableOrder,
						indexInclude: includeInReverseTableOrder,
					},
				],
			},
		});

		const script = getScripts(getModifyPkConstraintsScriptDtos(collection));

		assert.match(script, /PRIMARY KEY \(c, a\)/);
		assert.match(script, /INCLUDE \(d, b\)/);
	});

	it('lists the INCLUDE columns of a single-column unique key in key order', () => {
		const collection = getCollection({});
		collection.properties = {
			a: {
				...properties.a,
				unique: true,
				compMod: { oldField: { name: 'a', unique: false } },
				uniqueKeyOptions: [{ constraintName: 'uk_a', indexInclude: includeInReverseTableOrder }],
			},
		};

		const script = getScripts(getModifyUniqueKeyConstraintsScriptDtos({ collection, dbVersion: 'v15.x' }));

		assert.match(script, /UNIQUE \(a\)/);
		assert.match(script, /INCLUDE \(d, b\)/);
	});

	it('lists the INCLUDE columns of a single-column primary key in key order', () => {
		const collection = getCollection({});
		collection.properties = {
			a: {
				...properties.a,
				primaryKey: true,
				compMod: { oldField: { name: 'a', primaryKey: false } },
				primaryKeyOptions: [{ constraintName: 'pk_a', indexInclude: includeInReverseTableOrder }],
			},
		};

		const script = getScripts(getModifyPkConstraintsScriptDtos(collection));

		assert.match(script, /PRIMARY KEY \(a\)/);
		assert.match(script, /INCLUDE \(d, b\)/);
	});
});
