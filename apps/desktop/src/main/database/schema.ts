/**
 * Re-export schema from @agentshub/db for backward compatibility.
 * Consumers that import from `./database/schema` will continue to work.
 */
export { SCHEMA_TABLES, SCHEMA_INDEXES, SCHEMA } from "@agentshub/db";
