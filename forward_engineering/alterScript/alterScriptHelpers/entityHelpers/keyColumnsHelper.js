const _ = require('lodash');
const keyHelper = require('../../../ddlProvider/ddlHelpers/keyHelper');

/**
 * @typedef {import('../../types/AlterCollectionDto').AlterCollectionDto} AlterCollectionDto
 */

/**
 * @param {Array<{ id: string, name: string, isActivated: boolean }>} properties
 * @return {Object}
 * */
const getColumnsByName = properties => {
	return Object.fromEntries(properties.map(({ id, name, isActivated }) => [name, { GUID: id, isActivated }]));
};

/**
 * Studio puts the columns of one model in the role and the columns of the other one in newProperties or oldProperties.
 *
 * @param {AlterCollectionDto} collection
 * @return {{ oldColumns: Object, newColumns: Object }}
 * */
const getComparedColumns = collection => {
	const { properties = {}, compMod } = collection.role || {};

	return {
		oldColumns: compMod?.oldProperties ? getColumnsByName(compMod.oldProperties) : properties,
		newColumns: compMod?.newProperties ? getColumnsByName(compMod.newProperties) : properties,
	};
};

/**
 * @param {AlterCollectionDto} collection
 * @return {Map<string, string>}
 * */
const getNewIdsByOldIds = collection => {
	const { oldColumns, newColumns } = getComparedColumns(collection);
	const newNamesByOldNames = Object.fromEntries(
		_.map(collection.properties, ({ compMod }) => [compMod?.oldField?.name, compMod?.newField?.name]),
	);

	return new Map(
		Object.entries(oldColumns).map(([oldName, { GUID }]) => {
			const newName = newNamesByOldNames[oldName] || oldName;

			return [GUID, newColumns[newName]?.GUID || GUID];
		}),
	);
};

/**
 * The two compared models can have different ids for the same column. The returned collection only has the new ones.
 *
 * @param {AlterCollectionDto} collection
 * @return {AlterCollectionDto}
 * */
const alignColumnIds = collection => {
	const newIdsByOldIds = getNewIdsByOldIds(collection);
	const align = value => _.cloneDeepWith(value, item => newIdsByOldIds.get(item));
	const { role } = collection;

	return {
		...collection,
		role: {
			...role,
			properties: align(role?.properties),
			compMod: {
				...role?.compMod,
				primaryKey: align(role?.compMod?.primaryKey),
				uniqueKey: align(role?.compMod?.uniqueKey),
			},
		},
	};
};

/**
 * @param {{ keys: Array<{ keyId: string }>, collection: AlterCollectionDto }} params
 * @return {Array<{ name: string, isActivated: boolean }>}
 * */
const getKeyColumns = ({ keys, collection }) => {
	return keyHelper.getExistingKeys(keys, { properties: getComparedColumns(collection).newColumns });
};

module.exports = {
	alignColumnIds,
	getKeyColumns,
};
