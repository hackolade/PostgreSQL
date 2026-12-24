const { wrapInQuotes } = require('../../utils/general');

/**
 * @param {{ viewData: Record<string, any>, isActivated: boolean }}
 * @returns {{ recursive: string, columnList: string }}
 */
const getRecursiveClause = ({ viewData, isActivated }) => {
	const selectWithoutComments = (viewData.selectStatement ?? '').replace(/\/\*[\s\S]*?\*\/|--.*/gu, '');
	const hasOwnRecursiveQuery = /^\s*WITH\s+RECURSIVE\b/iu.test(selectWithoutComments);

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

/**
 * @param {{ viewData: Record<string, any>, isRecursive: boolean }}
 * @returns {{ checkOptionParameter: string, checkOptionClause: string }}
 */
const getCheckOption = ({ viewData, isRecursive }) => {
	const viewOption = viewData.viewOptions?.check_option;

	if (isRecursive) {
		return { checkOptionParameter: '', checkOptionClause: '' };
	}

	if (viewData.withCheckOption) {
		const scope = viewData.checkTestingScope || viewOption?.toUpperCase();
		const checkOptionClause = scope ? `\n\tWITH ${scope} CHECK OPTION` : '\n\tWITH CHECK OPTION';

		return { checkOptionParameter: '', checkOptionClause };
	}

	return { checkOptionParameter: viewOption ? `check_option=${viewOption}` : '', checkOptionClause: '' };
};

module.exports = {
	getCheckOption,
	getRecursiveClause,
};
