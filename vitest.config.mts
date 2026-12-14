/*
 * Copyright © 2016-2026 by IntegrIT S.A. dba Hackolade.  All rights reserved.
 *
 * The copyright to the computer software herein is the property of IntegrIT S.A.
 * The software may be used and/or copied only with the written permission of
 * IntegrIT S.A. or in accordance with the terms and conditions stipulated in
 * the agreement/contract under which the software has been supplied.
 */

import { defineConfig } from 'vitest/config';

const config: ReturnType<typeof defineConfig> = defineConfig({
	test: {
		environment: 'node',
		include: ['test/**/*.spec.ts'],
	},
});

export default config;
