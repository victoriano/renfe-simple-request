import type { SnapshotStorage } from "../types";
import { FileSystemStorage } from "./filesystem";

export function createStorage(rootDir: string): SnapshotStorage {
  return new FileSystemStorage(rootDir);
}

export { FileSystemStorage } from "./filesystem";

