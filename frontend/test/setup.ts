import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// jsdom creates its own typed-array realm, which breaks web3.js instanceof checks.
const NodeUint8Array = Object.getPrototypeOf(Buffer.prototype).constructor as Uint8ArrayConstructor;
if (globalThis.Uint8Array !== NodeUint8Array) globalThis.Uint8Array = NodeUint8Array;

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });
