const theme = document.querySelector(".theme-toggle");

function applyPalette(palette) {
  const dusk = palette === "dusk";
  document.documentElement.dataset.theme = palette;
  const label = dusk ? "Switch to daylight palette" : "Switch to dusk palette";
  theme.setAttribute("aria-label", label);
  theme.title = label;
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
}

try {
  if (localStorage.getItem("platypus-palette") === "dusk") applyPalette("dusk");
} catch {
  // The theme still works when storage is unavailable.
}

theme.addEventListener("click", () => {
  const palette = document.documentElement.dataset.theme === "dusk" ? "day" : "dusk";
  applyPalette(palette);
  try {
    localStorage.setItem("platypus-palette", palette);
  } catch {
    // The current page already has the selected palette.
  }
});

const scenarios = document.querySelectorAll("[data-scene]");

function showScenario(scene) {
  for (const button of scenarios) {
    const active = button.dataset.scene === scene;
    button.setAttribute("aria-pressed", String(active));
    document.getElementById("scene-" + button.dataset.scene).hidden = !active;
  }
}

for (const button of scenarios) {
  button.addEventListener("click", () => showScenario(button.dataset.scene));
}

const commits = [
  { branch: "main", patch: "+ Add the north loop to the trail notes." },
  { branch: "feature/field-notes", patch: "+ Check the ferry schedule before leaving." },
  { branch: "main", patch: "+ # Field guide" },
];
const commitButtons = document.querySelectorAll("[data-commit]");
for (const button of commitButtons) {
  button.addEventListener("click", () => {
    const commit = commits[Number(button.dataset.commit)];
    for (const item of commitButtons) {
      item.setAttribute("aria-pressed", String(item === button));
    }
    document.querySelector("#commit-subject").textContent = button.children[1].textContent;
    document.querySelector("#commit-meta").textContent =
      button.querySelector("code").textContent + " · " + commit.branch;
    document.querySelector("#commit-patch .patch-add").textContent = commit.patch;
    showScenario("history");
  });
}

const diffLines = Array.from(document.querySelectorAll(".diff-options input"));
const stage = document.querySelector("#demo-stage");
const unstage = document.querySelector("#demo-unstage");
const staged = new Set();

function updateStaging() {
  for (const line of diffLines) {
    line.disabled = staged.has(line.value);
    if (line.disabled) line.checked = true;
  }
  stage.disabled = !diffLines.some((line) => line.checked && !line.disabled);
  unstage.disabled = staged.size === 0;
  document.querySelector("#stage-status").textContent =
    staged.size + " staged · " + (diffLines.length - staged.size) + " unstaged";
}

for (const line of diffLines) line.addEventListener("change", updateStaging);
stage.addEventListener("click", () => {
  for (const line of diffLines) {
    if (line.checked) staged.add(line.value);
  }
  updateStaging();
});
unstage.addEventListener("click", () => {
  staged.clear();
  for (const line of diffLines) line.checked = false;
  updateStaging();
});

const resolution = document.querySelector("#demo-resolution");
const resolutionStatus = document.querySelector("#resolution-status");
const sides = { current: "Meet at the north trailhead.", incoming: "Meet by the river." };

for (const button of document.querySelectorAll("[data-resolution]")) {
  button.addEventListener("click", () => {
    resolution.value = sides[button.dataset.resolution];
    resolutionStatus.textContent = "Review the result, then save.";
  });
}
resolution.addEventListener("input", () => {
  resolutionStatus.textContent = "Review the result, then save.";
});
document.querySelector("#save-resolution").addEventListener("click", () => {
  const hasMarkers = /^(<{7}|={7}|>{7}|\|{7})(\s|$)/m.test(resolution.value);
  resolutionStatus.textContent = hasMarkers
    ? "Remove the conflict markers before saving."
    : "Resolution saved in this demo.";
});

const commands = document.querySelector("#install-commands");
const copyStatus = document.querySelector("#copy-status");
document.querySelector("#copy-install").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(commands.textContent);
    copyStatus.textContent = "Commands copied.";
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(commands);
    selection.removeAllRanges();
    selection.addRange(range);
    copyStatus.textContent = "Commands selected. Press Command-C to copy.";
  }
});
