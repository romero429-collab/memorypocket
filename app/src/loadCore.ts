import { Asset } from "expo-asset";

import { bindCore, instantiateWasm, type CoreExports } from "./bridgeLogic";

async function loadAsset(moduleId: number): Promise<Response> {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error("missing core asset");
  const response = await fetch(uri);
  if (!response.ok) throw new Error("core asset did not load");
  return response;
}

async function loadJsFallback(): Promise<(request: string) => string> {
  const response = await loadAsset(require("../assets/coreFallback.txt"));
  const source = await response.text();
  const instantiate = new Function(`${source}\nreturn instantiate;`)() as (
    info: Record<string, unknown>,
  ) => CoreExports;
  return bindCore(instantiate({}));
}

export async function loadDispatch(): Promise<(request: string) => string> {
  if (typeof WebAssembly !== "undefined") {
    try {
      const response = await loadAsset(require("../assets/memorypocket_core.wasm"));
      return instantiateWasm(await response.arrayBuffer());
    } catch {
      // Expo Go has no native FFI. The text asset below is the same Rust core.
    }
  }
  return loadJsFallback();
}
