const _ = require('lodash');
const { AlterScriptDto, SCRIPT_TYPE } = require('../../types/AlterScriptDto');
const {
	AlterCollectionDto,
	AlterCollectionColumnDto,
	AlterCollectionRoleCompModUniqueKeyDto,
	AlterCollectionColumnKeyOptionDto,
	AlterCollectionRoleCompModUniqueKey,
} = require('../../types/AlterCollectionDto');
const { KeyScriptModificationDto } = require('../../types/AlterKeyDto');
const { dropKeyConstraint, alterKeyConstraint } = require('../../../ddlProvider/ddlHelpers/constraintsHelper');
const keyHelper = require('../../../ddlProvider/ddlHelpers/keyHelper');
const {
	getFullCollectionName,
	getSchemaOfAlterCollection,
	getEntityName,
	getDbVersion,
	wrapInQuotes,
	isParentContainerActivated,
	isObjectInDeltaModelActivated,
	getId,
} = require('../../../utils/general');
const { areConstraintOptionsEqual } = require('./areConstraintOptionsEqual');
const { alignColumnIds, getKeyColumns } = require('./keyColumnsHelper');
const { areKeysEqualExceptComment, getModifyKeyCommentScriptDtos } = require('./keyCommentsHelper');

/**
 * @param {AlterCollectionColumnDto | undefined} column
 * @return {boolean}
 * */
const isRegularUniqueKey = column => Boolean(column?.unique && !column.compositeUniqueKey);

/**
 * @param {string} entityName
 * @return {string}
 * */
const getDefaultConstraintName = entityName => {
	return `${entityName}_ukey`;
};

/**
 * @param {AlterCollectionColumnKeyOptionDto} optionHolder
 * @return {Partial<AlterCollectionColumnKeyOptionDto>}
 * */
const extractOptionsForComparisonWithRegularUniqueKeyOptions = optionHolder => {
	return {
		constraintName: optionHolder.constraintName,
		indexStorageParameters: optionHolder.indexStorageParameters,
		indexTablespace: optionHolder.indexTablespace,
		indexInclude: optionHolder.indexInclude,
		nullsDistinct: optionHolder.nullsDistinct,
	};
};

/**
 * @param {AlterCollectionColumnDto} columnJsonSchema
 * @return {Array<Partial<AlterCollectionColumnKeyOptionDto>>}
 * */
const getCustomPropertiesOfRegularUniqueKeyForComparisonWithRegularUniqueKeyOptions = columnJsonSchema => {
	/**
	 * @type {Array<AlterCollectionColumnKeyOptionDto>}
	 * */
	const constraintOptions = columnJsonSchema.uniqueKeyOptions || [];
	return constraintOptions.map(option => extractOptionsForComparisonWithRegularUniqueKeyOptions(option));
};

/**
 * @param {AlterCollectionRoleCompModUniqueKeyDto} uniqueKey
 * @param {string} entityName
 * @return {string}
 * */
const getConstraintNameForCompositeUniqueKey = (uniqueKey, entityName) => {
	if (uniqueKey.constraintName) {
		return uniqueKey.constraintName;
	}
	return getDefaultConstraintName(entityName);
};

/**
 * @param {AlterCollectionRoleCompModUniqueKeyDto} uniqueKey
 * @param {string} entityName
 * @param {AlterCollectionDto} entity
 * @param {string} dbVersion
 * @return {{
 *   name: string,
 *   keyType: string,
 *   columns: Array<{
 *     isActivated: boolean,
 *     name: string,
 *   }>,
 *   include: Array<{
 *     isActivated: boolean,
 *     name: string,
 *   }>,
 *   storageParameters: string,
 *   tablespace: string,
 *   comment?: string,
 * }}
 * */
const getCreateCompositeUniqueKeyDDLProviderConfig = (uniqueKey, entityName, entity, dbVersion) => {
	const constraintName = getConstraintNameForCompositeUniqueKey(uniqueKey, entityName);
	const uniqueColumns = getKeyColumns({ keys: uniqueKey.compositeUniqueKey, collection: entity });

	let storageParameters = '';
	let indexTablespace = '';
	let includeColumns = [];
	let deferrable = uniqueKey.deferrable;
	let deferrableConstraintCheckTime = uniqueKey.deferrableConstraintCheckTime;

	if (uniqueKey.indexStorageParameters) {
		storageParameters = uniqueKey.indexStorageParameters;
	}
	if (uniqueKey.indexTablespace) {
		indexTablespace = uniqueKey.indexTablespace;
	}
	if (uniqueKey.indexInclude) {
		includeColumns = getKeyColumns({ keys: uniqueKey.indexInclude, collection: entity });
	}

	const keyType = keyHelper.getUniqueKeyType(uniqueKey, getDbVersion(dbVersion));

	return {
		name: constraintName,
		keyType,
		columns: uniqueColumns,
		include: includeColumns,
		storageParameters,
		tablespace: indexTablespace,
		comment: uniqueKey.constraintName && uniqueKey.indexComment,
		deferrable,
		deferrableConstraintCheckTime,
	};
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<KeyScriptModificationDto>}
 * */
