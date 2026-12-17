import type { Profile } from "./contract";
import { profileSchema } from "./validation";
import { store } from "./db";

const key = (userId: string) => [`USER#${userId}`, "PROFILE#v2"] as const;

export const getProfile = async (userId: string): Promise<Profile | null> => {
  const parsed = profileSchema.safeParse(await store.getDoc(...key(userId)));
  return parsed.success ? parsed.data : null;
};

export const saveProfile = async (userId: string, profile: Profile): Promise<Profile> => {
  await store.putDoc(...key(userId), profile);
  return profile;
};

export const deleteProfile = async (userId: string): Promise<void> => {
  await store.deleteDoc(...key(userId));
};
