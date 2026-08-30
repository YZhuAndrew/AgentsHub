import { runCli } from "@agentshub/core";

void runCli(process.argv.slice(2)).then((exitCode: number) => {
  process.exitCode = exitCode;
});
