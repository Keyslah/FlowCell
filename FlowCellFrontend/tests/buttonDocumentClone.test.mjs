import assert from "node:assert/strict";
import test from "node:test";
import { cloneButtonDocument, createButtonStateDocument } from "./.compiled-button-system/button/state/buttonDefaults.js";

function fixture() {
  const document = createButtonStateDocument();
  const original = document.skins[document.settings.defaultSkinId];
  const family = { 0: "image-0:" + "A".repeat(32768), 1: "image-1:" + "B".repeat(32768) };
  for (const id of ["skin-copy-a", "skin-copy-b"]) {
    document.skins[id] = { ...structuredClone(original), id, metadata: { buttonSkinEmbeddedVariants: { ...family } } };
  }
  return document;
}

test("document cloning avoids serializing image families while keeping independent editable skins", () => {
  const document = fixture();
  const nativeClone = globalThis.structuredClone;
  let skeleton;
  globalThis.structuredClone = (value) => { skeleton = value; return nativeClone(value); };
  let cloned;
  try {
    cloned = cloneButtonDocument(document);
  } finally {
    globalThis.structuredClone = nativeClone;
  }
  assert.deepEqual(skeleton.skins["skin-copy-a"].metadata.buttonSkinEmbeddedVariants, {});
  assert.deepEqual(skeleton.skins["skin-copy-b"].metadata.buttonSkinEmbeddedVariants, {});
  assert.deepEqual(cloned, document);
  const first = cloned.skins["skin-copy-a"].metadata.buttonSkinEmbeddedVariants;
  const second = cloned.skins["skin-copy-b"].metadata.buttonSkinEmbeddedVariants;
  assert.notEqual(first, second);
  assert.notEqual(first, document.skins["skin-copy-a"].metadata.buttonSkinEmbeddedVariants);
  first[0] = "edited";
  assert.notEqual(second[0], "edited");
  assert.notEqual(document.skins["skin-copy-a"].metadata.buttonSkinEmbeddedVariants[0], "edited");
});

test("family cloning preserves the JSON fallback and unrelated document data", () => {
  const document = fixture();
  document.skins["skin-copy-b"].metadata.custom = { items: [1, null, "text"] };
  const nativeClone = globalThis.structuredClone;
  globalThis.structuredClone = undefined;
  try {
    const cloned = cloneButtonDocument(document);
    assert.deepEqual(cloned, document);
    cloned.skins["skin-copy-a"].metadata.buttonSkinEmbeddedVariants[1] = "edited";
    assert.notEqual(cloned.skins["skin-copy-b"].metadata.buttonSkinEmbeddedVariants[1], "edited");
  } finally {
    globalThis.structuredClone = nativeClone;
  }
});

test("cloning keeps skin source and artwork out of the deep clone without sharing editable objects", () => {
  const document = fixture();
  delete document.skins["skin-copy-a"].metadata.buttonSkinEmbeddedVariants;
  delete document.skins["skin-copy-b"].metadata.buttonSkinEmbeddedVariants;
  const image = "data:image/png;base64," + "A".repeat(32768);
  document.skins["skin-copy-a"].structure = image;
  document.skins["skin-copy-b"].structure = image;
  const nativeClone = globalThis.structuredClone;
  let skeleton;
  globalThis.structuredClone = (value) => { skeleton = value; return nativeClone(value); };
  try {
    const cloned = cloneButtonDocument(document);
    assert.equal(skeleton.skins["skin-copy-a"].structure, "");
    assert.equal(skeleton.skins["skin-copy-b"].structure, "");
    assert.deepEqual(cloned, document);
    cloned.skins["skin-copy-a"].structure = "changed";
    cloned.skins["skin-copy-a"].metadata.custom = true;
    assert.equal(cloned.skins["skin-copy-b"].structure, image);
    assert.equal(document.skins["skin-copy-a"].structure, image);
    assert.equal(document.skins["skin-copy-a"].metadata.custom, undefined);
  } finally {
    globalThis.structuredClone = nativeClone;
  }
});
