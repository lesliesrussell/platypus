// Git runs this editor once, before applying the sequencer's todo.
export const rewriteEditor = String.raw`
const filename = process.argv[2];
const steps = await Bun.file(process.env.PLATYPUS_REWRITE_PLAN).json();
const lines = (await Bun.file(filename).text()).split("\n");
const byId = new Map(steps.map(step => [step.id, step]));
const positions = new Map(steps.map((step, index) => [step.id, index]));
const matched = new Set();
const order = [];
const rewritten = [];
function append(step, instruction) {
  matched.add(step.id);
  order.push(step.id);
  rewritten.push(instruction);
  if (step.action === "reword") {
    rewritten.push("exec printf '%s' '" + step.message + "' | base64 -d | git commit --amend --file=-");
  }
}
for (let index = 0; index < lines.length;) {
  const pick = /^pick ([0-9a-f]+)(?: |$)/.exec(lines[index]);
  const merge = /^merge -C ([0-9a-f]+) /.exec(lines[index]);
  const step = byId.get((pick ?? merge)?.[1]);
  if (!step) {
    rewritten.push(lines[index++]);
    continue;
  }
  if (merge) {
    if (step.action !== "pick" && step.action !== "reword") throw Error("A merge commit can only be kept or reworded.");
    append(step, lines[index++]);
    continue;
  }
  const block = [];
  while (index < lines.length) {
    const match = /^pick ([0-9a-f]+)(?: |$)/.exec(lines[index]);
    const next = byId.get(match?.[1]);
    if (!next) break;
    block.push(next);
    index++;
  }
  block.sort((a, b) => positions.get(a.id) - positions.get(b.id));
  if (["squash", "fixup"].includes(block[0].action)) throw Error("The first commit in each editable segment must be picked or reworded.");
  for (const item of block) {
    append(item, (item.action === "reword" ? "pick" : item.action) + " " + item.id);
  }
}
if (matched.size !== steps.length || steps.some((step, index) => order[index] !== step.id)) {
  throw Error("Git could not apply that order while preserving merge topology. Keep commits within their original segments.");
}
await Bun.write(filename, rewritten.join("\n"));
`;
