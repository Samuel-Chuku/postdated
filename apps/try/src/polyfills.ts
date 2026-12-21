// The Stellar SDK expects Node's Buffer. Set it before any SDK module loads.
import { Buffer } from "buffer";

(globalThis as { Buffer?: typeof Buffer }).Buffer ??= Buffer;
