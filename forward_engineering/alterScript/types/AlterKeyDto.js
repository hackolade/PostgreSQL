class KeyTransitionDto {
	/**
	 * @type {boolean}
	 * */
	didTransitionHappen;

	/**
	 * @return {KeyTransitionDto}
	 * */
	static noTransition() {
		return {
			didTransitionHappen: false,
		};
	}

	/**
	 * @return {KeyTransitionDto}
	 * */
	static transition() {
		return {
			didTransitionHappen: true,
		};
	}
}

class PrimaryKeyTransitionDto extends KeyTransitionDto {
	/**
	 * @type {boolean | undefined}
	 * */
	wasPkChangedInTransition;

	/**
	 * @param {boolean} wasPkChangedInTransition
	 * @return {PrimaryKeyTransitionDto}
	 * */
	static transition(wasPkChangedInTransition) {
		return {
			didTransitionHappen: true,
			wasPkChangedInTransition,
		};
	}
}

class KeyScriptModificationDto {
	/**
	 * @type {string}
	 * */
	script;

	/**
	 * @type {boolean}
	 * */
	isDropScript;

	/**
	 * @type {string}
	 * */
	fullTableName;

	/**
	 * @type {boolean}
	 * */
	isActivated;

	/**
	 * @type {string | undefined}
	 * */
	addedConstraintName;

	/**
	 * @param {string} fullTableName
	 * @param {string} script
	 * @param {boolean} isDropScript
	 * @param {boolean} isActivated
	 * @param {string} [addedConstraintName]
	 * */
	constructor(script, fullTableName, isDropScript, isActivated, addedConstraintName) {
		this.script = script;
		this.isDropScript = isDropScript;
		this.fullTableName = fullTableName;
		this.isActivated = isActivated;
		this.addedConstraintName = addedConstraintName;
	}
}

module.exports = {
	KeyScriptModificationDto,
	PrimaryKeyTransitionDto,
};
