// Design Inspector Variables: creates local Figma variables from the extension's "Figma variables (plugin)" export.
// Runs only in your file; no network, no API keys. Re-importing updates variables with the same names.
figma.showUI(__html__, { width: 360, height: 420, themeColors: true });

const TYPES = { COLOR: true, FLOAT: true, STRING: true };

async function importVariables(file) {
  if (!file || file.format !== 'design-inspector/figma-variables' || !Array.isArray(file.variables)) {
    throw new Error('Not a Design Inspector "Figma variables" export.');
  }
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  let collection = collections.find((c) => c.name === file.collection);
  if (!collection) {
    collection = figma.variables.createVariableCollection(file.collection);
    collection.renameMode(collection.modes[0].modeId, file.mode || 'Default');
  }
  let mode = collection.modes.find((m) => m.name === (file.mode || 'Default'));
  if (!mode) mode = { modeId: collection.addMode(file.mode), name: file.mode };

  const existing = new Map();
  for (const v of await figma.variables.getLocalVariablesAsync()) {
    if (v.variableCollectionId === collection.id) existing.set(v.name, v);
  }
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const item of file.variables) {
    if (!item || typeof item.name !== 'string' || !TYPES[item.type]) { skipped++; continue; }
    let v = existing.get(item.name);
    if (v && v.resolvedType !== item.type) { skipped++; continue; } // same name, different type: leave the user's variable alone
    if (!v) { v = figma.variables.createVariable(item.name, collection, item.type); existing.set(item.name, v); created++; }
    else updated++;
    v.setValueForMode(mode.modeId, item.value);
    if (Array.isArray(item.scopes)) { try { v.scopes = item.scopes; } catch (e) { /* scope not valid for this type */ } }
    if (item.description) v.description = item.description;
  }
  return { created, updated, skipped, collection: collection.name };
}

figma.ui.onmessage = async (msg) => {
  if (msg.type === 'cancel') return figma.closePlugin();
  if (msg.type !== 'import') return;
  try {
    const r = await importVariables(JSON.parse(msg.text));
    const text = `${r.created} created, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped` : ''} in "${r.collection}"`;
    figma.notify(text);
    figma.ui.postMessage({ type: 'done', text });
  } catch (e) {
    figma.ui.postMessage({ type: 'error', text: e instanceof Error ? e.message : String(e) });
  }
};
