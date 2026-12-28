// PG1's fixed rules for the lab prototype check_mcp_server_security (lib/prototypes/harness.mjs).
import test from 'node:test';
import { conformance, readExam } from '../lib/prototypes/harness.mjs';
conformance(test, 'check_mcp_server_security', () => import('../lib/prototypes/check_mcp_server_security.mjs'), readExam('check_mcp_server_security'));
