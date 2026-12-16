// node で src/core を直接読むための解決フック。core は Vite 向けに拡張子なしで import している。
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (!specifier.startsWith(".")) throw e;
      return next(`${specifier}.ts`, context);
    }
  },
});
