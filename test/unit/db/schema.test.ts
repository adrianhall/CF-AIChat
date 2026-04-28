import { describe, it, expect } from "vitest";
import {
  users,
  chats,
  usersReference,
  chatsReference,
} from "../../../src/db/schema";

describe("schema foreign-key helpers", () => {
  it("usersReference points to users.id", () => {
    const col = usersReference();
    expect(col).toBe(users.id);
    expect(col.name).toBe("id");
  });

  it("chatsReference points to chats.id", () => {
    const col = chatsReference();
    expect(col).toBe(chats.id);
    expect(col.name).toBe("id");
  });
});
