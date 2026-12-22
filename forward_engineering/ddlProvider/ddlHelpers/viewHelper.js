const { wrapInQuotes } = require('../../utils/general');

/**
 * @param {{ viewData: Record<string, any>, isActivated: boolean }}
 * @returns {{ recursive: string, columnList: string }}
 */
const getRecursiveClause = ({ viewData, isActivated }) => {
	const hasOwnRecursiveQuery = /^\s*WITH\s+RECURSIVE\b/iu.test(viewData.selectStatement ?? '');

	if (!viewData.recursive || hasOwnRecursiveQuery) {
		return { recursive: '', columnList: '' };
	}

	const isSelectBuiltFromKeys = !viewData.selectStatement?.trim();
	const columnNames = (viewData.keys ?? [])
		.filter(key => !isActivated || !isSelectBuiltFromKeys || key.isActivated !== false)
		.map(key => key.alias || key.name)
		.filter(Boolean)
		.map(name => wrapInQuotes(name));

	if (columnNames.length === 0) {
		return { recursive: '', columnList: '' };
	}

	return { recursive: ' RECURSIVE', columnList: ` (${columnNames.join(', ')})` };
};

module.exports = {
	getRecursiveClause,
};
