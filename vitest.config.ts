import { configDefaults, defineConfig } from "vitest/config";

// .claude/worktrees holds other checkouts of this repo; their tests aren't ours.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, ".claude/**", "e2e/**"] },
});
