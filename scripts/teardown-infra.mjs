import { execSync } from "node:child_process";

import { predeployInfra, projectRoot } from "./predeploy-infra.mjs";

try {
  await predeployInfra();
  execSync("terraform -chdir=infra destroy -auto-approve", {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
