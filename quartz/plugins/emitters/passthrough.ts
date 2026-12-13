import { FilePath, joinSegments } from "../../util/path"
import { QuartzEmitterPlugin } from "../types"
import fs from "fs"
import { glob } from "../../util/glob"
import { dirname } from "path"
import { styleText } from "util"

// Repo-root folder copied into the build output with paths and bytes unchanged.
// Assets slugifies content files and strips `.html`, so a standalone page placed
// there would not be served as HTML. This folder is the passthrough for that case.
const PASSTHROUGH_DIR = "passthrough"

export const Passthrough: QuartzEmitterPlugin = () => ({
  name: "Passthrough",
  async *emit({ argv, cfg }) {
    if (!fs.existsSync(PASSTHROUGH_DIR)) return

    const fps = await glob("**", PASSTHROUGH_DIR, cfg.configuration.ignorePatterns)
    for (const fp of fps) {
      const src = joinSegments(PASSTHROUGH_DIR, fp) as FilePath
      const dest = joinSegments(argv.output, fp) as FilePath

      // PageTypeDispatcher has already written wiki pages. Never replace one.
      if (fs.existsSync(dest)) {
        console.warn(
          styleText(
            "yellow",
            `Passthrough skipped ${fp}: ${dest} already exists from the wiki build`,
          ),
        )
        continue
      }

      await fs.promises.mkdir(dirname(dest), { recursive: true })
      await fs.promises.copyFile(src, dest)
      yield dest
    }
  },
  async *partialEmit() {},
})