const getAddCompositeUniqueKeyScriptDtos = (collection, dbVersion) => {
	/**
	 * @type {AlterCollectionRoleCompModUniqueKey}
	 * */
	const uniqueDto = collection?.role?.compMod?.uniqueKey || {};
	const newUniqueKeys = uniqueDto.new || [];
	const oldUniqueKeys = uniqueDto.old || [];
	const addedUniqueKeys = _.differenceWith(newUniqueKeys, oldUniqueKeys, areKeysEqualExceptComment);

	const collectionSchema = getSchemaOfAlterCollection(collection);
	const fullTableName = getFullCollectionName(collectionSchema);
	const entityName = getEntityName(collectionSchema);

	const isContainerActivated = isParentContainerActivated(collection);
	const isCollectionActivated = isContainerActivated && isObjectInDeltaModelActivated(collection);

	return addedUniqueKeys
		.map(newUniqueKey => {
			const ddlConfig = getCreateCompositeUniqueKeyDDLProviderConfig(
				newUniqueKey,
				entityName,
				collection,
				dbVersion,
			);
			if (_.isEmpty(ddlConfig.columns)) {
				return null;
			}
			const statementDto = alterKeyConstraint(fullTableName, isCollectionActivated, ddlConfig);
			return new KeyScriptModificationDto(
				statementDto.statement,
				fullTableName,
				false,
				statementDto.isActivated,
				ddlConfig.name,
			);
		})
		.filter(scriptDto => Boolean(scriptDto?.script));
};

/**
 * @param {AlterCollectionDto} collection
 * @return {Array<KeyScriptModificationDto>}
 * */
const getDropCompositeUniqueKeyScriptDtos = collection => {
	const uniqueDto = collection?.role?.compMod?.uniqueKey || {};
	const newUniqueKeys = uniqueDto.new || [];
	const oldUniqueKeys = uniqueDto.old || [];
	const droppedUniqueKeys = _.differenceWith(oldUniqueKeys, newUniqueKeys, areKeysEqualExceptComment);

	const collectionSchema = getSchemaOfAlterCollection(collection);
	const fullTableName = getFullCollectionName(collectionSchema);
	const entityName = getEntityName(collectionSchema);

	const isContainerActivated = isParentContainerActivated(collection);
	const isCollectionActivated = isContainerActivated && isObjectInDeltaModelActivated(collection);

	return droppedUniqueKeys
		.map(oldUniqueKey => {
			let constraintName = getDefaultConstraintName(entityName);
			if (oldUniqueKey.constraintName) {
				constraintName = oldUniqueKey.constraintName;
			}
			const ddlConstraintName = wrapInQuotes(constraintName);
			const script = dropKeyConstraint(fullTableName, ddlConstraintName);
			return new KeyScriptModificationDto(script, fullTableName, true, isCollectionActivated);
		})
		.filter(scriptDto => Boolean(scriptDto.script));
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<KeyScriptModificationDto>}
 * */
const getModifyCompositeUniqueKeyScriptDtos = (collection, dbVersion) => {
	const dropCompositeUniqueKeyScriptDtos = getDropCompositeUniqueKeyScriptDtos(collection);
	const addCompositeUniqueKeyScriptDtos = getAddCompositeUniqueKeyScriptDtos(collection, dbVersion);

	return [...dropCompositeUniqueKeyScriptDtos, ...addCompositeUniqueKeyScriptDtos].filter(Boolean);
};

/**
 * @param {AlterCollectionColumnDto} columnJsonSchema
 * @param {string} entityName
 * @return {string}
 * */
const getConstraintNameForRegularUniqueKey = (columnJsonSchema, entityName) => {
	const constraintOptions = columnJsonSchema.uniqueKeyOptions;
	if (constraintOptions?.length && constraintOptions?.length > 0) {
		/**
		 * @type {AlterCollectionColumnKeyOptionDto}
		 * */
		const constraintOption = constraintOptions[0];
		if (constraintOption.constraintName) {
			return constraintOption.constraintName;
		}
	}
	return getDefaultConstraintName(entityName);
};

