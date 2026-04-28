import { eq } from "drizzle-orm";
import type { Database } from "../db";
import { users, type User } from "../db/schema";

export class UserRepository {
  constructor(private db: Database) {}

  async findById(id: string): Promise<User | undefined> {
    const result = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return result[0];
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const result = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return result[0];
  }
}
