import { defaultToggledState } from "@blocknote/core";

// BlockNote reads localStorage while building each toggle, before the page paints.
// Some mobile webviews deny storage. Keep the open state in that webview instead.
const { get, set } = defaultToggledState;
const temporary = new Map<string, boolean>();

defaultToggledState.get = (block) => {
  const open = temporary.get(block.id);
  if (open !== undefined) return open;
  try {
    return get(block);
  } catch {
    return false;
  }
};

defaultToggledState.set = (block, open) => {
  try {
    set(block, open);
    temporary.delete(block.id);
  } catch {
    temporary.set(block.id, open);
  }
};