/**
 * @param {string} columnName
 * @param {AlterCollectionColumnDto} columnJsonSchema
 * @param {string} entityName
 * @param {AlterCollectionDto} entity
 * @param {string} dbVersion
 * @return {{
 *   name: string,
 *   keyType: string,
 *   columns: Array<{
 *     isActivated: boolean,
 *     name: string,
 *   }>,
 *   include: Array<{
 *     isActivated: boolean,
 *     name: string,
 *   }>,
 *   storageParameters: string,
 *   tablespace: string,
 *   comment?: string,
 * }}
 * */
const getCreateRegularUniqueKeyDDLProviderConfig = (columnName, columnJsonSchema, entityName, entity, dbVersion) => {
	const constraintName = getConstraintNameForRegularUniqueKey(columnJsonSchema, entityName);
	const uniqueColumns = [
		{
			name: columnName,
			isActivated: columnJsonSchema.isActivated,
		},
	];

	let storageParameters = '';
	let indexTablespace = '';
	let includeColumns = [];
	let deferrable = '';
	let deferrableConstraintCheckTime = '';
	let nullsDistinct = '';

	const constraintOptions = columnJsonSchema.uniqueKeyOptions;
	if (constraintOptions?.length && constraintOptions?.length > 0) {
		/**
		 * @type {AlterCollectionColumnKeyOptionDto}
		 * */
		const constraintOption = constraintOptions[0];
		if (constraintOption.indexStorageParameters) {
			storageParameters = constraintOption.indexStorageParameters;
		}
		if (constraintOption.indexTablespace) {
			indexTablespace = constraintOption.indexTablespace;
		}
		if (constraintOption.indexInclude) {
			includeColumns = getKeyColumns({ keys: constraintOption.indexInclude, collection: entity });
		}

		deferrable = constraintOption.deferrable;
		deferrableConstraintCheckTime = constraintOption.deferrableConstraintCheckTime;
		nullsDistinct = constraintOption.nullsDistinct;
	}

	const keyType = keyHelper.getUniqueKeyType({ nullsDistinct }, getDbVersion(dbVersion));

	return {
		name: constraintName,
		keyType,
		columns: uniqueColumns,
		include: includeColumns,
		storageParameters,
		tablespace: indexTablespace,
		comment: constraintOptions?.[0]?.constraintName && constraintOptions[0].indexComment,
		deferrable,
		deferrableConstraintCheckTime,
	};
};

/**
 * @param {AlterCollectionColumnDto} columnJsonSchema
 * @param {AlterCollectionDto} collection
 * @return {boolean}
 * */
const wasFieldChangedToBeARegularUniqueKey = (columnJsonSchema, collection) => {
	const oldName = columnJsonSchema.compMod.oldField.name;
	const oldColumnJsonSchema = collection.role.properties[oldName];

	const wasTheFieldAnyUniqueKey = oldColumnJsonSchema?.unique || oldColumnJsonSchema.compositeUniqueKey;

	return isRegularUniqueKey(columnJsonSchema) && !wasTheFieldAnyUniqueKey;
};

/**
 * @param {AlterCollectionColumnDto} columnJsonSchema
 * @param {AlterCollectionDto} collection
 * @return {boolean}
 * */
const isFieldNoLongerARegularUniqueKey = (columnJsonSchema, collection) => {
	const oldName = columnJsonSchema.compMod.oldField.name;

	const oldJsonSchema = collection.role.properties[oldName];

	const isNotAnyUniqueKey = !columnJsonSchema.unique && !columnJsonSchema.compositeUniqueKey;
	return isRegularUniqueKey(oldJsonSchema) && isNotAnyUniqueKey;
};

/**
 * @param {AlterCollectionColumnDto} columnJsonSchema
 * @param {AlterCollectionDto} collection
 * @return {boolean}
 * */
const wasRegularUniqueKeyModified = (columnJsonSchema, collection) => {
	const oldName = columnJsonSchema.compMod.oldField.name;
	const oldJsonSchema = collection.role.properties[oldName] || {};

	if (!(isRegularUniqueKey(columnJsonSchema) && isRegularUniqueKey(oldJsonSchema))) {
		return false;
	}
	const constraintOptions =
		getCustomPropertiesOfRegularUniqueKeyForComparisonWithRegularUniqueKeyOptions(columnJsonSchema);
	const oldConstraintOptions =
		getCustomPropertiesOfRegularUniqueKeyForComparisonWithRegularUniqueKeyOptions(oldJsonSchema);

	return !areConstraintOptionsEqual(oldConstraintOptions, constraintOptions);
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<KeyScriptModificationDto>}
 * */
