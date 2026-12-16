import type { IDBPDatabase } from "idb";
import { openOfflineDb, SUPERVISION_STORE } from "./db";
import type { SupervisionDraft } from "./supervision-types";

const STORE = SUPERVISION_STORE;

export class SupervisionDraftStore {
  private readonly dbName: string;

  constructor(dbName = "raphl-offline") {
    this.dbName = dbName;
  }

  private db(): Promise<IDBPDatabase> {
    return openOfflineDb(this.dbName);
  }

  async put(draft: SupervisionDraft) {
    await (await this.db()).put(STORE, draft);
  }

  async get(id: string) {
    return (await (await this.db()).get(STORE, id)) as SupervisionDraft | undefined;
  }

  async forProject(projectId: string) {
    return (await (await this.db()).getAllFromIndex(STORE, "projectId", projectId)) as SupervisionDraft[];
  }

  async all() {
    return (await (await this.db()).getAll(STORE)) as SupervisionDraft[];
  }

  async remove(id: string) {
    await (await this.db()).delete(STORE, id);
  }
}

/**
 * Number of `userId`'s saved supervisions still waiting to sync on this device.
 * Excludes in-progress `"draft"` records that have not been saved.
 */
export async function unsyncedSupervisionCountForUser(
  store: Pick<SupervisionDraftStore, "all">,
  userId: string,
): Promise<number> {
  if (!userId) return 0;
  return (await store.all()).filter((draft) => draft.userId === userId && draft.status !== "draft").length;
}
