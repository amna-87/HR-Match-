import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";

const DEVICE_COOKIE = "vouch_device";

/** A random per-browser id (httpOnly cookie) so anonymous actions can be counted per device. Only its hash is stored. */
export async function deviceId(): Promise<string> {
  const jar = await cookies();
  let device = jar.get(DEVICE_COOKIE)?.value;
  if (!device || !/^[A-Za-z0-9_-]{16,64}$/.test(device)) {
    device = randomBytes(16).toString("base64url");
    jar.set(DEVICE_COOKIE, device, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
  }
  return device;
}
