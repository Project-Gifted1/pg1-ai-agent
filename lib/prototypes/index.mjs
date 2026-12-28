// PG1's lab prototypes: tools the lab built from an idea the operator
// approved, and the operator merged. For the signed-in operator only
// (/opportunities try <name> {...}): none is an MCP, A2A or paid tool, is
// listed anywhere or takes money. The lab writes one module per prototype;
// this list line and its test are written by PG1's own code
// (lib/lab/prototype.mjs), never by a model.
export const PROTOTYPES = {
  check_mcp_server_security: () => import('./check_mcp_server_security.mjs'),
  // <new prototypes go here>
};
