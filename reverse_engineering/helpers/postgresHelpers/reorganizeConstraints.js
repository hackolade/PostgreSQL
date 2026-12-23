const reorganizeConstraints = (attributes, entityLevel) => {
	return [reorganizePrimaryKeys, reorganizeUniqueKeys].reduce(
		({ attributes, entityLevel }, reorganize) => reorganize(attributes, entityLevel),
		{ attributes, entityLevel },
	);
};

const isInTableLevelUniqueKey = (uniqueKeys, attributeName) => {
	const attributeUniqueKeys = (uniqueKeys || []).filter(key => key.compositeUniqueKey.includes(attributeName));

	return attributeUniqueKeys.length > 1 || attributeUniqueKeys.some(key => key.compositeUniqueKey.length > 1);
};

const reorganizePrimaryKeys = (attributes, entityLevel) => {
	const primaryKey = entityLevel.primaryKey?.[0];
	const attributeName = primaryKey?.compositePrimaryKey?.[0];
	const hasSinglePrimaryKey = primaryKey?.compositePrimaryKey?.length === 1;

	if (!hasSinglePrimaryKey || isInTableLevelUniqueKey(entityLevel.uniqueKey, attributeName)) {
		return { attributes, entityLevel };
	}

	return {
		attributes: setAttributesPrimaryKeyData(attributes, attributeName, primaryKey),
		entityLevel: clearPrimaryKeys(entityLevel),
	};
};

const reorganizeUniqueKeys = (attributes, entityLevel) => {
	const uniqueKeys = entityLevel.uniqueKey || [];

	return uniqueKeys.reduce(
		({ attributes, entityLevel }, uniqueKey) => {
			const attributeName = uniqueKey.compositeUniqueKey[0];
			if (isInTableLevelUniqueKey(uniqueKeys, attributeName)) {
				return { attributes, entityLevel };
			}

			return {
				attributes: setAttributesUniqueKeyData(attributes, attributeName, uniqueKey),
				entityLevel: filterUniqueKeys(entityLevel, uniqueKey),
			};
		},
		{ attributes, entityLevel },
	);
};

const setAttributesPrimaryKeyData = (attributes, attributeName, primaryKey) => {
	return attributes.map(attribute => {
		if (attribute.name !== attributeName) {
			return attribute;
		}

		return setPrimaryKeyData(attribute, primaryKey);
	});
};

const setPrimaryKeyData = (attribute, primaryKey) => {
	return {
		...attribute,
		primaryKey: true,
		primaryKeyOptions: getOptions(primaryKey),
	};
};

const setAttributesUniqueKeyData = (attributes, attributeName, uniqueKey) => {
	return attributes.map(attribute => {
		if (attribute.name !== attributeName) {
			return attribute;
		}

		return setUniqueKeyData(attribute, uniqueKey);
	});
};

const setUniqueKeyData = (attribute, uniqueKey) => {
	return {
		...attribute,
		unique: true,
		uniqueKeyOptions: getOptions(uniqueKey),
	};
};

const getOptions = key => {
	return [
		{
			constraintName: key.constraintName,
			indexInclude: key.indexInclude,
			indexStorageParameters: key.indexStorageParameters,
			indexTablespace: key.indexTablespace,
			indexComment: key.indexComment,
			nullsDistinct: key.nullsDistinct,
		},
	];
};

const clearPrimaryKeys = entityLevel => {
	return { ...entityLevel, primaryKey: [] };
};

const filterUniqueKeys = (entityLevel, uniqueKey) => {
	const filteredKeys = entityLevel.uniqueKey.filter(key => key.constraintName !== uniqueKey.constraintName);

	return { ...entityLevel, uniqueKey: filteredKeys };
};

module.exports = { reorganizeConstraints };
