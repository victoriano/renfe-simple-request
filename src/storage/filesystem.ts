import { mkdir, writeFile } from "fs/promises";
import path from "path";
import type { SnapshotStorage, TripSnapshot } from "../types";
import { slugify } from "../utils/text";

export class FileSystemStorage implements SnapshotStorage {
  constructor(private readonly rootDir: string) {}

  async write(snapshot: TripSnapshot): Promise<string> {
    const originSlug = slugify(snapshot.origin.name);
    const destinationSlug = slugify(snapshot.destination.name);
    const directory = path.join(this.rootDir, `${originSlug}-${destinationSlug}`, snapshot.travelDate);
    await mkdir(directory, { recursive: true });

    const timestamp = snapshot.generatedAt.replace(/[:]/g, "-");
    const filePath = path.join(directory, `${timestamp}.json`);
    await writeFile(filePath, JSON.stringify(snapshot, null, 2), "utf8");
    return filePath;
  }
}