const getAddUniqueKeyScriptDtos = (collection, dbVersion) => {
	const collectionSchema = getSchemaOfAlterCollection(collection);
	const fullTableName = getFullCollectionName(collectionSchema);
	const entityName = getEntityName(collectionSchema);

	const isContainerActivated = isParentContainerActivated(collection);
	const isCollectionActivated = isContainerActivated && isObjectInDeltaModelActivated(collection);

	return _.toPairs(collection.properties)
		.filter(([name, jsonSchema]) => {
			if (wasFieldChangedToBeARegularUniqueKey(jsonSchema, collection)) {
				return true;
			}
			return wasRegularUniqueKeyModified(jsonSchema, collection);
		})
		.map(([name, jsonSchema]) => {
			const ddlConfig = getCreateRegularUniqueKeyDDLProviderConfig(
				name,
				jsonSchema,
				entityName,
				collection,
				dbVersion,
			);
			const statementDto = alterKeyConstraint(fullTableName, isCollectionActivated, ddlConfig);
			return new KeyScriptModificationDto(
				statementDto.statement,
				fullTableName,
				false,
				statementDto.isActivated,
				ddlConfig.name,
			);
		})
		.filter(scriptDto => Boolean(scriptDto.script));
};

/**
 * @param {AlterCollectionDto} collection
 * @return {Array<KeyScriptModificationDto>}
 * */
const getDropUniqueKeyScriptDto = collection => {
	const collectionSchema = getSchemaOfAlterCollection(collection);
	const fullTableName = getFullCollectionName(collectionSchema);
	const entityName = getEntityName(collectionSchema);

	const isContainerActivated = isParentContainerActivated(collection);
	const isCollectionActivated = isContainerActivated && isObjectInDeltaModelActivated(collection);

	return _.toPairs(collection.properties)
		.filter(([name, jsonSchema]) => {
			if (isFieldNoLongerARegularUniqueKey(jsonSchema, collection)) {
				return true;
			}
			return wasRegularUniqueKeyModified(jsonSchema, collection);
		})
		.map(([name, jsonSchema]) => {
			const oldName = jsonSchema.compMod.oldField.name;
			const oldJsonSchema = collection.role.properties[oldName];
			const ddlConstraintName = wrapInQuotes(getConstraintNameForRegularUniqueKey(oldJsonSchema, entityName));

			const script = dropKeyConstraint(fullTableName, ddlConstraintName);
			return new KeyScriptModificationDto(script, fullTableName, true, isCollectionActivated);
		})
		.filter(scriptDto => Boolean(scriptDto.script));
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<KeyScriptModificationDto>}
 * */
const getModifyUniqueKeyScriptDtos = (collection, dbVersion) => {
	const dropUniqueKeyScriptDtos = getDropUniqueKeyScriptDto(collection);
	const addUniqueKeyScriptDtos = getAddUniqueKeyScriptDtos(collection, dbVersion);

	return [...dropUniqueKeyScriptDtos, ...addUniqueKeyScriptDtos].filter(Boolean);
};

/**
 * @param {KeyScriptModificationDto[]} constraintDtos
 * @return {KeyScriptModificationDto[]}
 * */
const sortModifyUniqueKeyConstraints = constraintDtos => {
	return constraintDtos.sort((c1, c2) => {
		if (c1.fullTableName === c2.fullTableName) {
			// Number(true) = 1, Number(false) = 0;
			// This ensures that DROP script appears before CREATE script
			// if the same table has 2 scripts that drop and recreate UniqueKey
			return Number(c2.isDropScript) - Number(c1.isDropScript);
		}
		// This sorts all statements based on full table name, ASC
		return c1.fullTableName < c2.fullTableName;
	});
};

/**
 * Older models can have a key on a column that is also in a key of the table. It is not in their scripts,
 * so it only counts when the other model has it too.
 *
 * @param {{
 *     column: AlterCollectionColumnDto,
 *     otherColumn: AlterCollectionColumnDto,
 *     otherTableKeys?: AlterCollectionRoleCompModUniqueKeyDto[],
 * }} params
 * @return {AlterCollectionRoleCompModUniqueKeyDto[]}
 * */
