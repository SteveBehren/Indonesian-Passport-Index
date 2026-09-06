// Prints the commit message for an automated data refresh, summarising
// today's entries from data/changelog.json. Used by the daily workflow via
// `git commit -F` so the message needs no shell quoting.

const fs = require("fs");
const path = require("path");

const LABELS = {
  visa_free: "Visa-Free",
  voa_or_easy_evisa: "VoA / eVisa",
  eta: "ETA Required",
  visa_required: "Visa Required",
};

const today = new Date().toISOString().slice(0, 10);
const changelogPath = path.join(__dirname, "..", "data", "changelog.json");

let entries = [];
try {
  const cl = JSON.parse(fs.readFileSync(changelogPath, "utf8"));
  entries = (cl.entries || []).filter((e) => e.date === today);
} catch {
  entries = [];
}

const lines = [`Refresh visa data ${today}`, "", "Automated daily refresh from the upstream policy feed.", ""];

if (!entries.length) {
  lines.push("Allowed-stay values and notes refreshed; no requirement tier changed.");
} else {
  const tierChanges = entries.filter((e) => e.type === "category");
  const stayChanges = entries.filter((e) => e.type === "stay");
  const added = entries.filter((e) => e.type === "added");

  if (tierChanges.length) {
    lines.push(`Requirement changes (${tierChanges.length}):`);
    tierChanges.slice(0, 30).forEach((e) =>
      lines.push(`- ${e.name}: ${LABELS[e.from] || e.from} -> ${LABELS[e.to] || e.to}`)
    );
    if (tierChanges.length > 30) lines.push(`- ...and ${tierChanges.length - 30} more`);
    lines.push("");
  }
  if (stayChanges.length) {
    lines.push(`Allowed-stay changes (${stayChanges.length}):`);
    stayChanges.slice(0, 20).forEach((e) => lines.push(`- ${e.name}: ${e.from}d -> ${e.to}d`));
    if (stayChanges.length > 20) lines.push(`- ...and ${stayChanges.length - 20} more`);
    lines.push("");
  }
  if (added.length) {
    lines.push(`Newly tracked (${added.length}): ${added.map((e) => e.name).join(", ")}`);
    lines.push("");
  }
}

process.stdout.write(lines.join("\n").trimEnd() + "\n");
