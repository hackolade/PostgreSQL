const _ = require('lodash');
const { KeyScriptModificationDto } = require('../../types/AlterKeyDto');
const {
	getFullCollectionName,
	getSchemaOfAlterCollection,
	checkAllKeysDeactivated,
	isParentContainerActivated,
	isObjectInDeltaModelActivated,
} = require('../../../utils/general');
const { getCommentOnConstraintStatement } = require('../../../ddlProvider/ddlHelpers/constraintsHelper');
const { getComparableOptions } = require('./areConstraintOptionsEqual');
const { getKeyColumns } = require('./keyColumnsHelper');

/**
 * @typedef {import('../../types/AlterCollectionDto').AlterCollectionDto} AlterCollectionDto
 * @typedef {{ flag: string, options: string, entityKeys: string, compositeKey: string }} KeyKeywords
 * @typedef {{ name: string, comment: string, isActivated: boolean }} KeyComment
 */

const ignoredProperties = ['GUID', 'id', 'indexComment', 'alternateKey'];

/**
 * @param {Object} key
 * @param {Object} otherKey
 * @return {boolean}
 * */
const areKeysEqualExceptComment = (key, otherKey) => {
	const [comparableKey, otherComparableKey] = [key, otherKey].map(item =>
		getComparableOptions(_.omit(item, ignoredProperties)),
	);

	return _.isEqual(comparableKey, otherComparableKey);
};

/**
 * @param {{ columnJsonSchema?: Object, keywords: KeyKeywords }} params
 * @return {KeyComment[]}
 * */
const getColumnKeyComments = ({ columnJsonSchema, keywords }) => {
	if (!columnJsonSchema?.[keywords.flag] || columnJsonSchema[keywords.compositeKey]) {
		return [];
	}

	return (columnJsonSchema[keywords.options] || []).map(({ constraintName, indexComment }) => ({
		name: constraintName,
		comment: indexComment || '',
		isActivated: columnJsonSchema.isActivated !== false,
	}));
};

/**
 * @param {{ keys?: Object[], collection: AlterCollectionDto, keywords: KeyKeywords }} params
 * @return {KeyComment[]}
 * */
const getEntityKeyComments = ({ keys, collection, keywords }) => {
	return (keys || []).map(key => ({
		name: key.constraintName,
		comment: key.indexComment || '',
		isActivated: !checkAllKeysDeactivated(getKeyColumns({ keys: key[keywords.compositeKey], collection })),
	}));
};

/**
 * Comments of the constraints that stay in place. A constraint that is added or recreated already has its comment.
 *
 * @param {{ collection: AlterCollectionDto, addedConstraintNames: string[], keywords: KeyKeywords }} params
 * @return {KeyScriptModificationDto[]}
 * */
const getModifyKeyCommentScriptDtos = ({ collection, addedConstraintNames, keywords }) => {
	const columns = Object.values(collection.properties || {});
	const entityKeys = collection.role?.compMod?.[keywords.entityKeys];

	const newKeyComments = [
		...columns.flatMap(columnJsonSchema => getColumnKeyComments({ columnJsonSchema, keywords })),
		...getEntityKeyComments({ keys: entityKeys?.new, collection, keywords }),
	];
	const oldKeyComments = [
		...columns.flatMap(({ compMod }) =>
			getColumnKeyComments({
				columnJsonSchema: collection.role?.properties?.[compMod?.oldField?.name],
				keywords,
			}),
		),
		...getEntityKeyComments({ keys: entityKeys?.old, collection, keywords }),
	];

	const tableName = getFullCollectionName(getSchemaOfAlterCollection(collection));
	const isCollectionActivated = isParentContainerActivated(collection) && isObjectInDeltaModelActivated(collection);

	return newKeyComments
		.filter(({ name }) => name && !addedConstraintNames.includes(name))
		.map(({ name, comment, isActivated }) => {
			const oldKeyComment = oldKeyComments.find(oldKey => oldKey.name === name);

			if (!oldKeyComment || oldKeyComment.comment === comment) {
				return null;
			}

			const isRemoved = !comment;
			const script = getCommentOnConstraintStatement({ constraintName: name, tableName, comment, isRemoved });

			return new KeyScriptModificationDto(script, tableName, isRemoved, isCollectionActivated && isActivated);
		})
		.filter(Boolean);
};

module.exports = {
	areKeysEqualExceptComment,
	getModifyKeyCommentScriptDtos,
};
