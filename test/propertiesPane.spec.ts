import fs from 'node:fs';
import path from 'node:path';

import { expect, it } from 'vitest';

import packageJson from '../package.json';

type ConfigNode = { [key: string]: unknown };

const readConfig = (file: string): unknown => {
	const text = fs.readFileSync(path.join(__dirname, '..', 'properties_pane', file), 'utf8');

	return JSON.parse(text.replace(/^\/\*[\s\S]*?\*\//u, '').replaceAll(/^\s*\/\/.*$/gmu, ''));
};

const collectObjects = (node: unknown): ConfigNode[] => {
	if (Array.isArray(node)) {
		return node.flatMap(collectObjects);
	}

	return node && typeof node === 'object' ? [node as ConfigNode, ...Object.values(node).flatMap(collectObjects)] : [];
};

it('HCK-19205: shows NULLS NOT DISTINCT for every version from 15', () => {
	const versionsFrom15 = packageJson.contributes.target.versions.filter(
		version => Number.parseInt(version.slice(1), 10) >= 15,
	);
	const properties = collectObjects(readConfig('entity_level/entityLevelConfig.json')).filter(
		({ propertyKeyword }) => propertyKeyword === 'nullsDistinct',
	);

	expect(properties.length).toBeGreaterThan(0);
	properties.forEach(property => {
		const shownVersions = collectObjects(property.dependency)
			.filter(({ key }) => key === 'dbVersion')
			.map(({ value }) => value);

		expect(shownVersions).toEqual(versionsFrom15);
	});
});