const getTableKeysFromColumn = ({ column, otherColumn, otherTableKeys = [] }) => {
	if (!column.unique) {
		return [];
	}
	const otherColumnKeys = (isRegularUniqueKey(otherColumn) && otherColumn.uniqueKeyOptions) || [];
	const otherNames = _.compact(_.map([...otherColumnKeys, ...otherTableKeys], 'constraintName'));
	const columnOptions = _.isEmpty(column.uniqueKeyOptions) ? [{}] : column.uniqueKeyOptions;
	const options = isRegularUniqueKey(column)
		? columnOptions
		: columnOptions.filter(({ constraintName }) => otherNames.includes(constraintName));

	return options.map(option => ({ ...option, compositeUniqueKey: [{ keyId: column.GUID }] }));
};

/**
 * @param {AlterCollectionColumnDto} column
 * @return {AlterCollectionColumnDto}
 * */
const withoutColumnKey = column => ({ ...column, unique: false, compositeUniqueKey: true });

/**
 * A key on one column can be on the column in one model and on the table in the other one.
 * Both are then compared on the table.
 *
 * @param {AlterCollectionDto} collection
 * @return {AlterCollectionDto}
 * */
const moveUniqueKeysToTable = collection => {
	const { role } = collection;
	const movedColumns = Object.entries(collection.properties || {})
		.map(([name, newColumn]) => {
			const oldName = newColumn.compMod?.oldField?.name;

			return { name, newColumn, oldName, oldColumn: role.properties?.[oldName] };
		})
		.filter(
			({ newColumn, oldColumn }) =>
				oldColumn &&
				(newColumn.unique || oldColumn.unique) &&
				(newColumn.compositeUniqueKey || oldColumn.compositeUniqueKey),
		);
	const uniqueKey = role.compMod?.uniqueKey;

	return {
		...collection,
		properties: {
			...collection.properties,
			...Object.fromEntries(movedColumns.map(({ name, newColumn }) => [name, withoutColumnKey(newColumn)])),
		},
		role: {
			...role,
			properties: {
				...role.properties,
				...Object.fromEntries(
					movedColumns.map(({ oldName, oldColumn }) => [oldName, withoutColumnKey(oldColumn)]),
				),
			},
			compMod: {
				...role.compMod,
				uniqueKey: {
					old: [
						...movedColumns.flatMap(({ oldColumn, newColumn }) =>
							getTableKeysFromColumn({
								column: oldColumn,
								otherColumn: newColumn,
								otherTableKeys: uniqueKey?.new,
							}),
						),
						...(uniqueKey?.old || []),
					],
					new: [
						...movedColumns.flatMap(({ oldColumn, newColumn }) =>
							getTableKeysFromColumn({
								column: newColumn,
								otherColumn: oldColumn,
								otherTableKeys: uniqueKey?.old,
							}),
						),
						...(uniqueKey?.new || []),
					],
				},
			},
		},
	};
};

/**
 * @param {AlterCollectionDto} collection
 * @param {string} dbVersion
 * @return {Array<AlterScriptDto>}
 * */
const getModifyUniqueKeyConstraintsScriptDtos = ({ collection: comparedCollection, dbVersion }) => {
	const collection = moveUniqueKeysToTable(alignColumnIds(comparedCollection));
	const modifyCompositeUniqueKeyScriptDtos = getModifyCompositeUniqueKeyScriptDtos(collection, dbVersion);
	const modifyUniqueKeyScriptDtos = getModifyUniqueKeyScriptDtos(collection, dbVersion);

	const allDtos = [...modifyCompositeUniqueKeyScriptDtos, ...modifyUniqueKeyScriptDtos];
	const sortedAllDtos = sortModifyUniqueKeyConstraints(allDtos);

	const commentDtos = getModifyKeyCommentScriptDtos({
		collection,
		addedConstraintNames: _.compact(allDtos.map(dto => dto.addedConstraintName)),
		keywords: {
			flag: 'unique',
			options: 'uniqueKeyOptions',
			entityKeys: 'uniqueKey',
			compositeKey: 'compositeUniqueKey',
		},
	});

	return [...sortedAllDtos, ...commentDtos]
		.map(dto => {
			return AlterScriptDto.getInstance(
				dto.script,
				dto.isActivated,
				dto.isDropScript,
				SCRIPT_TYPE.alterEntity,
				getId(collection),
			);
		})
		.filter(Boolean);
};

module.exports = {
	getModifyUniqueKeyConstraintsScriptDtos,
};
