import { configDefaults, defineConfig } from "vitest/config";

// data/workspaces/ holds the company's verification copies of other projects, including a copy of this repo's test/.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, "data/**"] } });
