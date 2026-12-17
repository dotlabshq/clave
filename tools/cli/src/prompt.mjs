// Soru-cevap: --yes ile varsayılanlar, yoksa terminalden.
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

export function prompter({ yes = false, input = stdin, output = stdout } = {}) {
  let rl = null;
  const line = async (q) => {
    rl ??= createInterface({ input, output });
    return (await rl.question(q)).trim();
  };
  return {
    async ask(q, def = "") {
      if (yes) return def;
      const a = await line(def ? `${q} [${def}]: ` : `${q}: `);
      return a || def;
    },
    async confirm(q, def = true) {
      if (yes) return def;
      const a = (await line(`${q} [${def ? "Y/n" : "y/N"}]: `)).toLowerCase();
      return a ? a.startsWith("y") : def;
    },
    async choose(q, options, defIndex = 0) {
      if (yes || options.length === 1) return options[defIndex];
      options.forEach((o, i) => output.write(`  ${i + 1}) ${o.label}\n`));
      const a = await line(`${q} [${defIndex + 1}]: `);
      const n = Number(a || defIndex + 1);
      return options[Number.isInteger(n) && n >= 1 && n <= options.length ? n - 1 : defIndex];
    },
    close() { rl?.close(); },
  };
}
